import {useCallback, useEffect, useId, useRef, useState} from 'react';
import {Mic2, Clock, RotateCcw} from 'lucide-react';
import type {Track} from '@swmusic/contracts';
import {player} from '../player/engine';
import {getTrackLyrics, LyricLine} from '../lyrics/sampleLyrics';
import {fetchLyrics} from '../lyrics/remoteLyrics';

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

interface SyncedLyricsViewProps {
  track: (Track & {localFile?: File; lyricLines?: LyricLine[]}) | null;
  position: number;
  duration?: number;
  onSeek?: (seconds: number) => void;
  embedded?: boolean;
}

export function SyncedLyricsView({track, position, duration = 0, onSeek, embedded = false}: SyncedLyricsViewProps) {
  const activeLineRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const userScrollingRef = useRef(false);
  const [isManualReading, setIsManualReading] = useState(false);
  const lyricsId = useId();
  const gestureRef = useRef<{id: number; x: number; y: number; cancelled: boolean; active: boolean} | null>(null);

  const remoteRequest = useRef<AbortController | null>(null);
  const [remote, setRemote] = useState<{id: string; lines?: LyricLine[]; status?: string} | null>(null);
  const trackRemote = remote?.id === track?.id ? remote : null;
  const source = track?.lyricLines?.length ? 'Tệp .lrc' : trackRemote?.lines?.length ? 'LRCLIB' : 'Minh họa';
  const lyrics = track?.lyricLines ?? trackRemote?.lines ?? getTrackLyrics(track?.id);
  const canSearch = track && duration > 0 && track.artist !== 'Nhạc trên máy' && !track.lyricLines?.length && trackRemote?.lines === undefined;

  useEffect(() => () => remoteRequest.current?.abort(), [track?.id]);

  async function searchLyrics() {
    if (!canSearch || !track) return;
    remoteRequest.current?.abort();
    const request = new AbortController();
    remoteRequest.current = request;
    const id = track.id;
    setRemote({id, status: 'Đang tìm lời đồng bộ…'});
    try {
      const found = await fetchLyrics(track, duration, request.signal);
      if (request.signal.aborted) return;
      if (found === 'instrumental') setRemote({id, lines: [], status: 'Bản nhạc không lời.'});
      else setRemote(found.length ? {id, lines: found} : {id, status: 'Chưa tìm thấy lời đồng bộ khớp bản thu.'});
    } catch {
      if (!request.signal.aborted) setRemote({id, status: 'LRCLIB tạm thời không phản hồi. Hãy thử lại sau.'});
    } finally {
      if (remoteRequest.current === request) remoteRequest.current = null;
    }
  }

  // Find index of current active line based on playback position (in seconds)
  const activeIndex = lyrics.reduce((acc, line, idx) => {
    return line.time <= position ? idx : acc;
  }, -1);

  // Smoothly scroll ONLY the local container element.
  // CRITICAL: We deliberately avoid element.scrollIntoView() which causes whole-page jumping/jank.
  const scrollToActiveLine = useCallback(() => {
    const container = containerRef.current;
    const activeEl = activeLineRef.current;
    if (!container || !activeEl) return;

    // Do not hijack scroll if the user is currently scrolling/reading
    if (userScrollingRef.current) return;

    const targetTop =
      activeEl.offsetTop - container.clientHeight / 2 + activeEl.clientHeight / 2;

    const safeTargetTop = Math.max(0, targetTop);

    // Only scroll if difference is noticeable (prevents micro-stutter)
    if (Math.abs(container.scrollTop - safeTargetTop) > 4) {
      container.scrollTo({
        top: safeTargetTop,
        behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
      });
    }
  }, []);

  // Manual reading persists until an explicit resume or a different track.
  useEffect(() => {
    userScrollingRef.current = false;
    setIsManualReading(false);
    gestureRef.current = null;
  }, [track?.id]);

  useEffect(() => {
    scrollToActiveLine();
  }, [activeIndex, source, track?.id, scrollToActiveLine]);

  const handleUserInteraction = () => {
    if (!userScrollingRef.current) {
      // Cancel any in-flight smooth scroll without moving the reading position.
      const container = containerRef.current;
      container?.scrollTo({top: container.scrollTop, behavior: 'auto'});
    }
    userScrollingRef.current = true;
    setIsManualReading(true);
  };

  const handleSeek = (time: number) => {
    // Seeking does not implicitly resume playback or manual lyric following.
    if (onSeek) {
      onSeek(time);
      return;
    }
    player.seek(time);
  };

  const handleResume = () => {
    userScrollingRef.current = false;
    setIsManualReading(false);
    gestureRef.current = null;
    scrollToActiveLine();
  };

  return (
    <section className={embedded ? 'synced-lyrics-panel is-embedded' : 'synced-lyrics-panel'} aria-label="Lời bài hát">
      <div className="synced-lyrics-header">
        <div className="synced-lyrics-title-row">
          {!embedded && (
            <>
              <Mic2 size={16} color="var(--accent)" aria-hidden="true" />
              <span className="synced-lyrics-heading">Lời bài hát</span>
            </>
          )}
          {lyrics.length > 0 && <span className="source-badge synced-lyrics-source">{source}</span>}
        </div>
        {canSearch && (
          <button
            className="chip synced-lyrics-lrclib-btn"
            type="button"
            disabled={trackRemote?.status === 'Đang tìm lời đồng bộ…'}
            onClick={() => void searchLyrics()}
          >
            Tìm trên LRCLIB
          </button>
        )}
        {lyrics.length > 0 && (
          <span className="synced-lyrics-hint">
            Chọn câu để tua
          </span>
        )}
      </div>

      {lyrics.length === 0 && !trackRemote?.status && <p className="lyrics-rail-empty">{track ? 'Bài này chưa có lời đồng bộ.' : 'Chọn một bài hát để xem lời.'}</p>}
      {trackRemote?.status && <p className="lyrics-rail-empty" role="status">{trackRemote.status}</p>}
      {canSearch && <div className="lyrics-source-actions">
        <button className="chip" type="button" disabled={trackRemote?.status === 'Đang tìm lời đồng bộ…'} onClick={() => void searchLyrics()}>Tìm lời trên LRCLIB</button>
        {track?.localFile && <small>Tên bài, nghệ sĩ, album và thời lượng sẽ được gửi đến LRCLIB.</small>}
      </div>}

      {lyrics.length > 0 && <div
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
          gestureRef.current = {id: event.pointerId, x: event.clientX, y: event.clientY, cancelled: false, active: true};
          if (event.target === event.currentTarget) handleUserInteraction();
        }}
        onPointerMove={(event) => {
          const gesture = gestureRef.current;
          if (gesture?.active && gesture.id === event.pointerId && Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) > 8) {
            gesture.cancelled = true;
            handleUserInteraction();
          }
        }}
        onPointerUp={() => {if (gestureRef.current) gestureRef.current.active = false;}}
        onPointerCancel={() => {
          if (gestureRef.current) {gestureRef.current.cancelled = true; gestureRef.current.active = false;}
        }}
        onScroll={() => {
          // A plain scroll event can be caused by our own scrollTo. Only a
          // currently held pointer indicates a scrollbar/touch interaction.
          if (gestureRef.current?.active) {
            gestureRef.current.cancelled = true;
            handleUserInteraction();
          }
        }}
        onKeyDown={(event) => {
          if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) handleUserInteraction();
        }}
      >
      <div className="synced-lyrics-list">
        {lyrics.map((line: LyricLine, idx: number) => {
          const isActive = idx === activeIndex;
          const isPast = idx < activeIndex;

          return (
            <div
              key={`${line.time}-${idx}`}
              ref={isActive ? activeLineRef : undefined}
              className={`lyric-line ${isActive ? 'is-active' : ''} ${isPast ? 'is-past' : ''}`}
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
              <span className="lyric-timestamp">
                <Clock size={10} />
                {formatSeconds(line.time)}
              </span>
              <p className="lyric-text">{line.text}</p>
            </div>
          );
        })}
      </div>
      </div>}
      {isManualReading && activeIndex >= 0 && (
        <button type="button" className="lyrics-resume" aria-controls={lyricsId} onClick={handleResume}>
          <RotateCcw size={16} aria-hidden="true" />
          Về câu đang hát
        </button>
      )}
    </section>
  );
}
