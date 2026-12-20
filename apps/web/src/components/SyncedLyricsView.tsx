import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Mic2, RefreshCw, RotateCcw, Search, Share2 } from 'lucide-react';
import type { Track } from '@swmusic/contracts';
import { player } from '../player/engine';
import { usePlaybackProgressSelector } from '../player/playbackProgressStore';
import {
  cleanLyricsTitle,
  extractPrimaryArtist,
  findActiveLyricIndex,
  lyricsStore,
  useTrackLyrics,
  useTrackLyricsOffset,
} from '../player/lyricsStore';
import {
  extractTrackYouTubeVideoId,
  resolveLyricsSyncTiming,
  useCachedIntroOutroBounds,
} from '../player/mvSkipStore';
import type { LyricLine } from '../lyrics/sampleLyrics';
import { usePlaybackProfile } from '../config/playbackProfile';

const MANUAL_SCROLL_PAUSE_MS = 4500;
const SKELETON_LINE_WIDTHS = ['68%', '86%', '54%', '79%', '62%', '88%', '48%', '72%'] as const;

function formatSeconds(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatOffsetLabel(offsetSec: number): string {
  if (offsetSec === 0) return '0.0s';
  const sign = offsetSec > 0 ? '+' : '';
  return `${sign}${offsetSec.toFixed(1)}s`;
}

export function computeSyncedLyricScrollTop(container: HTMLElement, activeEl: HTMLElement): number {
  const containerRect = container.getBoundingClientRect();
  const activeRect = activeEl.getBoundingClientRect();
  if (containerRect.height > 0 && activeRect.height > 0) {
    const relTop = container.scrollTop + (activeRect.top - containerRect.top);
    return Math.max(0, relTop - container.clientHeight * 0.35 + activeRect.height / 2);
  }
  return Math.max(
    0,
    activeEl.offsetTop - container.offsetTop - container.clientHeight * 0.35 + activeEl.clientHeight / 2,
  );
}

interface SyncedLyricsViewProps {
  track: (Track & { localFile?: File; lyricLines?: LyricLine[] }) | null;
  position?: number;
  currentTime?: number;
  duration?: number;
  onSeek?: (seconds: number) => void;
  onOpenShareStudio?: () => void;
  onRequireAuth?: () => void;
  embedded?: boolean;
}

export function SyncedLyricsView({
  track,
  position: propPosition,
  currentTime,
  duration: propDuration,
  onSeek,
  onOpenShareStudio,
  onRequireAuth,
  embedded = false,
}: SyncedLyricsViewProps) {
  const activeLineRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const userScrollingRef = useRef(false);
  const autoScrollLockUntilRef = useRef(0);
  const lastTargetTopRef = useRef(0);
  const manualPauseTimerRef = useRef<number | null>(null);
  const [isManualReading, setIsManualReading] = useState(false);
  const [manualQuery, setManualQuery] = useState('');
  const lyricsId = useId();
  const gestureRef = useRef<{ id: number; x: number; y: number; cancelled: boolean; active: boolean } | null>(null);

  const hasExplicitPosition = propPosition !== undefined || currentTime !== undefined;
  const hasExplicitDuration = propDuration !== undefined;
  const storeProgress = usePlaybackProgressSelector(
    (snap) => ({
      position: hasExplicitPosition ? 0 : Math.floor(snap.position * 20) / 20,
      duration: hasExplicitDuration ? 0 : Math.round(snap.duration),
    }),
    (a, b) => a.position === b.position && a.duration === b.duration,
  );
  const position = propPosition ?? currentTime ?? storeProgress.position;
  const duration = propDuration ?? storeProgress.duration;
  const effectiveDuration = duration > 0
    ? duration
    : (track?.duration_ms ? Math.round(track.duration_ms / 1000) : 0);

  const playbackProfile = usePlaybackProfile();
  const entry = useTrackLyrics(track);
  const offsetSec = useTrackLyricsOffset(track);
  const prevActiveIdxRef = useRef(-1);
  const ytVideoId = extractTrackYouTubeVideoId(track);
  const { introEnd, outroStart } = useCachedIntroOutroBounds(ytVideoId, effectiveDuration);
  const remoteLyricsLocked = Boolean(
    playbackProfile.requireAuthForPlayback
      && !track?.lyricLines?.length
      && lyricsStore.isRemoteLocked(),
  );

  useEffect(() => {
    if (!track || remoteLyricsLocked) return;
    void lyricsStore.ensureLyrics(track, effectiveDuration);
  }, [remoteLyricsLocked, track?.id, track?.title, track?.artist, track?.lyricLines]);

  useEffect(() => {
    if (!track || !(effectiveDuration > 0)) return;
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

  useEffect(() => {
    if (!track) {
      setManualQuery('');
      return;
    }
    const cleanTitle = cleanLyricsTitle(track.title, true);
    const primaryArtist = extractPrimaryArtist(track.artist);
    setManualQuery([cleanTitle, primaryArtist].filter(Boolean).join(' ').trim());
  }, [track?.id, track?.title, track?.artist]);

  const clearManualPauseTimer = useCallback(() => {
    if (manualPauseTimerRef.current !== null) {
      window.clearTimeout(manualPauseTimerRef.current);
      manualPauseTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearManualPauseTimer(), [clearManualPauseTimer]);

  const { totalOffsetSec, effectiveTime } = resolveLyricsSyncTiming({
    isYouTube: Boolean(ytVideoId),
    introEnd,
    outroStart,
    matchedDurationSec: entry.matchedDurationSec,
    effectiveDurationSec: effectiveDuration,
    positionSec: position,
    manualOffsetSec: offsetSec,
  });
  const activeIndex = entry.status === 'synced'
    ? findActiveLyricIndex(entry.lines, effectiveTime, prevActiveIdxRef.current)
    : -1;
  prevActiveIdxRef.current = activeIndex;

  // Smoothly scroll ONLY the local container element (~35% from top).
  const scrollToActiveLine = useCallback(() => {
    const container = containerRef.current;
    const activeEl = activeLineRef.current;
    if (!container || !activeEl) return;
    if (userScrollingRef.current) return;

    const targetTop = computeSyncedLyricScrollTop(container, activeEl);
    lastTargetTopRef.current = targetTop;

    if (Math.abs(container.scrollTop - targetTop) > 4) {
      autoScrollLockUntilRef.current = performance.now() + 550;
      const reduced = typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      container.scrollTo({
        top: targetTop,
        behavior: reduced ? 'auto' : 'smooth',
      });
    }
  }, []);

  useEffect(() => {
    clearManualPauseTimer();
    userScrollingRef.current = false;
    autoScrollLockUntilRef.current = 0;
    lastTargetTopRef.current = 0;
    setIsManualReading(false);
    gestureRef.current = null;
  }, [track?.id, clearManualPauseTimer]);

  useEffect(() => {
    scrollToActiveLine();
  }, [activeIndex, entry.status, track?.id, scrollToActiveLine]);

  const handleUserInteraction = useCallback(() => {
    if (!userScrollingRef.current) {
      const container = containerRef.current;
      container?.scrollTo({ top: container.scrollTop, behavior: 'auto' });
    }
    userScrollingRef.current = true;
    setIsManualReading(true);
    clearManualPauseTimer();
    manualPauseTimerRef.current = window.setTimeout(() => {
      manualPauseTimerRef.current = null;
      userScrollingRef.current = false;
      setIsManualReading(false);
      scrollToActiveLine();
    }, MANUAL_SCROLL_PAUSE_MS);
  }, [clearManualPauseTimer, scrollToActiveLine]);

  const handleSeek = (lineTime: number) => {
    clearManualPauseTimer();
    userScrollingRef.current = false;
    setIsManualReading(false);
    const targetSec = Math.max(0, lineTime - totalOffsetSec);
    if (onSeek) {
      onSeek(targetSec);
      return;
    }
    player.seek(targetSec);
  };

  const handleResume = () => {
    clearManualPauseTimer();
    userScrollingRef.current = false;
    setIsManualReading(false);
    gestureRef.current = null;
    scrollToActiveLine();
  };

  const handleRetry = () => {
    if (!track) return;
    void lyricsStore.ensureLyrics(track, effectiveDuration, { force: true });
  };

  const handleManualSearchSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!track) return;
    const trimmed = manualQuery.trim();
    if (!trimmed) return;
    void lyricsStore.ensureLyrics(track, effectiveDuration, { force: true, customQuery: trimmed });
  };

  const hasSyncedLyrics = entry.status === 'synced' && entry.lines.length > 0;
  const hasPlainLyrics = entry.status === 'plain' && entry.plainLines.length > 0;
  const hasLyrics = hasSyncedLyrics || hasPlainLyrics;
  const showToolbar = Boolean(track && (hasLyrics || entry.source || onOpenShareStudio));

  return (
    <section
      className={embedded ? 'synced-lyrics-panel is-embedded' : 'synced-lyrics-panel'}
      aria-label="Lời bài hát"
    >
      {!embedded && (
        <div className="synced-lyrics-header">
          <div className="synced-lyrics-title-row">
            <Mic2 size={16} aria-hidden="true" />
            <span className="synced-lyrics-heading">Lời bài hát</span>
          </div>
        </div>
      )}

      {showToolbar && track && (
        <div className="synced-lyrics-toolbar">
          <div className="synced-lyrics-toolbar-left">
            {entry.source && (
              <span className="source-badge synced-lyrics-source">{entry.source}</span>
            )}
            {entry.status === 'plain' && (
              <span className="synced-lyrics-plain-badge">Lời không đồng bộ</span>
            )}
            {!track.lyricLines?.length && entry.status !== 'loading' && (
              <button
                type="button"
                className="synced-lyrics-refresh-btn"
                aria-label="Tìm lại lời bài hát"
                title="Tìm lại lời bài hát"
                onClick={handleRetry}
              >
                <RefreshCw size={13} aria-hidden="true" />
              </button>
            )}
            {onOpenShareStudio && (
              <button
                type="button"
                className="synced-lyrics-share-btn"
                data-testid="lyrics-open-share-studio"
                onClick={onOpenShareStudio}
              >
                <Share2 size={12} aria-hidden="true" />
                <span>Chia sẻ lời</span>
              </button>
            )}
          </div>

          {hasSyncedLyrics && (
            <div className="synced-lyrics-offset-controls" role="group" aria-label="Chỉnh lệch nhịp lời bài hát">
              <button
                type="button"
                className="synced-offset-btn"
                aria-label="Lùi lời 0.5 giây"
                disabled={offsetSec <= -15}
                onClick={() => lyricsStore.nudgeOffset(track, -0.5)}
              >
                -0.5s
              </button>
              <button
                type="button"
                className="synced-offset-value"
                aria-label="Đặt lại độ lệch nhịp về 0 giây"
                title="Nhấn để đặt lại 0.0s"
                data-active={offsetSec !== 0 ? 'true' : undefined}
                onClick={() => lyricsStore.resetOffset(track)}
              >
                {formatOffsetLabel(offsetSec)}
              </button>
              <button
                type="button"
                className="synced-offset-btn"
                aria-label="Tăng lời 0.5 giây"
                disabled={offsetSec >= 15}
                onClick={() => lyricsStore.nudgeOffset(track, 0.5)}
              >
                +0.5s
              </button>
            </div>
          )}
        </div>
      )}

      {!track && (
        <div className="lyrics-empty-state">
          <p className="lyrics-empty-title">Chọn một bài hát để xem lời.</p>
        </div>
      )}

      {track && remoteLyricsLocked && (
        <div className="lyrics-empty-state" data-testid="lyrics-auth-gate">
          <p className="lyrics-empty-title" role="status">
            Đăng nhập để tải lời bài hát đồng bộ.
          </p>
          {onRequireAuth && (
            <button
              type="button"
              className="lyrics-retry-btn"
              onClick={onRequireAuth}
            >
              Đăng nhập
            </button>
          )}
        </div>
      )}

      {track && !remoteLyricsLocked && (entry.status === 'loading' || entry.status === 'idle') && (
        <div
          className="lyrics-skeleton-wrap"
          role="status"
          aria-busy="true"
          aria-label="Đang tải lời bài hát"
        >
          <div className="lyrics-skeleton-list" aria-hidden="true">
            {SKELETON_LINE_WIDTHS.map((width, idx) => (
              <div
                key={idx}
                className={`sw-skeleton lyrics-skeleton-bar${idx === 3 ? ' has-gap' : ''}`}
                style={{ width }}
              />
            ))}
          </div>
        </div>
      )}

      {track && !remoteLyricsLocked && (entry.status === 'not-found' || entry.status === 'error' || entry.status === 'instrumental') && (
        <div className="lyrics-empty-state">
          <p className="lyrics-empty-title" role={entry.status === 'error' ? 'alert' : 'status'}>
            {entry.status === 'error'
              ? (entry.errorMessage || 'Không thể kết nối tới LRCLIB')
              : entry.status === 'instrumental'
                ? 'Bản nhạc không lời'
                : 'Chưa tìm thấy lời cho bài hát này'}
          </p>

          <button
            type="button"
            className="lyrics-retry-btn"
            onClick={handleRetry}
          >
            Thử tìm lại
          </button>

          <form className="lyrics-manual-search" onSubmit={handleManualSearchSubmit}>
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              value={manualQuery}
              onChange={(event) => setManualQuery(event.currentTarget.value)}
              placeholder="Sửa tên bài hoặc nghệ sĩ..."
              aria-label="Từ khóa tìm lời trên LRCLIB"
            />
            <button type="submit" disabled={!manualQuery.trim()}>
              Tìm
            </button>
          </form>
        </div>
      )}

      {hasPlainLyrics && (
        <div
          className="synced-lyrics-container"
          id={lyricsId}
          ref={containerRef}
          tabIndex={0}
          role="region"
          aria-label="Nội dung lời bài hát"
        >
          <div className="synced-lyrics-list is-plain">
            {entry.plainLines.map((lineText, idx) => (
              <p key={idx} className="lyric-plain-line">
                {lineText}
              </p>
            ))}
          </div>
        </div>
      )}

      {hasSyncedLyrics && (
        <div style={{ position: 'relative', flex: 1, minHeight: 0, display: 'flex' }}>
          <div
            className="synced-lyrics-container"
            id={lyricsId}
            ref={containerRef}
            tabIndex={0}
            role="region"
            aria-label="Nội dung lời bài hát"
            onWheel={handleUserInteraction}
            onTouchMove={handleUserInteraction}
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
              if (event.target === event.currentTarget) handleUserInteraction();
            }}
            onPointerMove={(event) => {
              const gesture = gestureRef.current;
              if (
                gesture?.active
                && gesture.id === event.pointerId
                && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 8
              ) {
                gesture.cancelled = true;
                handleUserInteraction();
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
                handleUserInteraction();
                return;
              }
              const container = containerRef.current;
              if (!container) return;
              if (performance.now() <= autoScrollLockUntilRef.current) return;
              const activeEl = activeLineRef.current;
              const expectedTop = activeEl ? computeSyncedLyricScrollTop(container, activeEl) : lastTargetTopRef.current;
              if (Math.abs(container.scrollTop - expectedTop) > 18) {
                handleUserInteraction();
              }
            }}
            onKeyDown={(event) => {
              if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) {
                handleUserInteraction();
              }
            }}
          >
            <div className="synced-lyrics-list">
              {entry.lines.map((line: LyricLine, idx: number) => {
                const isActive = idx === activeIndex;
                const isPast = idx < activeIndex;

                return (
                  <div
                    key={`${line.time}-${idx}`}
                    ref={isActive ? activeLineRef : undefined}
                    className={`lyric-line${isActive ? ' is-active' : ''}${isPast ? ' is-past' : ''}`}
                    onClick={() => {
                      const cancelled = gestureRef.current?.cancelled;
                      gestureRef.current = null;
                      if (!cancelled) handleSeek(line.time);
                    }}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        event.stopPropagation();
                        if (!event.repeat) handleSeek(line.time);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    aria-current={isActive ? 'time' : undefined}
                  >
                    <span className="lyric-timestamp">{formatSeconds(line.time)}</span>
                    <p className="lyric-text">{line.text}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {isManualReading && activeIndex >= 0 && (
            <button
              type="button"
              className="lyrics-resume"
              aria-label="Đồng bộ về câu đang hát"
              aria-controls={lyricsId}
              onClick={handleResume}
            >
              <RotateCcw size={13} aria-hidden="true" />
              <span>Đồng bộ</span>
            </button>
          )}
        </div>
      )}
    </section>
  );
}
