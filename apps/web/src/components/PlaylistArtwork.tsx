import { useMemo } from 'react';
import { Disc3, Music } from 'lucide-react';
import { resolveOfficialYouTubeId } from '@swmusic/contracts';
import type { PlaylistVideoItem } from '../player/personalPlaylists';

export function isYouTubeVideoItem(item: Pick<PlaylistVideoItem, 'provider' | 'youtube_id' | 'artwork_url' | 'id'>): boolean {
  if (item.provider === 'youtube' || Boolean(item.youtube_id)) return true;
  return Boolean(item.artwork_url?.includes('i.ytimg.com'));
}

export function getPlaylistVideoArtwork(item: PlaylistVideoItem): string {
  if (item.artwork_url) return item.artwork_url;
  const ytId = item.youtube_id || (item.provider === 'youtube' || !item.provider ? resolveOfficialYouTubeId(item.id) : '');
  return ytId && /^[a-zA-Z0-9_-]{11}$/.test(ytId) ? `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg` : '';
}

/** Renders either a 2x2 mosaic hero cover or single-track artwork for a personal playlist. */
export function PlaylistCoverArtwork({
  videos,
  variant = 'thumb',
}: {
  videos: PlaylistVideoItem[];
  variant?: 'thumb' | 'hero';
}) {
  const artworkVideos = useMemo(
    () => videos.map((v) => {
      const url = getPlaylistVideoArtwork(v);
      return { item: v, url, yt: isYouTubeVideoItem(v) || url.includes('i.ytimg.com') };
    }),
    [videos],
  );

  if (variant === 'hero' && videos.length >= 4) {
    const tiles = artworkVideos.slice(0, 4);
    return (
      <div className="pl-cover-mosaic" aria-hidden="true">
        {tiles.map(({ item, url, yt }, idx) => (
          <div key={`${item.id}-${idx}`} className="pl-cover-mosaic-cell">
            {url ? (
              <img src={url} alt="" loading="lazy" className={yt ? 'is-yt-crop' : undefined} />
            ) : (
              <Disc3 size={22} />
            )}
          </div>
        ))}
      </div>
    );
  }

  const firstWithArt = artworkVideos.find((entry) => Boolean(entry.url));
  if (firstWithArt) {
    return (
      <img
        src={firstWithArt.url}
        alt=""
        loading="lazy"
        className={firstWithArt.yt ? 'is-yt-crop' : undefined}
      />
    );
  }

  return (
    <span className="pl-cover-fallback" aria-hidden="true">
      <Music size={variant === 'hero' ? 48 : 22} strokeWidth={1.75} />
    </span>
  );
}

export type FloatingMenuPosition = {
  anchorRect?: { left: number; right: number; top: number; bottom: number };
  point?: { x: number; y: number };
};

/** Computes viewport-clamped fixed coordinates for floating context menus. */
export function computeFloatingMenuCoords(
  el: HTMLElement,
  source: FloatingMenuPosition,
  fallbackW = 224,
  fallbackH = 180,
): { left: number; top: number } {
  const rect = el.getBoundingClientRect();
  const menuW = rect.width > 0 ? rect.width : fallbackW;
  const menuH = rect.height > 0 ? rect.height : fallbackH;
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 720;
  const pad = 8;

  let left = pad;
  let top = pad;
  if (source.point) {
    left = source.point.x;
    top = source.point.y;
    if (left + menuW > vw - pad) left -= menuW;
    if (top + menuH > vh - pad) top -= menuH;
  } else if (source.anchorRect) {
    left = source.anchorRect.right - menuW;
    top = source.anchorRect.bottom + 6;
    if (left < pad) left = source.anchorRect.left;
    if (top + menuH > vh - pad) {
      const aboveTop = source.anchorRect.top - menuH - 6;
      top = aboveTop >= pad ? aboveTop : vh - menuH - pad;
    }
    if (left + menuW > vw - pad) left = vw - menuW - pad;
  }

  return {
    left: Math.max(pad, Math.min(left, Math.max(pad, vw - menuW - pad))),
    top: Math.max(pad, Math.min(top, Math.max(pad, vh - menuH - pad))),
  };
}
