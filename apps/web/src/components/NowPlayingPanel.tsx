import { memo, useState } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Clock, Disc3, Heart, Link2, Maximize2, Mic2, Play, Share2, Sparkles, X } from 'lucide-react';
import type { Track } from '@swmusic/contracts';
import { getPrimaryArtistHref } from '../player/artistDirectory';
import { usePlaybackProgress } from '../player/playbackProgressStore';
import { buildTrackShareUrl, formatShareTimestamp, isShareableTrack } from '../player/shareLinks';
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
  onOpenCinema?: () => void;
  onOpenShareStudio?: () => void;
  onNotify?: (message: string) => void;
  onBack?: () => void;
  onClose: () => void;
}

function NowPlayingShareSheet({
  track,
  canShareLink,
  onOpenShareStudio,
  onCopied,
}: {
  track: Track;
  canShareLink: boolean;
  onOpenShareStudio?: () => void;
  onCopied: (message: string) => void;
}) {
  const { position } = usePlaybackProgress();
  const timeLabel = formatShareTimestamp(position);

  const copyShareUrl = async (atCurrentTime: boolean) => {
    const startSec = atCurrentTime ? position : 0;
    const url = buildTrackShareUrl(track, startSec);
    if (!url) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
    } catch {
      // Clipboard API may require secure origin
    }
    onCopied(
      atCurrentTime
        ? `Đã sao chép liên kết tại mốc ${timeLabel}.`
        : 'Đã sao chép liên kết bài hát.',
    );
  };

  return (
    <div className="np-share-menu" role="group" aria-label="Tùy chọn chia sẻ">
      {onOpenShareStudio && (
        <button
          type="button"
          className="np-share-option"
          data-testid="np-open-share-studio"
          onClick={onOpenShareStudio}
        >
          <Sparkles size={14} aria-hidden="true" />
          <span>Tạo thẻ lời bài hát (Poster PNG)</span>
        </button>
      )}
      {canShareLink && (
        <>
          <button
            type="button"
            className="np-share-option"
            onClick={() => void copyShareUrl(false)}
          >
            <Link2 size={14} aria-hidden="true" />
            <span>Sao chép liên kết từ đầu</span>
          </button>
          <button
            type="button"
            className="np-share-option"
            onClick={() => void copyShareUrl(true)}
          >
            <Clock size={14} aria-hidden="true" />
            <span>Sao chép tại mốc hiện tại ({timeLabel})</span>
          </button>
        </>
      )}
    </div>
  );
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
  onOpenCinema,
  onOpenShareStudio,
  onNotify,
  onBack,
  onClose,
}: NowPlayingPanelProps) {
  const inRouter = useInRouterContext();
  const [shareOpen, setShareOpen] = useState(false);
  const heading = sourceName?.trim() || 'Đang phát';
  const displayTitle = track ? (cleanMusicTitle(track.title) || track.title) : '';
  const { url: coverUrl, isYt } = resolveArtwork(track);
  const nextTrack = nextEntry?.track ?? null;
  const nextArt = resolveArtwork(nextTrack);
  const nextTitle = nextTrack ? (cleanMusicTitle(nextTrack.title) || nextTrack.title) : '';
  const artistHref = track ? getPrimaryArtistHref(track.artist) : null;
  const canShareLink = isShareableTrack(track);
  const canOpenShareMenu = canShareLink || Boolean(track && onOpenShareStudio);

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
        {onOpenCinema && (
          <button
            type="button"
            className="btn-icon sp-queue-close-btn"
            aria-label="Chế độ sân khấu (F)"
            title="Chế độ sân khấu (F)"
            disabled={!track}
            onClick={onOpenCinema}
          >
            <Maximize2 size={16} aria-hidden="true" />
          </button>
        )}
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
                <p className="np-artist" title={track.artist}>
                  {artistHref && inRouter ? (
                    <Link to={artistHref} className="sw-artist-link">{track.artist}</Link>
                  ) : (
                    track.artist
                  )}
                </p>
              </div>
              {canOpenShareMenu && (
                <button
                  type="button"
                  className={`track-action-btn np-fav-btn${shareOpen ? ' active' : ''}`}
                  aria-label="Chia sẻ bài hát"
                  aria-expanded={shareOpen}
                  title="Chia sẻ & tạo thẻ lời bài hát"
                  onClick={() => setShareOpen((prev) => !prev)}
                >
                  <Share2 size={18} aria-hidden="true" />
                </button>
              )}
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

            {canOpenShareMenu && shareOpen && (
              <NowPlayingShareSheet
                track={track}
                canShareLink={canShareLink}
                onOpenShareStudio={
                  onOpenShareStudio
                    ? () => {
                        setShareOpen(false);
                        onOpenShareStudio();
                      }
                    : undefined
                }
                onCopied={(msg) => {
                  setShareOpen(false);
                  onNotify?.(msg);
                }}
              />
            )}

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
