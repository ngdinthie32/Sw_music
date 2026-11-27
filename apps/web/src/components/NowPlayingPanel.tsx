import { memo } from 'react';
import { ArrowLeft, ChevronRight, Disc3, Heart, Mic2, Play, X } from 'lucide-react';
import type { Track } from '@swmusic/contracts';
import { cleanMusicTitle } from '../player/trackSources';
import { CrossfadeArtwork } from './CrossfadeArtwork';
import { MarqueeText } from './MarqueeText';
import type { QueueEntry } from './QueuePanel';

export interface NowPlayingPanelProps {
  track: Track | null;
  sourceName?: string;
  liked: boolean;
  onToggleFavorite?: () => void;
  nextEntry?: QueueEntry | null;
  onPlayNextEntry?: (id: string) => void;
  onOpenQueue: () => void;
  onOpenLyrics: () => void;
  onBack?: () => void;
  onClose: () => void;
}

function resolveArtwork(track: Track | null): { url: string | null; isYt: boolean } {
  if (!track) return { url: null, isYt: false };
  const isYt = track.provider === 'youtube'
    || Boolean(track.youtube_id)
    || track.id.startsWith('yt-')
    || Boolean(track.artwork_url?.includes('i.ytimg.com'));
  if (track.artwork_url) return { url: track.artwork_url, isYt };
  const ytId = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : '');
  if (ytId) return { url: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`, isYt: true };
  return { url: null, isYt };
}

export const NowPlayingPanel = memo(function NowPlayingPanel({
  track,
  sourceName,
  liked,
  onToggleFavorite,
  nextEntry = null,
  onPlayNextEntry,
  onOpenQueue,
  onOpenLyrics,
  onBack,
  onClose,
}: NowPlayingPanelProps) {
  const heading = sourceName?.trim() || 'Đang phát';
  const displayTitle = track ? (cleanMusicTitle(track.title) || track.title) : '';
  const { url: coverUrl, isYt } = resolveArtwork(track);
  const nextTrack = nextEntry?.track ?? null;
  const nextArt = resolveArtwork(nextTrack);
  const nextTitle = nextTrack ? (cleanMusicTitle(nextTrack.title) || nextTrack.title) : '';

  return (
    <aside className="now-playing-panel" id="desktop-now-playing" aria-labelledby="np-panel-heading">
      <header className="rp-header">
        {onBack && (
          <button
            type="button"
            className="rp-back-btn"
            aria-label="Quay lại bảng trước"
            title="Quay lại"
            onClick={onBack}
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
        )}
        <div className="rp-header-text">
          <h2 id="np-panel-heading">{heading}</h2>
          <p>{track ? 'Chế độ đang phát' : 'Chưa có bài đang phát'}</p>
        </div>
        <button
          type="button"
          className="btn-icon sp-queue-close-btn"
          aria-label="Đóng chế độ đang phát"
          title="Đóng (Esc)"
          onClick={onClose}
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div className="np-body">
        {track ? (
          <>
            <div className="np-artwork-wrap">
              <CrossfadeArtwork
                src={coverUrl}
                alt={displayTitle}
                isYouTube={isYt}
                className="np-artwork"
                fallbackIconSize={56}
              />
            </div>

            <div className="np-meta-row">
              <div className="np-meta-text">
                <MarqueeText as="h3" text={displayTitle} className="np-title" title={track.title} />
                <p className="np-artist" title={track.artist}>{track.artist}</p>
              </div>
              {onToggleFavorite && (
                <button
                  type="button"
                  className={`track-action-btn np-fav-btn${liked ? ' active' : ''}`}
                  aria-label={liked ? 'Bỏ yêu thích' : 'Yêu thích'}
                  onClick={onToggleFavorite}
                >
                  <Heart
                    size={20}
                    fill={liked ? 'var(--accent)' : 'none'}
                    color={liked ? 'var(--accent)' : 'currentColor'}
                    aria-hidden="true"
                  />
                </button>
              )}
            </div>

            <section className="np-card" aria-label="Tiếp theo trong hàng đợi">
              <div className="np-card-head">
                <span className="np-card-label">Tiếp theo trong hàng đợi</span>
                <button type="button" className="np-card-link" onClick={onOpenQueue}>
                  Mở hàng đợi
                </button>
              </div>
              {nextEntry && nextTrack ? (
                <button
                  type="button"
                  className="np-next-row"
                  aria-label={`Phát ${nextTitle} của ${nextTrack.artist}`}
                  onClick={() => onPlayNextEntry?.(nextEntry.id)}
                >
                  <span className="np-next-thumb" aria-hidden="true">
                    {nextArt.url ? (
                      <img
                        src={nextArt.url}
                        alt=""
                        loading="lazy"
                        className={nextArt.isYt ? 'is-yt-crop' : undefined}
                      />
                    ) : (
                      <Disc3 size={18} />
                    )}
                    <span className="np-next-play-overlay">
                      <Play size={14} fill="currentColor" />
                    </span>
                  </span>
                  <span className="np-next-info">
                    <strong>{nextTitle}</strong>
                    <small>{nextTrack.artist}</small>
                  </span>
                </button>
              ) : (
                <p className="np-card-empty">Chưa có bài tiếp theo trong hàng đợi.</p>
              )}
            </section>

            <button type="button" className="np-card np-lyrics-shortcut" onClick={onOpenLyrics}>
              <span className="np-lyrics-shortcut-icon" aria-hidden="true">
                <Mic2 size={18} />
              </span>
              <span className="np-lyrics-shortcut-text">
                <strong>Lời bài hát</strong>
                <small>Xem lời đồng bộ theo nhịp nhạc</small>
              </span>
              <ChevronRight size={16} className="np-lyrics-chevron" aria-hidden="true" />
            </button>
          </>
        ) : (
          <div className="np-empty">
            <Disc3 size={42} strokeWidth={1.3} aria-hidden="true" />
            <p>Chọn một bài hát để xem ảnh bìa, hàng đợi tiếp theo và lời bài hát tại đây.</p>
            <button type="button" className="btn-secondary" onClick={onOpenQueue}>
              Mở hàng đợi
            </button>
          </div>
        )}
      </div>
    </aside>
  );
});
