import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Mic2, RefreshCw, RotateCcw, Search, Sparkles } from 'lucide-react';
import type { Track } from '@swmusic/contracts';
import { player } from '../player/engine';
import { usePlaybackProgressSelector } from '../player/playbackProgressStore';
import {
  cleanLyricsTitle,
  extractPrimaryArtist,
  lyricsStore,
  useTrackLyrics,
  useTrackLyricsOffset,
} from '../player/lyricsStore';
import type { LyricLine } from '../lyrics/sampleLyrics';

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

interface SyncedLyricsViewProps {
  track: (Track & { localFile?: File; lyricLines?: LyricLine[] }) | null;
  position?: number;
  currentTime?: number;
  duration?: number;
  onSeek?: (seconds: number) => void;
  onOpenShareStudio?: () => void;
  embedded?: boolean;
}

export function SyncedLyricsView({
  track,
  position: propPosition,
  currentTime,
  duration: propDuration,
  onSeek,
  onOpenShareStudio,
  embedded = false,
}: SyncedLyricsViewProps) {
  const activeLineRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const userScrollingRef = useRef(false);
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

  const entry = useTrackLyrics(track);
  const offsetSec = useTrackLyricsOffset(track?.id);

  useEffect(() => {
    if (!track) return;
    void lyricsStore.ensureLyrics(track, effectiveDuration);
  }, [track?.id, track?.title, track?.artist, track?.lyricLines]);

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

  const effectiveTime = position + offsetSec;
  const activeIndex = entry.status === 'synced'
    ? entry.lines.reduce((acc, line, idx) => (line.time <= effectiveTime ? idx : acc), -1)
    : -1;

  // Smoothly scroll ONLY the local container element (~37% from top).
  const scrollToActiveLine = useCallback(() => {
    const container = containerRef.current;
    const activeEl = activeLineRef.current;
    if (!container || !activeEl) return;
    if (userScrollingRef.current) return;

    const targetTop = Math.max(
      0,
      activeEl.offsetTop - container.clientHeight * 0.37 + activeEl.clientHeight / 2,
    );

    if (Math.abs(container.scrollTop - targetTop) > 4) {
      container.scrollTo({
        top: targetTop,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      });
    }
  }, []);

  useEffect(() => {
    clearManualPauseTimer();
    userScrollingRef.current = false;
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
    const targetSec = Math.max(0, lineTime - offsetSec);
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
                <Sparkles size={12} aria-hidden="true" />
                <span>Tạo thẻ chia sẻ</span>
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
                onClick={() => lyricsStore.nudgeOffset(track.id, -0.5)}
              >
                -0.5s
              </button>
              <button
                type="button"
                className="synced-offset-value"
                aria-label="Đặt lại độ lệch nhịp về 0 giây"
                title="Nhấn để đặt lại 0.0s"
                data-active={offsetSec !== 0 ? 'true' : undefined}
                onClick={() => lyricsStore.resetOffset(track.id)}
              >
                {formatOffsetLabel(offsetSec)}
              </button>
              <button
                type="button"
                className="synced-offset-btn"
                aria-label="Tăng lời 0.5 giây"
                disabled={offsetSec >= 15}
                onClick={() => lyricsStore.nudgeOffset(track.id, 0.5)}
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

      {track && (entry.status === 'loading' || entry.status === 'idle') && (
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

      {track && (entry.status === 'not-found' || entry.status === 'error' || entry.status === 'instrumental') && (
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
      )}

      {isManualReading && activeIndex >= 0 && hasSyncedLyrics && (
        <button type="button" className="lyrics-resume" aria-controls={lyricsId} onClick={handleResume}>
          <RotateCcw size={15} aria-hidden="true" />
          Về câu đang hát
        </button>
      )}
    </section>
  );
}
