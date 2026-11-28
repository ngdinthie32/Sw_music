import { useEffect, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import {
  Disc3,
  Heart,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { resolveOfficialYouTubeId, type Track } from '@swmusic/contracts';
import { useAdaptiveArtworkRgb } from '../player/artworkColor';
import { lyricsStore, useTrackLyricsState } from '../player/lyricsStore';
import { usePlaybackProgress } from '../player/playbackProgressStore';
import { cleanMusicTitle } from '../player/trackSources';

const PIP_STYLES = `
  *, *::before, *::after { box-sizing: border-box; scrollbar-width: none; }
  *::-webkit-scrollbar { display: none; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: #121216;
    color: #f4f4f5;
    font-family: 'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, sans-serif;
    -webkit-font-smoothing: antialiased;
    user-select: none;
  }
  .sw-pip-shell {
    --p-rgb: var(--adaptive-rgb, 48, 54, 98);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    width: 100%;
    height: 100%;
    padding: 12px 14px 10px;
    gap: 8px;
    background:
      radial-gradient(130% 100% at 15% 0%, rgba(var(--p-rgb), 0.52), rgba(18, 18, 22, 0.96) 72%),
      #121216;
    box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.09);
  }
  .sw-pip-top {
    display: flex;
    align-items: center;
    gap: 11px;
    min-width: 0;
  }
  .sw-pip-art {
    position: relative;
    flex: none;
    width: 56px;
    height: 56px;
    border-radius: 8px;
    overflow: hidden;
    background: #18181f;
    box-shadow: 0 8px 20px rgba(0, 0, 0, 0.5);
    display: grid;
    place-items: center;
    color: #9494a0;
  }
  .sw-pip-art img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
  .sw-pip-art img.is-yt-crop {
    transform: scale(1.36);
  }
  .sw-pip-meta {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1;
  }
  .sw-pip-title,
  .sw-pip-artist,
  .sw-pip-lyric {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sw-pip-title {
    margin: 0;
    font-size: 14px;
    font-weight: 700;
    line-height: 1.28;
    color: #ffffff;
  }
  .sw-pip-artist {
    margin: 0;
    font-size: 12px;
    color: #a1a1aa;
  }
  .sw-pip-lyric {
    margin: 2px 0 0;
    font-size: 12.5px;
    font-weight: 600;
    line-height: 1.35;
    color: #22d3ee;
    min-height: 17px;
  }
  .sw-pip-lyric.is-muted {
    color: #9494a0;
    font-weight: 500;
  }
  .sw-pip-bottom {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .sw-pip-progress {
    width: 100%;
    height: 3px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.16);
    overflow: hidden;
  }
  .sw-pip-progress > span {
    display: block;
    width: 100%;
    height: 100%;
    background: #ffffff;
    transform-origin: left center;
  }
  .sw-pip-controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .sw-pip-cluster {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .sw-pip-time {
    font-size: 11px;
    color: #9494a0;
    font-variant-numeric: tabular-nums;
    min-width: 68px;
    text-align: right;
  }
  .sw-pip-btn {
    border: 0;
    background: transparent;
    color: #d4d4d8;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    padding: 0;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: background-color 140ms ease, color 140ms ease, transform 120ms ease;
  }
  .sw-pip-btn:hover:not(:disabled) {
    background: rgba(255, 255, 255, 0.1);
    color: #ffffff;
  }
  .sw-pip-btn:active:not(:disabled) {
    transform: scale(0.93);
  }
  .sw-pip-btn:disabled {
    opacity: 0.38;
    cursor: not-allowed;
  }
  .sw-pip-btn.is-play {
    width: 36px;
    height: 36px;
    background: #ffffff;
    color: #09090b;
  }
  .sw-pip-btn.is-play:hover:not(:disabled) {
    background: #e4e4e7;
    color: #09090b;
  }
  .sw-pip-btn.is-liked {
    color: #22d3ee;
  }
`;

export interface DocumentPipPlayerProps {
  pipWindow: Window;
  track: Track | null;
  playing: boolean;
  liked: boolean;
  onFavorite?: () => void;
  onTogglePlayback: () => void;
  prev?: () => void;
  next?: () => void;
  onPageHide: () => void;
}

function resolvePipArtwork(track: Track | null): { url: string | null; isYt: boolean } {
  if (!track) return { url: null, isYt: false };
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

function formatMiniTime(sec: number): string {
  const safe = Number.isFinite(sec) ? Math.max(0, Math.floor(sec)) : 0;
  const mins = Math.floor(safe / 60);
  const rem = String(safe % 60).padStart(2, '0');
  return `${mins}:${rem}`;
}

export function DocumentPipPlayer({
  pipWindow,
  track,
  playing,
  liked,
  onFavorite,
  onTogglePlayback,
  prev,
  next,
  onPageHide,
}: DocumentPipPlayerProps) {
  const { position, duration } = usePlaybackProgress();
  const { entry, offsetSec } = useTrackLyricsState(track);
  const { url: coverUrl, isYt } = resolvePipArtwork(track);
  const adaptiveRgb = useAdaptiveArtworkRgb(coverUrl ?? undefined, track?.id ?? 'pip');

  const effectiveDuration = duration > 0
    ? duration
    : (track && track.duration_ms > 0 ? Math.round(track.duration_ms / 1000) : 0);

  useEffect(() => {
    if (!track) return;
    void lyricsStore.ensureLyrics(track, effectiveDuration);
  }, [track?.id, track?.title, track?.artist]);

  useEffect(() => {
    const pipDoc = pipWindow.document;
    if (!pipDoc) return;

    if (!pipDoc.head.querySelector('style[data-sw-pip-styles]')) {
      const fontLinks = document.head.querySelectorAll<HTMLLinkElement>(
        'link[href*="fonts.googleapis.com"], link[href*="fonts.gstatic.com"]',
      );
      fontLinks.forEach((link) => {
        const clone = pipDoc.createElement('link');
        clone.rel = link.rel;
        clone.href = link.href;
        if (link.crossOrigin) clone.crossOrigin = link.crossOrigin;
        pipDoc.head.appendChild(clone);
      });

      const styleEl = pipDoc.createElement('style');
      styleEl.setAttribute('data-sw-pip-styles', 'true');
      styleEl.textContent = PIP_STYLES;
      pipDoc.head.appendChild(styleEl);
    }

    const handleHide = () => onPageHide();
    const handleMainUnload = () => {
      try {
        if (!pipWindow.closed) pipWindow.close();
      } catch {
        // Window may already be closing
      }
    };

    pipWindow.addEventListener('pagehide', handleHide);
    window.addEventListener('beforeunload', handleMainUnload);
    return () => {
      pipWindow.removeEventListener('pagehide', handleHide);
      window.removeEventListener('beforeunload', handleMainUnload);
    };
  }, [onPageHide, pipWindow]);

  useEffect(() => {
    if (!pipWindow.document) return;
    const display = track ? (cleanMusicTitle(track.title) || track.title) : 'SW Music';
    pipWindow.document.title = `${display} — SW Music`;
  }, [pipWindow, track?.title]);

  const effectiveTime = position + offsetSec;
  let activeLyricText = '';
  let lyricMuted = false;

  if (!track) {
    activeLyricText = 'Chọn một bài hát trên SW Music';
    lyricMuted = true;
  } else if (entry.status === 'synced' && entry.lines.length > 0) {
    const activeIdx = entry.lines.reduce((acc, line, idx) => (line.time <= effectiveTime ? idx : acc), -1);
    activeLyricText = entry.lines[Math.max(0, activeIdx)]?.text ?? '';
  } else if (entry.status === 'plain' && entry.plainLines.length > 0) {
    activeLyricText = entry.plainLines[0];
  } else if (entry.status === 'instrumental') {
    activeLyricText = 'Bản nhạc không lời';
    lyricMuted = true;
  } else if (entry.status === 'loading' || entry.status === 'idle') {
    activeLyricText = 'Đang đồng bộ lời bài hát…';
    lyricMuted = true;
  } else {
    activeLyricText = playing ? 'Đang phát trên SW Music' : 'Đã tạm dừng';
    lyricMuted = true;
  }

  const ratio = effectiveDuration > 0 ? Math.min(1, Math.max(0, position / effectiveDuration)) : 0;
  const displayTitle = track ? (cleanMusicTitle(track.title) || track.title) : 'Chưa chọn bài';
  const displayArtist = track?.artist || 'SW Music';

  if (!pipWindow.document?.body) return null;

  return createPortal(
    <div
      className="sw-pip-shell"
      data-testid="document-pip-player"
      style={{ '--adaptive-rgb': adaptiveRgb } as CSSProperties}
    >
      <div className="sw-pip-top">
        <div className="sw-pip-art" aria-hidden="true">
          <Disc3 size={22} />
          {coverUrl && (
            <img
              src={coverUrl}
              alt=""
              className={isYt ? 'is-yt-crop' : undefined}
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          )}
        </div>

        <div className="sw-pip-meta">
          <p className="sw-pip-title" title={track?.title}>{displayTitle}</p>
          <p className="sw-pip-artist" title={displayArtist}>{displayArtist}</p>
        </div>
      </div>

      <p className={`sw-pip-lyric${lyricMuted ? ' is-muted' : ''}`} data-testid="pip-lyric-line">
        {activeLyricText}
      </p>

      <div className="sw-pip-bottom">
        <div className="sw-pip-progress" aria-hidden="true">
          <span style={{ transform: `scaleX(${ratio})` }} />
        </div>

        <div className="sw-pip-controls">
          <button
            type="button"
            className={`sw-pip-btn${liked ? ' is-liked' : ''}`}
            aria-label={liked ? 'Bỏ yêu thích' : 'Yêu thích'}
            disabled={!track || !onFavorite}
            onClick={onFavorite}
          >
            <Heart
              size={16}
              fill={liked ? '#22d3ee' : 'none'}
              color={liked ? '#22d3ee' : 'currentColor'}
              aria-hidden="true"
            />
          </button>

          <div className="sw-pip-cluster">
            <button
              type="button"
              className="sw-pip-btn"
              aria-label="Bài trước"
              disabled={!track || !prev}
              onClick={prev}
            >
              <SkipBack size={16} aria-hidden="true" />
            </button>

            <button
              type="button"
              className="sw-pip-btn is-play"
              aria-label={playing ? 'Tạm dừng' : 'Phát'}
              disabled={!track}
              onClick={onTogglePlayback}
            >
              {playing ? (
                <Pause size={17} fill="currentColor" aria-hidden="true" />
              ) : (
                <Play size={17} fill="currentColor" style={{ transform: 'translateX(1px)' }} aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              className="sw-pip-btn"
              aria-label="Bài tiếp theo"
              disabled={!track || !next}
              onClick={next}
            >
              <SkipForward size={16} aria-hidden="true" />
            </button>
          </div>

          <span className="sw-pip-time">
            {formatMiniTime(position)} / {formatMiniTime(effectiveDuration)}
          </span>
        </div>
      </div>
    </div>,
    pipWindow.document.body,
  );
}

