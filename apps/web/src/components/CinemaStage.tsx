import {
  useCallback,
  useEffect,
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
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { resolveOfficialYouTubeId, type Track } from '@swmusic/contracts';
import { useAdaptiveArtworkRgb } from '../player/artworkColor';
import { getPrimaryArtistHref } from '../player/artistDirectory';
import { lyricsStore, useTrackLyricsState } from '../player/lyricsStore';
import { usePlaybackProgress, usePlaybackProgressSelector } from '../player/playbackProgressStore';
import type { RepeatMode } from '../player/queueTransport';
import { cleanMusicTitle } from '../player/trackSources';
import { CrossfadeArtwork } from './CrossfadeArtwork';
import { SeekBar } from './SeekBar';
import './cinemaStage.css';

const IDLE_HIDE_DELAY_MS = 3000;
const LYRIC_SKELETON_WIDTHS = ['66%', '84%', '58%', '76%', '62%'] as const;

export interface CinemaStageProps {
  track: Track;
  sourceName?: string;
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
  onClose: () => void;
}

function resolveStageArtwork(track: Track): { url: string | null; isYt: boolean } {
  const isYt = track.provider === 'youtube'
    || Boolean(track.youtube_id)
    || track.id.startsWith('yt-')
    || Boolean(track.artwork_url && /i\.ytimg\.com/i.test(track.artwork_url));
  if (track.artwork_url) return { url: track.artwork_url, isYt };
  const rawYt = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : '');
  if (rawYt) {
    return { url: `https://i.ytimg.com/vi/${resolveOfficialYouTubeId(rawYt)}/hqdefault.jpg`, isYt: true };
  }
  return { url: null, isYt };
}

function CinemaSeekRow({
  mediaId,
  onSeek,
}: {
  mediaId: string;
  onSeek: (seconds: number) => void;
}) {
  const { position, duration } = usePlaybackProgress();
  return (
    <SeekBar
      key={mediaId}
      position={position}
      duration={duration}
      disabled={duration <= 0}
      onSeek={onSeek}
    />
  );
}

function CinemaLyricsColumn({
  track,
  onSeek,
}: {
  track: Track;
  onSeek: (seconds: number) => void;
}) {
  const { entry, offsetSec } = useTrackLyricsState(track);
  const progress = usePlaybackProgressSelector(
    (snap) => ({
      position: Math.floor(snap.position * 10) / 10,
      duration: Math.round(snap.duration),
    }),
    (a, b) => a.position === b.position && a.duration === b.duration,
  );
  const containerRef = useRef<HTMLDivElement>(null);
  const activeLineRef = useRef<HTMLButtonElement>(null);

  const effectiveDuration = progress.duration > 0
    ? progress.duration
    : (track.duration_ms > 0 ? Math.round(track.duration_ms / 1000) : 0);

  useEffect(() => {
    void lyricsStore.ensureLyrics(track, effectiveDuration);
  }, [track.id, track.title, track.artist]);

  const effectiveTime = progress.position + offsetSec;
  const activeIndex = entry.status === 'synced'
    ? entry.lines.reduce((acc, line, idx) => (line.time <= effectiveTime ? idx : acc), -1)
    : -1;

  useEffect(() => {
    const container = containerRef.current;
    const activeEl = activeLineRef.current;
    if (!container || !activeEl) return;
    const targetTop = Math.max(
      0,
      activeEl.offsetTop - container.clientHeight * 0.38 + activeEl.clientHeight / 2,
    );
    const reduced = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (Math.abs(container.scrollTop - targetTop) > 6) {
      container.scrollTo({
        top: targetTop,
        behavior: reduced ? 'auto' : 'smooth',
      });
    }
  }, [activeIndex, entry.status, track.id]);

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
      <div ref={containerRef} className="cinema-lyrics-scroll" role="region" aria-label="Lời bài hát đồng bộ">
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
                onClick={() => onSeek(Math.max(0, line.time - offsetSec))}
              >
                {line.text}
              </button>
            );
          })}
        </div>
      </div>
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
  sourceName,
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
  onClose,
}: CinemaStageProps) {
  const inRouter = useInRouterContext();
  const [artworkOnly, setArtworkOnly] = useState(false);
  const [isIdle, setIsIdle] = useState(false);
  const idleTimerRef = useRef<number | null>(null);

  const { url: coverUrl, isYt } = resolveStageArtwork(track);
  const adaptiveRgb = useAdaptiveArtworkRgb(coverUrl ?? undefined, track.id);
  const displayTitle = cleanMusicTitle(track.title) || track.title;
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
      if (event.key === 'Escape') {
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
        <div className="cinema-source-pill">
          <Disc3 size={15} aria-hidden="true" />
          <span>{sourceName?.trim() || 'Sân khấu Hi-Fi'}</span>
        </div>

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
            title="Thoát (Esc / F)"
            onClick={onClose}
          >
            <Minimize2 size={18} aria-hidden="true" />
          </button>
        </div>
      </header>

      <div className="cinema-grid">
        <div className="cinema-art-col">
          <div className={`cinema-artwork-frame${playing ? ' is-playing' : ' is-paused'}`}>
            <CrossfadeArtwork
              src={coverUrl}
              alt={displayTitle}
              isYouTube={isYt}
              className="cinema-artwork"
              fallbackIconSize={84}
            />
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
            <CinemaLyricsColumn track={track} onSeek={onSeek} />
          </div>
        )}
      </div>

      <footer className="cinema-dock cinema-chrome">
        <div className="cinema-seek-wrap">
          <CinemaSeekRow mediaId={track.id} onSeek={onSeek} />
        </div>

        <div className="cinema-controls-row">
          <div className="cinema-controls-spacer" aria-hidden="true" />

          <div className="cinema-transport">
            {onToggleShuffle && (
              <button
                type="button"
                className="ctrl-btn player-mode-btn"
                aria-label="Xáo trộn"
                aria-pressed={shuffle}
                data-active={shuffle}
                onClick={onToggleShuffle}
              >
                <Shuffle size={18} aria-hidden="true" />
              </button>
            )}

            <button
              type="button"
              className="ctrl-btn"
              aria-label="Bài trước"
              disabled={!prev}
              onClick={prev}
            >
              <SkipBack size={22} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="ctrl-btn ctrl-btn-play cinema-play-btn"
              aria-label={playing ? 'Tạm dừng' : 'Phát'}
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
              disabled={!next}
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

