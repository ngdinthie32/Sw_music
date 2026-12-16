import { useEffect, useMemo, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { Disc3 } from 'lucide-react';
import { resolveOfficialYouTubeId, type Track } from '@swmusic/contracts';
import { CURATED_ALBUMS } from '../data/curatedAlbums';
import { normalizeMusicQuery } from '../data/openCatalog';

const YT_THUMB_RE = /^https?:\/\/i\.ytimg\.com\/vi\/([A-Za-z0-9_-]{11})\/(maxresdefault|sddefault|hqdefault|mqdefault|default)\.jpg(?:\?.*)?$/i;
const LOW_RES_YT_COVER_RE = /i\.ytimg\.com\/vi\/[^/]+\/(?:hqdefault|mqdefault|default)\.jpg/i;

export function buildArtworkCandidateChain(rawSrc?: string | null): string[] {
  const trimmed = rawSrc?.trim() || '';
  if (!trimmed) return [];
  const match = YT_THUMB_RE.exec(trimmed);
  if (!match) return [trimmed];

  const videoId = match[1];
  const variant = match[2].toLowerCase();
  if (variant === 'sddefault') {
    return [
      `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
      `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    ];
  }
  return [
    `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/sddefault.jpg`,
    `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  ];
}

export function isFourByThreeYouTubeThumb(url?: string | null, fallbackIsYt = false): boolean {
  if (!url) return false;
  if (/\/maxresdefault\.jpg(?:\?.*)?$/i.test(url)) return false;
  return url.includes('i.ytimg.com') || fallbackIsYt;
}

let cachedHighResAlbumCovers: {
  byYtId: Map<string, { cover: string; artistNorms: string[] }>;
  byNativeId: Map<string, string>;
  byAlbumTitle: Map<string, string>;
} | null = null;

function getHighResAlbumCoverIndex() {
  if (cachedHighResAlbumCovers) return cachedHighResAlbumCovers;
  const byYtId = new Map<string, { cover: string; artistNorms: string[] }>();
  const byNativeId = new Map<string, string>();
  const byAlbumTitle = new Map<string, string>();

  for (const album of CURATED_ALBUMS) {
    const cover = album.cover_url?.trim();
    if (!cover || LOW_RES_YT_COVER_RE.test(cover)) continue;

    const normTitle = normalizeMusicQuery(album.release_title);
    if (normTitle && !byAlbumTitle.has(normTitle)) {
      byAlbumTitle.set(normTitle, cover);
    }
    const albumArtistNorm = normalizeMusicQuery(album.artist_name);

    for (const item of album.tracks ?? []) {
      if (item.provider_track_id) {
        if (item.provider === 'youtube') {
          const normYt = resolveOfficialYouTubeId(item.provider_track_id);
          if (normYt && !byYtId.has(normYt)) {
            const trackArtistNorm = normalizeMusicQuery(item.artist);
            const artistNorms = [albumArtistNorm, trackArtistNorm].filter(Boolean);
            byYtId.set(normYt, { cover, artistNorms });
          }
        } else {
          if (!byNativeId.has(item.provider_track_id)) {
            byNativeId.set(item.provider_track_id, cover);
          }
          if (item.provider === 'jamendo') {
            byNativeId.set(`jamendo:${item.provider_track_id}`, cover);
          }
        }
      }
      if (item.recording_id && !byNativeId.has(item.recording_id)) {
        byNativeId.set(item.recording_id, cover);
      }
    }
  }

  cachedHighResAlbumCovers = { byYtId, byNativeId, byAlbumTitle };
  return cachedHighResAlbumCovers;
}

/**
 * Resolves the crispest available artwork URL for a Track:
 * 1. Square high-resolution album `cover_url` from `CURATED_ALBUMS` when available.
 * 2. Track's explicit non-YouTube `artwork_url`.
 * 3. YouTube thumbnail URL (automatically upgraded via `buildArtworkCandidateChain`).
 */
export function resolveHighResTrackArtwork(
  track: Track | null | undefined,
): { url: string | null; isYt: boolean } {
  if (!track) return { url: null, isYt: false };

  const rawYt = track.youtube_id
    || (track.id.startsWith('yt-') ? track.id.slice(3) : (track.provider === 'youtube' ? track.id : ''));
  const normYt = rawYt ? resolveOfficialYouTubeId(rawYt) : '';

  const index = getHighResAlbumCoverIndex();
  const ytHit = normYt ? index.byYtId.get(normYt) : undefined;
  const trackArtistNorm = track.artist ? normalizeMusicQuery(track.artist) : '';
  const isGenericArtist = !trackArtistNorm || trackArtistNorm === 'youtube' || trackArtistNorm === 'video youtube';
  const ytArtistMatches = Boolean(
    ytHit
      && (isGenericArtist
        || ytHit.artistNorms.length === 0
        || ytHit.artistNorms.some((a) => a.includes(trackArtistNorm) || trackArtistNorm.includes(a))),
  );
  const curatedSquareCover =
    (ytHit && ytArtistMatches ? ytHit.cover : undefined)
    ?? index.byNativeId.get(track.id)
    ?? (track.album ? index.byAlbumTitle.get(normalizeMusicQuery(track.album)) : undefined);

  if (curatedSquareCover) {
    return {
      url: curatedSquareCover,
      isYt: curatedSquareCover.includes('i.ytimg.com'),
    };
  }

  if (track.artwork_url && !track.artwork_url.includes('i.ytimg.com')) {
    return { url: track.artwork_url, isYt: false };
  }

  if (track.artwork_url) {
    return { url: track.artwork_url, isYt: true };
  }

  if (normYt) {
    return { url: `https://i.ytimg.com/vi/${normYt}/hqdefault.jpg`, isYt: true };
  }

  const isYt = track.provider === 'youtube' || Boolean(track.youtube_id) || track.id.startsWith('yt-');
  return { url: null, isYt };
}

export function CrossfadeArtwork({
  src,
  alt = '',
  isYouTube = false,
  className = '',
  imgClassName = '',
  fallback,
  fallbackIconSize = 24,
}: {
  src?: string | null;
  alt?: string;
  isYouTube?: boolean;
  className?: string;
  imgClassName?: string;
  fallback?: ReactNode;
  fallbackIconSize?: number;
}) {
  const normalizedSrc = src?.trim() || null;
  const candidates = useMemo(() => buildArtworkCandidateChain(normalizedSrc), [normalizedSrc]);
  const [tierState, setTierState] = useState<{ baseSrc: string | null; index: number }>({
    baseSrc: normalizedSrc,
    index: 0,
  });

  const activeTierIndex = tierState.baseSrc === normalizedSrc ? tierState.index : 0;
  const activeCandidate = candidates[activeTierIndex] ?? null;

  const [prevSrc, setPrevSrc] = useState<string | null>(null);
  const [prevYt, setPrevYt] = useState(false);
  const lastBaseRef = useRef<string | null>(normalizedSrc);
  const lastResolvedUrlRef = useRef<string | null>(activeCandidate);
  const lastYtRef = useRef<boolean>(isFourByThreeYouTubeThumb(activeCandidate, isYouTube));

  const currentYt = isFourByThreeYouTubeThumb(activeCandidate, isYouTube);

  useEffect(() => {
    if (lastBaseRef.current !== normalizedSrc) {
      if (lastResolvedUrlRef.current && lastResolvedUrlRef.current !== activeCandidate) {
        setPrevSrc(lastResolvedUrlRef.current);
        setPrevYt(lastYtRef.current);
        const timer = window.setTimeout(() => setPrevSrc(null), 240);
        lastBaseRef.current = normalizedSrc;
        lastResolvedUrlRef.current = activeCandidate;
        lastYtRef.current = currentYt;
        return () => window.clearTimeout(timer);
      }
      lastBaseRef.current = normalizedSrc;
    }
    lastResolvedUrlRef.current = activeCandidate;
    lastYtRef.current = currentYt;
    return undefined;
  }, [activeCandidate, currentYt, normalizedSrc]);

  const stepDownOrFail = () => {
    setTierState((prev) => {
      const curIdx = prev.baseSrc === normalizedSrc ? prev.index : 0;
      return { baseSrc: normalizedSrc, index: curIdx + 1 };
    });
  };

  const handleLoad = (event: SyntheticEvent<HTMLImageElement>) => {
    const img = event.currentTarget;
    if (activeTierIndex + 1 < candidates.length && img.naturalWidth <= 160) {
      stepDownOrFail();
    }
  };

  const showCurrent = Boolean(activeCandidate);
  const prevIsYt = Boolean(prevSrc && isFourByThreeYouTubeThumb(prevSrc, prevYt));

  return (
    <span className={`sw-crossfade-art${className ? ` ${className}` : ''}`}>
      {prevSrc && prevSrc !== activeCandidate && (
        <img
          src={prevSrc}
          alt=""
          aria-hidden="true"
          className={`sw-crossfade-img is-prev${prevIsYt ? ' is-yt-crop' : ''}${imgClassName ? ` ${imgClassName}` : ''}`}
        />
      )}
      {showCurrent && activeCandidate ? (
        <img
          key={activeCandidate}
          src={activeCandidate}
          alt={alt}
          className={`sw-crossfade-img is-curr${prevSrc ? ' is-fading' : ''}${currentYt ? ' is-yt-crop' : ''}${imgClassName ? ` ${imgClassName}` : ''}`}
          onLoad={handleLoad}
          onError={stepDownOrFail}
        />
      ) : (
        <span className="sw-crossfade-fallback" aria-hidden="true">
          {fallback ?? <Disc3 size={fallbackIconSize} strokeWidth={1.4} />}
        </span>
      )}
    </span>
  );
}
