import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { createPortal } from 'react-dom';
import { Link, useInRouterContext } from 'react-router-dom';
import {
  Disc3,
  Heart,
  Mic2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  RotateCcw,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Track } from '@swmusic/contracts';
import { useAdaptiveArtworkRgb } from '../player/artworkColor';
import { getPrimaryArtistHref } from '../player/artistDirectory';
import { findActiveLyricIndex, lyricsStore, useTrackLyricsState } from '../player/lyricsStore';
import {
  extractTrackYouTubeVideoId,
  resolveLyricsSyncTiming,
  useCachedIntroOutroBounds,
} from '../player/mvSkipStore';
import { usePlaybackProgress, usePlaybackProgressSelector } from '../player/playbackProgressStore';
import type { RepeatMode } from '../player/queueTransport';
import { cleanMusicTitle } from '../player/trackSources';
import {
  buildArtworkCandidateChain,
  CrossfadeArtwork,
  isFourByThreeYouTubeThumb,
  resolveHighResTrackArtwork,
} from './CrossfadeArtwork';
import { SeekBar } from './SeekBar';
import { computeSyncedLyricScrollTop } from './SyncedLyricsView';
import { stripRedundantArtistPrefix } from './useUnifiedSearch';
import './cinemaStage.css';

const IDLE_HIDE_DELAY_MS = 3000;
const LYRIC_SKELETON_WIDTHS = ['66%', '84%', '58%', '76%', '62%'] as const;

export interface CinemaStageProps {
  track: Track;
  playing: boolean;
  liked: boolean;
  onFavorite?: () => void;
  onTogglePlayback: () => void;
  prev?: () => void;
  next?: () => void;
  shuffle?: boolean;
  onToggleShuffle?: () => void;
  repeat?: RepeatMode;
  onCycleRepeat?: () => void;
  onSeek: (seconds: number) => void;
  volume: number;
  onVolumeChange: (volume: number) => void;
  onToggleMute: () => void;
  jamListenerLocked?: boolean;
  onClose: () => void;
}

function CinemaSeekRow({
  mediaId,
  disabled = false,
  onSeek,
}: {
  mediaId: string;
  disabled?: boolean;
  onSeek: (seconds: number) => void;
}) {
  const { position, duration } = usePlaybackProgress();
  return (
    <SeekBar
      key={mediaId}
      position={position}
      duration={duration}
      disabled={disabled || duration <= 0}
      onSeek={(seconds) => {
        if (disabled) return;
        onSeek(seconds);
      }}
    />
  );
}

function CinemaLyricsColumn({
  track,
  seekDisabled = false,
  onSeek,
}: {
  track: Track;
  seekDisabled?: boolean;
  onSeek: (seconds: number) => void;
}) {
  const { entry, offsetSec } = useTrackLyricsState(track);
  const progress = usePlaybackProgressSelector(
    (snap) => ({
      position: Math.floor(snap.position * 20) / 20,
      duration: Math.round(snap.duration),
    }),
    (a, b) => a.position === b.position && a.duration === b.duration,
  );
  const lyricsScrollId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLButtonElement>(null);
  const userScrollingRef = useRef(false);
  const autoScrollLockUntilRef = useRef(0);
  const lastTargetTopRef = useRef(0);
  const gestureRef = useRef<{ id: number; x: number; y: number; cancelled: boolean; active: boolean } | null>(null);
  const [isManualReading, setIsManualReading] = useState(false);

  const effectiveDuration = progress.duration > 0
    ? progress.duration
    : (track.duration_ms > 0 ? Math.round(track.duration_ms / 1000) : 0);
  const prevActiveIdxRef = useRef(-1);
  const ytVideoId = extractTrackYouTubeVideoId(track);
  const { introEnd, outroStart } = useCachedIntroOutroBounds(ytVideoId, effectiveDuration);

  useEffect(() => {
    void lyricsStore.ensureLyrics(track, effectiveDuration);
  }, [track.id, track.title, track.artist]);

  useEffect(() => {
    if (!(effectiveDuration > 0)) return;
    if (
      entry.fetchedWithoutDuration
      && typeof entry.matchedDurationSec === 'number'
      && entry.matchedDurationSec > 0
      && Math.abs(entry.matchedDurationSec - effectiveDuration) > 5
      && !lyricsStore.hasDurationRefetched(track.id)
    ) {
      lyricsStore.markDurationRefetched(track.id);
      void lyricsStore.ensureLyrics(track, effectiveDuration, { force: true });
    }
  }, [track, effectiveDuration, entry.fetchedWithoutDuration, entry.matchedDurationSec]);

  const { totalOffsetSec, effectiveTime } = resolveLyricsSyncTiming({
    isYouTube: Boolean(ytVideoId),
    introEnd,
    outroStart,
    matchedDurationSec: entry.matchedDurationSec,
    effectiveDurationSec: effectiveDuration,
    positionSec: progress.position,
    manualOffsetSec: offsetSec,
  });
  const activeIndex = entry.status === 'synced'
    ? findActiveLyricIndex(entry.lines, effectiveTime, prevActiveIdxRef.current)
    : -1;
  prevActiveIdxRef.current = activeIndex;

  const scrollToActiveLine = useCallback(() => {
    const container = containerRef.current;
    const activeEl = activeLineRef.current;
    if (!container || !activeEl || userScrollingRef.current) return;

    const targetTop = computeSyncedLyricScrollTop(container, activeEl);
    lastTargetTopRef.current = targetTop;
    const reduced = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (Math.abs(container.scrollTop - targetTop) > 6) {
      autoScrollLockUntilRef.current = performance.now() + 550;
      container.scrollTo({
        top: targetTop,
        behavior: reduced ? 'auto' : 'smooth',
      });
    }
  }, []);

  useEffect(() => {
    userScrollingRef.current = false;
    autoScrollLockUntilRef.current = 0;
    lastTargetTopRef.current = 0;
    gestureRef.current = null;
    setIsManualReading(false);
  }, [track.id]);

  useEffect(() => {
    scrollToActiveLine();
  }, [activeIndex, entry.status, track.id, scrollToActiveLine]);

  const handleManualScroll = useCallback(() => {
    if (!userScrollingRef.current) {
      const container = containerRef.current;
      container?.scrollTo({ top: container.scrollTop, behavior: 'auto' });
    }
    userScrollingRef.current = true;
    setIsManualReading(true);
  }, []);

  const handleResumeAutoScroll = useCallback(() => {
    userScrollingRef.current = false;
    gestureRef.current = null;
    setIsManualReading(false);
    scrollToActiveLine();
  }, [scrollToActiveLine]);

  if (entry.status === 'loading' || entry.status === 'idle') {
    return (
      <div className="cinema-lyrics-scroll" role="status" aria-busy="true" aria-label="Đang tải lời bài hát">
        <div className="cinema-lyrics-skeleton" aria-hidden="true">
          {LYRIC_SKELETON_WIDTHS.map((width, idx) => (
            <span key={idx} className="sw-skeleton cinema-lyrics-sk-bar" style={{ width }} />
          ))}
        </div>
      </div>
    );
  }

  if (entry.status === 'synced' && entry.lines.length > 0) {
    return (
      <>
        <div
          id={lyricsScrollId}
          ref={containerRef}
          className="cinema-lyrics-scroll"
          tabIndex={0}
          role="region"
          aria-label="Lời bài hát đồng bộ"
          onWheel={handleManualScroll}
          onTouchMove={handleManualScroll}
          onPointerDown={(event) => {
            if (!event.isPrimary) {
              if (gestureRef.current) gestureRef.current.cancelled = true;
              return;
            }
            gestureRef.current = {
              id: event.pointerId,
              x: event.clientX,
              y: event.clientY,
              cancelled: false,
              active: true,
            };
            if (event.target === event.currentTarget) handleManualScroll();
          }}
          onPointerMove={(event) => {
            const gesture = gestureRef.current;
            if (
              gesture?.active
              && gesture.id === event.pointerId
              && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 8
            ) {
              gesture.cancelled = true;
              handleManualScroll();
            }
          }}
          onPointerUp={() => {
            if (gestureRef.current) gestureRef.current.active = false;
          }}
          onPointerCancel={() => {
            if (gestureRef.current) {
              gestureRef.current.cancelled = true;
              gestureRef.current.active = false;
            }
          }}
          onScroll={() => {
            if (gestureRef.current?.active) {
              gestureRef.current.cancelled = true;
              handleManualScroll();
              return;
            }
            const container = containerRef.current;
            if (!container) return;
            if (performance.now() <= autoScrollLockUntilRef.current) return;
            const activeEl = activeLineRef.current;
            const expectedTop = activeEl ? computeSyncedLyricScrollTop(container, activeEl) : lastTargetTopRef.current;
            if (Math.abs(container.scrollTop - expectedTop) > 18) {
              handleManualScroll();
            }
          }}
          onKeyDown={(event) => {
            if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'].includes(event.key)) {
              handleManualScroll();
            }
          }}
        >
          <div className="cinema-lyrics-list">
            {entry.lines.map((line, idx) => {
              const isActive = idx === activeIndex;
              const isPast = idx < activeIndex;
              return (
                <button
                  key={`${line.time}-${idx}`}
                  ref={isActive ? activeLineRef : undefined}
                  type="button"
                  className={`cinema-lyric-line${isActive ? ' is-active' : ''}${isPast ? ' is-past' : ''}`}
                  aria-current={isActive ? 'time' : undefined}
                  onClick={() => {
                    const cancelled = gestureRef.current?.cancelled;
                    gestureRef.current = null;
                    if (cancelled || seekDisabled) return;
                    userScrollingRef.current = false;
                    setIsManualReading(false);
                    onSeek(Math.max(0, line.time - totalOffsetSec));
                  }}
                >
                  {line.text}
                </button>
              );
            })}
          </div>
        </div>

        {isManualReading && activeIndex >= 0 && (
          <button
            type="button"
            className="cinema-lyrics-resume"
            aria-label="Đồng bộ về câu đang hát"
            aria-controls={lyricsScrollId}
            onClick={handleResumeAutoScroll}
          >
            <RotateCcw size={13} aria-hidden="true" />
            <span>Đồng bộ</span>
          </button>
        )}
      </>
    );
  }

  if (entry.status === 'plain' && entry.plainLines.length > 0) {
    return (
      <div ref={containerRef} className="cinema-lyrics-scroll" role="region" aria-label="Lời bài hát">
        <div className="cinema-lyrics-list is-plain">
          {entry.plainLines.map((text, idx) => (
            <p key={idx} className="cinema-plain-line">{text}</p>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="cinema-lyrics-empty">
      <p>
        {entry.status === 'instrumental'
          ? 'Bản nhạc không lời'
          : 'Chưa có lời đồng bộ cho bản nhạc này'}
      </p>
    </div>
  );
}

const repeatTitles: Record<RepeatMode, string> = {
  off: 'Lặp lại · Tắt',
  all: 'Lặp lại · Cả hàng đợi',
  one: 'Lặp lại · Một bài',
};

export function CinemaStage({
  track,
  playing,
  liked,
  onFavorite,
  onTogglePlayback,
  prev,
  next,
  shuffle = false,
  onToggleShuffle,
  repeat = 'off',
  onCycleRepeat,
  onSeek,
  volume,
  onVolumeChange,
  onToggleMute,
  jamListenerLocked = false,
  onClose,
}: CinemaStageProps) {
  const inRouter = useInRouterContext();
  const [artworkOnly, setArtworkOnly] = useState(false);
  const [isIdle, setIsIdle] = useState(false);
  const idleTimerRef = useRef<number | null>(null);

  const { url: coverUrl, isYt } = useMemo(() => resolveHighResTrackArtwork(track), [track]);
  const artCandidates = useMemo(() => buildArtworkCandidateChain(coverUrl), [coverUrl]);
  const [auxArtState, setAuxArtState] = useState<{ base: string | null; idx: number }>({
    base: coverUrl,
    idx: 0,
  });
  const auxArtIdx = auxArtState.base === coverUrl ? auxArtState.idx : 0;
  const auxArtUrl = artCandidates[auxArtIdx] ?? null;

  const adaptiveRgb = useAdaptiveArtworkRgb(coverUrl ?? undefined, track.id);
  const displayTitle = stripRedundantArtistPrefix(
    cleanMusicTitle(track.title) || track.title,
    track.artist,
  );
  const artistHref = getPrimaryArtistHref(track.artist);

  const scheduleIdleTimer = useCallback(() => {
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = window.setTimeout(() => {
      idleTimerRef.current = null;
      setIsIdle(true);
    }, IDLE_HIDE_DELAY_MS);
  }, []);

  const wakeControls = useCallback(() => {
    setIsIdle((prevIdle) => (prevIdle ? false : prevIdle));
    scheduleIdleTimer();
  }, [scheduleIdleTimer]);

  useEffect(() => {
    scheduleIdleTimer();
    return () => {
      if (idleTimerRef.current !== null) {
        window.clearTimeout(idleTimerRef.current);
      }
    };
  }, [scheduleIdleTimer]);

  useEffect(() => {
    const onFullscreenChange = () => {
      if (!document.fullscreenElement) {
        onClose();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      wakeControls();
      if (
        event.key === 'Escape'
        || (event.key === 'F11' && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey)
      ) {
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose, wakeControls]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <section
      className={`cinema-stage${artworkOnly ? ' is-artwork-only' : ''}`}
      data-testid="cinema-stage"
      data-idle={isIdle ? 'true' : 'false'}
      role="dialog"
      aria-modal="true"
      aria-label="Sân khấu toàn màn hình"
      style={{ '--cinema-rgb': adaptiveRgb } as CSSProperties}
      onPointerMove={wakeControls}
      onPointerDown={wakeControls}
      onWheel={wakeControls}
      onTouchStart={wakeControls}
      onFocusCapture={wakeControls}
    >
      <div className="cinema-backdrop" aria-hidden="true">
        <div className="cinema-aura is-primary" />
        <div className="cinema-aura is-secondary" />
      </div>

      <header className="cinema-topbar cinema-chrome">
        <div className="cinema-topbar-actions">
          <button
            type="button"
            className={`cinema-mode-btn${artworkOnly ? ' is-active' : ''}`}
            aria-pressed={artworkOnly}
            onClick={() => setArtworkOnly((prevMode) => !prevMode)}
          >
            {artworkOnly ? <Mic2 size={16} aria-hidden="true" /> : <Disc3 size={16} aria-hidden="true" />}
            <span>{artworkOnly ? 'Hiện lời bài hát' : 'Tập trung ảnh bìa'}</span>
          </button>

          <button
            type="button"
            className="cinema-close-btn"
            aria-label="Thoát chế độ sân khấu"
            title="Thoát (Esc / F / F11)"
            onClick={onClose}
          >
            <Minimize2 size={18} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="cinema-grid">
        <div className="cinema-art-col">
          <div className="cinema-sleeve-stage">
            {artworkOnly && auxArtUrl && (
              <div className="cinema-artwork-halo" aria-hidden="true">
                <img
                  src={auxArtUrl}
                  alt=""
                  onLoad={(e) => {
                    if (auxArtIdx + 1 < artCandidates.length && e.currentTarget.naturalWidth <= 160) {
                      setAuxArtState({ base: coverUrl, idx: auxArtIdx + 1 });
                    }
                  }}
                  onError={() => setAuxArtState({ base: coverUrl, idx: auxArtIdx + 1 })}
                />
              </div>
            )}

            {artworkOnly && (
              <div
                className={`cinema-vinyl-disc${playing ? ' is-playing' : ' is-paused'}`}
                data-testid="cinema-vinyl-disc"
                aria-hidden="true"
              >
                <div className="cinema-vinyl-rotor">
                  <span className="cinema-vinyl-label">
                    {auxArtUrl && (
                      <img
                        src={auxArtUrl}
                        alt=""
                        className={isFourByThreeYouTubeThumb(auxArtUrl, isYt) ? 'is-yt-crop' : undefined}
                      />
                    )}
                    <span className="cinema-vinyl-spindle" />
                  </span>
                </div>
              </div>
            )}

            <div className={`cinema-artwork-frame${playing ? ' is-playing' : ' is-paused'}`}>
              <CrossfadeArtwork
                src={coverUrl}
                alt={displayTitle}
                isYouTube={isYt}
                className="cinema-artwork"
                fallbackIconSize={84}
              />
            </div>
          </div>

          <div className="cinema-track-meta">
            <div className="cinema-track-text">
              <h2 className="cinema-track-title" title={track.title}>{displayTitle}</h2>
              <p className="cinema-track-artist">
                {artistHref && inRouter ? (
                  <Link
                    to={artistHref}
                    className="sw-artist-link cinema-artist-link"
                    onClick={onClose}
                  >
                    {track.artist}
                  </Link>
                ) : (
                  track.artist
                )}
              </p>
            </div>

            {onFavorite && (
              <button
                type="button"
                className={`track-action-btn cinema-fav-btn${liked ? ' active' : ''}`}
                aria-label={liked ? 'Bỏ yêu thích' : 'Yêu thích'}
                onClick={onFavorite}
              >
                <Heart
                  size={22}
                  fill={liked ? 'var(--accent)' : 'none'}
                  color={liked ? 'var(--accent)' : 'currentColor'}
                  aria-hidden="true"
                />
              </button>
            )}
          </div>
        </div>

        {!artworkOnly && (
          <div className="cinema-lyrics-col">
            <CinemaLyricsColumn track={track} seekDisabled={jamListenerLocked} onSeek={onSeek} />
          </div>
        )}
      </div>

      <footer className="cinema-dock cinema-chrome">
        <div className="cinema-seek-wrap">
          <CinemaSeekRow mediaId={track.id} disabled={jamListenerLocked} onSeek={onSeek} />
        </div>

        <div className="cinema-controls-row">
          <div className="cinema-controls-spacer">
            {jamListenerLocked && (
              <span style={{ fontSize: '12px', color: '#a1a1aa', fontWeight: 600 }}>
                Đồng bộ cùng Chủ phòng
              </span>
            )}
          </div>

          <div className="cinema-transport">
            {onToggleShuffle && (
              <button
                type="button"
                className="ctrl-btn player-mode-btn"
                aria-label="Xáo trộn"
                aria-pressed={shuffle}
                data-active={shuffle}
                disabled={jamListenerLocked}
                onClick={onToggleShuffle}
              >
                <Shuffle size={18} aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              className="ctrl-btn"
              aria-label="Bài trước"
              disabled={jamListenerLocked || !prev}
              onClick={prev}
            >
              <SkipBack size={22} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="ctrl-btn ctrl-btn-play cinema-play-btn"
              aria-label={playing ? 'Tạm dừng' : 'Phát'}
              disabled={jamListenerLocked}
              onClick={onTogglePlayback}
            >
              {playing ? (
                <Pause size={24} fill="currentColor" aria-hidden="true" />
              ) : (
                <Play size={24} fill="currentColor" className="sw-play-optical" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              className="ctrl-btn"
              aria-label="Bài tiếp theo"
              disabled={jamListenerLocked || !next}
              onClick={next}
            >
              <SkipForward size={22} aria-hidden="true" />
            </button>

            {onCycleRepeat && (
              <button
                type="button"
                className="ctrl-btn player-mode-btn"
                aria-label={repeatTitles[repeat]}
                data-active={repeat !== 'off'}
                disabled={jamListenerLocked}
                onClick={onCycleRepeat}
              >
                {repeat === 'one' ? <Repeat1 size={18} aria-hidden="true" /> : <Repeat size={18} aria-hidden="true" />}
              </button>
            )}
          </div>

          <div className="cinema-volume">
            <button
              type="button"
              className="ctrl-btn"
              aria-label={volume === 0 ? 'Bật âm' : 'Tắt âm'}
              onClick={onToggleMute}
            >
              {volume === 0 ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
            </button>
            <input
              type="range"
              className="volume-slider cinema-volume-slider"
              aria-label="Âm lượng sân khấu"
              min="0"
              max="1"
              step="0.05"
              value={volume}
              style={{ '--range-progress': `${volume * 100}%` } as CSSProperties}
              onChange={(e) => onVolumeChange(Number(e.currentTarget.value))}
            />
          </div>
        </div>
      </footer>
    </section>,
    document.body,
  );
}

