import { resolveOfficialYouTubeId, type Track } from '@swmusic/contracts';
import { CURATED_ALBUMS, albumTracksToAllPlayable, type AlbumDetailData } from '../data/curatedAlbums';
import { ALL_CURATED_SHELVES } from '../data/curatedTracks';
import { openCatalogShelves } from '../data/openCatalog';

export interface ArtistSummary {
  slug: string;
  name: string;
  avatarUrl: string | null;
  isYtAvatar: boolean;
  trackCount: number;
  albumCount: number;
  categories: string[];
}

export interface ArtistProfile {
  slug: string;
  name: string;
  isCurated: boolean;
  avatarUrl: string | null;
  isYtAvatar: boolean;
  categories: string[];
  popularTracks: Track[];
  albums: AlbumDetailData[];
  relatedArtists: ArtistSummary[];
}

const GENERIC_LABELS = new Set([
  'youtube',
  'nhac tren may',
  'sw music',
  'kham pha am nhac doc lap',
  'chon mot bai de nghe',
  'chua chon bai',
  'nghe si khong ro',
  'unknown artist',
  'various artists',
  'video youtube',
  'danh sach phat youtube',
]);

export function toArtistSlug(name: string): string {
  if (!name) return '';
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function normalizeGenericCheck(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isGenericArtistLabel(value?: string | null): boolean {
  if (!value) return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  const normalized = normalizeGenericCheck(trimmed);
  if (!normalized || GENERIC_LABELS.has(normalized)) return true;
  return toArtistSlug(trimmed).length === 0;
}

export function splitArtistCredits(rawArtist?: string | null): string[] {
  if (!rawArtist) return [];
  const normalizedParens = rawArtist.replace(
    /\(\s*(?:ft\.?|feat\.?|featuring)\s+([^)]+)\)/gi,
    ', $1',
  );
  const parts = normalizedParens.split(
    /\s+(?:[fF][tT]\.?|[fF][eE][aA][tT](?:[uU][rR][iI][nN][gG])?\.?|[x×&])\s+|\s*[,;/]\s*/,
  );
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of parts) {
    const cleaned = raw.trim();
    if (!cleaned || isGenericArtistLabel(cleaned)) continue;
    const slug = toArtistSlug(cleaned);
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    result.push(cleaned);
  }
  return result;
}

export function getPrimaryArtistName(rawArtist?: string | null): string | null {
  return splitArtistCredits(rawArtist)[0] ?? null;
}

export function humanizeArtistSlug(slug: string): string {
  const clean = decodeURIComponent(slug || '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!clean) return 'Nghệ sĩ';
  return clean
    .split(/\s+/)
    .map((word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : ''))
    .join(' ');
}

function getTrackDedupKey(track: Track): string {
  const rawYt = track.youtube_id
    || (track.id.startsWith('yt-') ? track.id.slice(3) : (track.provider === 'youtube' ? track.id : ''));
  if (rawYt) {
    return `yt:${resolveOfficialYouTubeId(rawYt)}`;
  }
  return `id:${track.id}`;
}

function isYtArtworkUrl(url?: string | null): boolean {
  return Boolean(url && /i\.ytimg\.com/i.test(url));
}

function pickBetterTrack(existing: Track, incoming: Track): Track {
  const existingHasNonYtArt = Boolean(existing.artwork_url && !isYtArtworkUrl(existing.artwork_url));
  const incomingHasNonYtArt = Boolean(incoming.artwork_url && !isYtArtworkUrl(incoming.artwork_url));
  const bestArtwork = existingHasNonYtArt
    ? existing.artwork_url
    : incomingHasNonYtArt
      ? incoming.artwork_url
      : (existing.artwork_url || incoming.artwork_url || null);
  const bestDuration = existing.duration_ms > 0 ? existing.duration_ms : incoming.duration_ms;
  const bestAlbum = existing.album || incoming.album;
  const isYt = existing.provider === 'youtube' || incoming.provider === 'youtube' || Boolean(existing.youtube_id || incoming.youtube_id);
  return {
    ...existing,
    artwork_url: bestArtwork,
    duration_ms: bestDuration,
    ...(bestAlbum ? { album: bestAlbum } : {}),
    ...(isYt ? { analytics_allowed: false } : {}),
  };
}

function isMzstaticSquareUrl(url?: string | null): boolean {
  return Boolean(url && /\.mzstatic\.com\//i.test(url));
}

interface RankedCoverCandidate {
  url: string;
  rank: number;
}

function pickHigherRankedCover(
  current: RankedCoverCandidate | null,
  url: string | null | undefined,
  rank: number,
): RankedCoverCandidate | null {
  const trimmed = url?.trim() || '';
  if (!trimmed) return current;
  if (!current || rank > current.rank) {
    return { url: trimmed, rank };
  }
  return current;
}

interface InternalArtistAccumulator {
  slug: string;
  nameCounts: Map<string, number>;
  preferredAlbumName: string | null;
  primaryAlbumCover: RankedCoverCandidate | null;
  primaryTrackCover: RankedCoverCandidate | null;
  collabFallbackCover: RankedCoverCandidate | null;
  categories: Set<string>;
  collaborators: Set<string>;
  trackMap: Map<string, { track: Track; score: number }>;
  primaryAlbums: Map<string, AlbumDetailData>;
  featuredAlbums: Map<string, AlbumDetailData>;
}

const curatedIndex = (() => {
  const artists = new Map<string, InternalArtistAccumulator>();

  const getOrCreate = (displayName: string): InternalArtistAccumulator | null => {
    if (isGenericArtistLabel(displayName)) return null;
    const slug = toArtistSlug(displayName);
    if (!slug) return null;
    let entry = artists.get(slug);
    if (!entry) {
      entry = {
        slug,
        nameCounts: new Map(),
        preferredAlbumName: null,
        primaryAlbumCover: null,
        primaryTrackCover: null,
        collabFallbackCover: null,
        categories: new Set(),
        collaborators: new Set(),
        trackMap: new Map(),
        primaryAlbums: new Map(),
        featuredAlbums: new Map(),
      };
      artists.set(slug, entry);
    }
    entry.nameCounts.set(displayName, (entry.nameCounts.get(displayName) ?? 0) + 1);
    return entry;
  };

  const addTrackForCredits = (
    track: Track,
    baseScore: number,
    category?: string,
    options?: {
      albumOwnerSlug?: string | null;
      trackOwnArtworkUrl?: string | null;
    },
  ) => {
    const credits = splitArtistCredits(track.artist);
    const creditSlugs = credits.map(toArtistSlug).filter(Boolean);
    const isSoloTrack = credits.length === 1;

    credits.forEach((creditName, idx) => {
      const acc = getOrCreate(creditName);
      if (!acc) return;
      if (category && category !== 'data') acc.categories.add(category);
      for (const otherSlug of creditSlugs) {
        if (otherSlug !== acc.slug) acc.collaborators.add(otherSlug);
      }

      // Never allow another artist's solo primary album cover to bleed onto a collaborator or guest artist
      const isForeignAlbumCover = Boolean(options?.albumOwnerSlug && options.albumOwnerSlug !== acc.slug);
      const candidateArt = isForeignAlbumCover
        ? (options?.trackOwnArtworkUrl ?? null)
        : (track.artwork_url ?? options?.trackOwnArtworkUrl ?? null);

      if (candidateArt) {
        const nonYt = !isYtArtworkUrl(candidateArt);
        const mzBonus = isMzstaticSquareUrl(candidateArt) ? 5 : 0;
        if (idx === 0) {
          // Tier 2: Primary Track (idx === 0), solo preferred over collab, high-res square preferred over YouTube 4:3
          const tier2Rank = (nonYt ? 200 : 100) + (isSoloTrack ? 20 : 0) + mzBonus;
          acc.primaryTrackCover = pickHigherRankedCover(acc.primaryTrackCover, candidateArt, tier2Rank);
        } else {
          // Tier 3: Collab Fallback (idx > 0), strictly isolated so it can never overwrite Tier 1 or Tier 2
          const tier3Rank = (nonYt ? 60 : 30) + mzBonus + (options?.albumOwnerSlug ? 0 : 4);
          acc.collabFallbackCover = pickHigherRankedCover(acc.collabFallbackCover, candidateArt, tier3Rank);
        }
      }

      const roleBonus = idx === 0 ? 40 : 12;
      const score = baseScore + roleBonus;
      const key = getTrackDedupKey(track);
      const prev = acc.trackMap.get(key);
      if (prev) {
        acc.trackMap.set(key, {
          track: pickBetterTrack(prev.track, track),
          score: Math.max(prev.score, score),
        });
      } else {
        acc.trackMap.set(key, { track, score });
      }
    });
  };

  // 1. Curated shelves (hot hits & mood/genre shelves)
  for (const shelf of ALL_CURATED_SHELVES) {
    shelf.tracks.forEach((track, idx) => {
      const rankBoost = Math.max(0, 60 - idx * 2);
      addTrackForCredits(track, 200 + rankBoost, shelf.category);
    });
  }

  // 2. Curated albums (26 verified albums)
  for (const album of CURATED_ALBUMS) {
    if ((album as { data_origin?: string }).data_origin === 'synthetic_fixture') continue;
    const albumCredits = splitArtistCredits(album.artist_name);
    const primaryAlbumOwnerSlug = albumCredits[0] ? toArtistSlug(albumCredits[0]) : null;

    albumCredits.forEach((creditName, idx) => {
      const acc = getOrCreate(creditName);
      if (!acc) return;
      if (idx === 0 && !acc.preferredAlbumName && albumCredits.length === 1) {
        acc.preferredAlbumName = album.artist_name.trim();
      } else if (!acc.preferredAlbumName) {
        acc.preferredAlbumName = creditName;
      }
      if (album.category && album.category !== 'data') {
        acc.categories.add(album.category);
      }

      if (idx === 0) {
        acc.primaryAlbums.set(album.release_id, album);
        if (album.cover_url) {
          // Tier 1: Primary Album (strictly idx === 0 on album.artist_name)
          const nonYt = !isYtArtworkUrl(album.cover_url);
          const soloBonus = albumCredits.length === 1 ? 20 : 0;
          const mzBonus = isMzstaticSquareUrl(album.cover_url) ? 10 : 0;
          const tier1Rank = (nonYt ? 400 : 300) + soloBonus + mzBonus;
          acc.primaryAlbumCover = pickHigherRankedCover(acc.primaryAlbumCover, album.cover_url, tier1Rank);
        }
      } else if (!acc.primaryAlbums.has(album.release_id)) {
        acc.featuredAlbums.set(album.release_id, album);
      }
    });

    for (const rawItem of album.tracks ?? []) {
      const playable = albumTracksToAllPlayable([rawItem], album.cover_url)[0];
      if (!playable) continue;
      const enriched: Track = {
        ...playable,
        album: album.release_title,
      };
      const rawTrackYtId =
        rawItem.provider === 'youtube' && rawItem.provider_track_id
          ? resolveOfficialYouTubeId(rawItem.provider_track_id)
          : null;
      const trackOwnArtworkUrl = rawTrackYtId
        ? `https://i.ytimg.com/vi/${rawTrackYtId}/hqdefault.jpg`
        : (rawItem.provider !== 'youtube' ? playable.artwork_url : null);

      const popularityBoost = Math.min(90, Math.round((rawItem.play_count || 0) / 10000));
      addTrackForCredits(enriched, 100 + popularityBoost, album.category, {
        albumOwnerSlug: primaryAlbumOwnerSlug,
        trackOwnArtworkUrl,
      });

      for (const creditName of splitArtistCredits(rawItem.artist)) {
        const acc = getOrCreate(creditName);
        if (acc && !acc.primaryAlbums.has(album.release_id)) {
          acc.featuredAlbums.set(album.release_id, album);
        }
      }
    }
  }

  // 3. Open CC BY 4.0 catalog tracks
  for (const shelf of openCatalogShelves) {
    shelf.tracks.forEach((track, idx) => {
      const rankBoost = Math.max(0, 40 - idx);
      addTrackForCredits(track, 90 + rankBoost, 'chill');
    });
  }

  // Finalize immutable profiles
  const summaries = new Map<string, ArtistSummary>();
  const rawProfiles = new Map<
    string,
    {
      slug: string;
      name: string;
      avatarUrl: string | null;
      isYtAvatar: boolean;
      categories: string[];
      collaborators: Set<string>;
      popularTracks: Track[];
      albums: AlbumDetailData[];
    }
  >();

  for (const [slug, acc] of artists.entries()) {
    let bestName = acc.preferredAlbumName ?? '';
    if (!bestName) {
      let maxCount = -1;
      for (const [candidate, count] of acc.nameCounts.entries()) {
        if (count > maxCount) {
          maxCount = count;
          bestName = candidate;
        }
      }
    }
    // Strict Tier 1 (Primary Album) -> Tier 2 (Primary Track idx === 0) -> Tier 3 (Collab Fallback idx > 0)
    const avatarUrl =
      acc.primaryAlbumCover?.url
      ?? acc.primaryTrackCover?.url
      ?? acc.collabFallbackCover?.url
      ?? null;
    const isYtAvatar = isYtArtworkUrl(avatarUrl);
    const popularTracks = [...acc.trackMap.values()]
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.track);

    const albumList = acc.primaryAlbums.size > 0
      ? [...acc.primaryAlbums.values()]
      : [...acc.featuredAlbums.values()];
    albumList.sort((a, b) => (b.release_date || '').localeCompare(a.release_date || ''));

    const categories = [...acc.categories];
    rawProfiles.set(slug, {
      slug,
      name: bestName || humanizeArtistSlug(slug),
      avatarUrl,
      isYtAvatar,
      categories,
      collaborators: acc.collaborators,
      popularTracks,
      albums: albumList,
    });
    summaries.set(slug, {
      slug,
      name: bestName || humanizeArtistSlug(slug),
      avatarUrl,
      isYtAvatar,
      trackCount: popularTracks.length,
      albumCount: albumList.length,
      categories,
    });
  }

  const profiles = new Map<string, ArtistProfile>();
  for (const [slug, item] of rawProfiles.entries()) {
    const scoredRelated: Array<{ summary: ArtistSummary; score: number }> = [];
    for (const [otherSlug, otherSummary] of summaries.entries()) {
      if (otherSlug === slug) continue;
      let score = 0;
      if (item.collaborators.has(otherSlug)) score += 12;
      for (const cat of item.categories) {
        if (otherSummary.categories.includes(cat)) score += 4;
      }
      if (item.categories[0] && otherSummary.categories[0] === item.categories[0]) {
        score += 3;
      }
      if (score > 0) {
        score += Math.min(4, otherSummary.albumCount) + Math.min(3, Math.floor(otherSummary.trackCount / 4));
        scoredRelated.push({ summary: otherSummary, score });
      }
    }
    scoredRelated.sort((a, b) => b.score - a.score || b.summary.trackCount - a.summary.trackCount);

    profiles.set(slug, {
      slug: item.slug,
      name: item.name,
      isCurated: true,
      avatarUrl: item.avatarUrl,
      isYtAvatar: item.isYtAvatar,
      categories: item.categories,
      popularTracks: item.popularTracks,
      albums: item.albums,
      relatedArtists: scoredRelated.slice(0, 6).map((r) => r.summary),
    });
  }

  return profiles;
})();

export function listCuratedArtistProfiles(): ArtistProfile[] {
  return [...curatedIndex.values()];
}

export function selectArtistAvatarForSlug(
  targetSlug: string,
  sources: {
    albums?: readonly AlbumDetailData[];
    tracks?: readonly Track[];
  },
): string | null {
  let primaryAlbumCover: RankedCoverCandidate | null = null;
  let primaryTrackCover: RankedCoverCandidate | null = null;
  let collabFallbackCover: RankedCoverCandidate | null = null;
  const foreignPrimaryAlbumCovers = new Set<string>();

  for (const album of sources.albums ?? []) {
    const albumCredits = splitArtistCredits(album.artist_name);
    const ownerSlug = albumCredits[0] ? toArtistSlug(albumCredits[0]) : null;
    if (ownerSlug === targetSlug && album.cover_url) {
      const nonYt = !isYtArtworkUrl(album.cover_url);
      const soloBonus = albumCredits.length === 1 ? 20 : 0;
      const mzBonus = isMzstaticSquareUrl(album.cover_url) ? 10 : 0;
      const tier1Rank = (nonYt ? 400 : 300) + soloBonus + mzBonus;
      primaryAlbumCover = pickHigherRankedCover(primaryAlbumCover, album.cover_url, tier1Rank);
    } else if (ownerSlug && ownerSlug !== targetSlug && album.cover_url) {
      foreignPrimaryAlbumCovers.add(album.cover_url.trim());
    }
  }

  for (const track of sources.tracks ?? []) {
    if (!track) continue;
    const credits = splitArtistCredits(track.artist);
    const idx = credits.findIndex((c) => toArtistSlug(c) === targetSlug);
    if (idx < 0) continue;
    const rawArt = track.artwork_url?.trim() || '';
    const isForeignCover = Boolean(rawArt && foreignPrimaryAlbumCovers.has(rawArt));
    const rawYt =
      track.youtube_id
      || (track.id.startsWith('yt-') ? track.id.slice(3) : track.provider === 'youtube' ? track.id : '');
    const candidateArt = isForeignCover
      ? (rawYt ? `https://i.ytimg.com/vi/${resolveOfficialYouTubeId(rawYt)}/hqdefault.jpg` : '')
      : rawArt;
    if (!candidateArt) continue;

    const nonYt = !isYtArtworkUrl(candidateArt);
    const mzBonus = isMzstaticSquareUrl(candidateArt) ? 5 : 0;
    if (idx === 0) {
      const isSolo = credits.length === 1;
      const tier2Rank = (nonYt ? 200 : 100) + (isSolo ? 20 : 0) + mzBonus;
      primaryTrackCover = pickHigherRankedCover(primaryTrackCover, candidateArt, tier2Rank);
    } else {
      const tier3Rank = (nonYt ? 60 : 30) + mzBonus;
      collabFallbackCover = pickHigherRankedCover(collabFallbackCover, candidateArt, tier3Rank);
    }
  }

  return primaryAlbumCover?.url ?? primaryTrackCover?.url ?? collabFallbackCover?.url ?? null;
}

export function isCuratedArtistSlug(slug: string): boolean {
  return curatedIndex.has(slug);
}

export function buildArtistProfilePath(artistName?: string | null): string | null {
  if (isGenericArtistLabel(artistName)) return null;
  const trimmed = artistName!.trim();
  const slug = toArtistSlug(trimmed);
  if (!slug) return null;
  if (curatedIndex.has(slug)) {
    return `/artist/${slug}`;
  }
  return `/artist/${slug}?name=${encodeURIComponent(trimmed)}`;
}

export function getPrimaryArtistHref(rawArtist?: string | null): string | null {
  const primary = getPrimaryArtistName(rawArtist);
  if (!primary) return null;
  return buildArtistProfilePath(primary);
}

export function resolveArtistProfile(
  rawSlug: string,
  options?: {
    fallbackName?: string | null;
    extraTracks?: readonly Track[];
  },
): ArtistProfile {
  const cleanSlug = toArtistSlug(rawSlug) || rawSlug.trim().toLowerCase();
  const matchingExtras: Track[] = [];
  let matchedDisplayName: string | null = null;

  if (options?.extraTracks?.length) {
    for (const track of options.extraTracks) {
      if (!track) continue;
      const credits = splitArtistCredits(track.artist);
      const hit = credits.find((credit) => toArtistSlug(credit) === cleanSlug);
      if (hit) {
        if (!matchedDisplayName) matchedDisplayName = hit;
        matchingExtras.push(track);
      }
    }
  }

  const curated = curatedIndex.get(cleanSlug);
  if (curated) {
    if (matchingExtras.length === 0) return curated;
    const seen = new Set(curated.popularTracks.map(getTrackDedupKey));
    const mergedTracks = [...curated.popularTracks];
    for (const extra of matchingExtras) {
      const key = getTrackDedupKey(extra);
      if (!seen.has(key)) {
        seen.add(key);
        mergedTracks.push(extra);
      }
    }
    return mergedTracks.length === curated.popularTracks.length
      ? curated
      : { ...curated, popularTracks: mergedTracks };
  }

  const dedupedExtras = new Map<string, Track>();
  for (const extra of matchingExtras) {
    const key = getTrackDedupKey(extra);
    const existing = dedupedExtras.get(key);
    dedupedExtras.set(key, existing ? pickBetterTrack(existing, extra) : extra);
  }
  const fallbackTracks = [...dedupedExtras.values()];
  const explicitName = options?.fallbackName && !isGenericArtistLabel(options.fallbackName)
    ? options.fallbackName.trim()
    : null;
  const resolvedName = explicitName ?? matchedDisplayName ?? humanizeArtistSlug(cleanSlug);
  const avatarUrl = selectArtistAvatarForSlug(cleanSlug, { tracks: fallbackTracks });

  return {
    slug: cleanSlug,
    name: resolvedName,
    isCurated: false,
    avatarUrl,
    isYtAvatar: isYtArtworkUrl(avatarUrl),
    categories: [],
    popularTracks: fallbackTracks,
    albums: [],
    relatedArtists: [],
  };
}

