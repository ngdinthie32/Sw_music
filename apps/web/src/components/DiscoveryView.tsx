// apps/web/src/components/DiscoveryView.tsx
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { Track } from '@swmusic/contracts';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Heart,
  Library,
  Pause,
  Play,
  Shuffle,
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import type { AccountUser } from '../account/client';
import { CrossfadeArtwork } from './CrossfadeArtwork';
import { DailyMixesSection } from './DailyMixesSection';
import { EqualizerBars } from './EqualizerBars';
import { ALL_CURATED_SHELVES, type CuratedShelfData } from '../data/curatedTracks';
import { CURATED_ALBUMS, albumTracksToAllPlayable, type AlbumDetailData } from '../data/curatedAlbums';
import { generateDailyMixes, getTodayDateString, normalizeMixTrackKeys } from '../player/dailyMixEngine';
import { extractArtworkRgb, getDeterministicArtworkRgb, useAdaptiveArtworkRgb } from '../player/artworkColor';
import {
  DISCOVERY_FILTERS,
  filterAndOrderShelves,
  getTimeOfDayRule,
  type DiscoveryFilter
} from '../player/dynamicShelfRules';
import {
  computePersonalizedRecommendations,
  getArtistReleaseRadarLocalTracks,
  loadInteractionSignals,
} from '../player/personalRecommender';
import {
  cleanMusicTitle,
  resolveOfficialYouTubeId,
  youtubeTrackSelection,
  type YouTubeSelection,
  type YouTubeVideo
} from '../player/trackSources';
import './discovery.css';
import { usePlaybackProfile } from '../config/playbackProfile';

export interface DiscoveryViewProps {
  tracks?: Track[];
  user?: AccountUser | null;
  favorites?: Track[];
  recentPlayed?: Track[];
  onPlayAudio?: (track: Track) => void;
  onPlayRadio?: () => void;
  onPlayYouTube?: (selection: YouTubeSelection) => void;
  onPlayAlbum?: (album: AlbumDetailData, tracks: Track[]) => void;
  activeQueueName?: string;
  activeTrackId?: string | null;
  activeArtworkUrl?: string | null;
  activePlaying?: boolean;
  onTogglePlayback?: () => void;
}

const FAVORITES_RGB = '79, 70, 229';
const DAILY_MIX_STORAGE_KEY = 'swmusic.daily-mix.v3';
const HOME_VISIT_SEED_KEY = 'sw:home_visit_seed_v1';
const EDITORIAL_TABLE_ID = 'editorial_picks';
const ROLLING_THEMATIC_SHELVES = new Set([
  'global_hot_trend',
  'vpop_hot_trend',
  'indie_viet_chill',
  'kpop_asian_hits',
  'pop_dance_energy',
]);

const FILTER_ALBUM_KEYWORDS: Partial<Record<DiscoveryFilter, readonly string[]>> = {
  vpop: ['vpop', 'genz', 'ballad'],
  kpop: ['kpop', 'asian'],
  international: ['international', 'pop', 'r&b'],
  chill: ['indie', 'chill', 'ballad'],
};

function formatEditorialDuration(durationMs?: number | null): string {
  if (!durationMs || durationMs <= 0) return '—';
  const totalSec = Math.round(durationMs / 1000);
  return `${Math.floor(totalSec / 60)}:${String(totalSec % 60).padStart(2, '0')}`;
}

function formatEditorialCategoryLabel(category?: string): string {
  const norm = (category ?? '').toLowerCase();
  if (norm.includes('kpop')) return 'K-POP TUYỂN CHỌN';
  if (norm.includes('indie')) return 'INDIE & CHILL';
  if (norm.includes('international') || norm.includes('r&b')) return 'QUỐC TẾ NỔI BẬT';
  if (norm.includes('vpop') || norm.includes('ballad')) return 'V-POP BIÊN TẬP';
  return 'ALBUM TUYỂN CHỌN';
}

function pickDiverseEditorialTracks(pool: readonly Track[], count = 8): Track[] {
  const picked: Track[] = [];
  const usedIds = new Set<string>();
  const usedArtists = new Set<string>();
  for (const track of pool) {
    if (picked.length >= count) break;
    const artistKey = track.artist.trim().toLowerCase();
    if (usedIds.has(track.id) || usedArtists.has(artistKey)) continue;
    usedIds.add(track.id);
    usedArtists.add(artistKey);
    picked.push(track);
  }
  if (picked.length < count) {
    for (const track of pool) {
      if (picked.length >= count) break;
      if (usedIds.has(track.id)) continue;
      usedIds.add(track.id);
      picked.push(track);
    }
  }
  return picked;
}

function getHomeVisitSeed(): number {
  if ((globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT) {
    return 0;
  }
  if (typeof window === 'undefined' || !window.sessionStorage) {
    return 0;
  }
  try {
    const raw = window.sessionStorage.getItem(HOME_VISIT_SEED_KEY);
    const prev = raw ? Number.parseInt(raw, 10) : 0;
    const nextVisit = Number.isFinite(prev) && prev >= 0 ? prev + 1 : 1;
    window.sessionStorage.setItem(HOME_VISIT_SEED_KEY, String(nextVisit));
    const timeStep = Math.floor(Date.now() / (20 * 60 * 1000)) % 97;
    return nextVisit + timeStep;
  } catch {
    return 0;
  }
}

const ARTIST_SHELF_MATCHERS: Record<string, string[]> = {
  doja_cat_hits: ['doja cat'],
  the_weeknd_hits: ['the weeknd'],
  phung_khanh_linh_vpop: ['phùng khánh linh', 'phung khanh linh'],
};

const SHELF_CATEGORY_KEYWORDS: Record<string, string[]> = {
  editorial_picks: ['vpop', 'indie', 'international', 'pop'],
  global_hot_trend: ['international', 'pop'],
  vpop_hot_trend: ['vpop', 'genz'],
  vpop_ballad_favorites: ['vpop', 'ballad'],
  indie_viet_chill: ['indie', 'vpop'],
  kpop_asian_hits: ['kpop', 'asian'],
  pop_dance_energy: ['energy', 'international', 'pop'],
  doja_cat_hits: ['international', 'pop', 'r&b'],
  the_weeknd_hits: ['international', 'r&b'],
  phung_khanh_linh_vpop: ['vpop', 'pop'],
};

const JUNK_TITLE_REGEX = /tuyển\s*tập|liên\s*khúc|\b\d+\s*bài|top\s*\d+|cover|guitar\s*cover|nhạc\s*không\s*lời|karaoke|beat\s*chuẩn|mashup\s*\d+/i;

function isCleanSingleTrack(t: Track): boolean {
  if (!t.title) return false;
  if (JUNK_TITLE_REGEX.test(t.title)) return false;
  if (t.duration_ms && t.duration_ms > 420_000) return false;
  return true;
}

function normalizeArtistText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();
}

function trackMatchesArtistShelf(track: Track, matchers: readonly string[]): boolean {
  const normArtist = normalizeArtistText(track.artist || '');
  return matchers.some((m) => normArtist.includes(normalizeArtistText(m)));
}

function readTodayMixVariant(day: string): number {
  try {
    const saved = JSON.parse(localStorage.getItem(DAILY_MIX_STORAGE_KEY) ?? 'null');
    if (saved?.day === day && Number.isSafeInteger(saved.variant) && saved.variant > 0) {
      return Number(saved.variant);
    }
  } catch {}
  return 0;
}

const PERSONALIZED_CANDIDATE_KEYS: ReadonlyArray<{ id: string; yt?: string }> = (() => {
  const seen = new Set<string>();
  const list: Array<{ id: string; yt?: string }> = [];
  for (const shelf of ALL_CURATED_SHELVES) {
    for (const track of shelf.tracks) {
      const key = track.youtube_id || track.id;
      if (!key || seen.has(key) || !isCleanSingleTrack(track)) continue;
      seen.add(key);
      list.push({ id: track.id, yt: track.youtube_id || undefined });
    }
  }
  return list;
})();

function getCuratedCandidatesForShelf(shelfId: string): Track[] {
  const shelf = ALL_CURATED_SHELVES.find((s) => s.id === shelfId);
  const artistMatchers = ARTIST_SHELF_MATCHERS[shelfId];

  let allCandidates: Track[];
  if (artistMatchers) {
    const allAlbumTracks = CURATED_ALBUMS.flatMap((a) => albumTracksToAllPlayable(a.tracks ?? [], a.cover_url));
    const allShelfTracks = ALL_CURATED_SHELVES.flatMap((s) => s.tracks);
    allCandidates = [...(shelf?.tracks ?? []), ...allAlbumTracks, ...allShelfTracks].filter((t) =>
      trackMatchesArtistShelf(t, artistMatchers)
    );
  } else {
    const keywords = SHELF_CATEGORY_KEYWORDS[shelfId] || ['vpop'];
    const albumTracks = CURATED_ALBUMS
      .filter((a) => keywords.some((k) => (a.category?.toLowerCase() || '').includes(k)))
      .flatMap((a) => albumTracksToAllPlayable(a.tracks ?? [], a.cover_url));
    const otherShelfTracks = ALL_CURATED_SHELVES
      .filter((s) => s.id !== shelfId && keywords.some((k) => s.id.includes(k) || (s.category && (s.category as string).includes(k))))
      .flatMap((s) => s.tracks);
    allCandidates = [...(shelf?.tracks ?? []), ...albumTracks, ...otherShelfTracks];
  }

  const unique = new Map<string, Track>();
  for (const t of allCandidates) {
    const key = t.youtube_id || t.id;
    if (key && !unique.has(key) && isCleanSingleTrack(t)) {
      unique.set(key, t);
    }
  }
  return [...unique.values()];
}

type QuickResumeItem = {
  id: string;
  title: string;
  subtitle?: string;
  artworkUrl?: string | null;
  isFavorites?: boolean;
  presetRgb?: string;
  to?: string;
  queueName?: string;
  onPlay: () => void;
};

function ShelfCarousel({
  shelfId,
  shelfTitle,
  expanded,
  children,
}: {
  shelfId: string;
  shelfTitle: string;
  expanded: boolean;
  children: ReactNode;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const [navState, setNavState] = useState({ left: false, right: false });
  const prevNavRef = useRef(navState);

  const syncScrollState = useCallback(() => {
    const el = listRef.current;
    if (!el || expanded) {
      setNavState((prev) => (prev.left || prev.right ? { left: false, right: false } : prev));
      return;
    }
    const hasOverflow = el.scrollWidth > el.clientWidth + 2;
    const left = hasOverflow && el.scrollLeft > 4;
    const right = hasOverflow && el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setNavState((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, [expanded]);

  useEffect(() => {
    const prev = prevNavRef.current;
    prevNavRef.current = navState;
    const wrap = wrapRef.current;
    if (!wrap) return;
    if (prev.left && !navState.left && navState.right && document.activeElement === document.body) {
      wrap.querySelector<HTMLButtonElement>('.shelf-edge-nav.is-right')?.focus({ preventScroll: true });
    } else if (prev.right && !navState.right && navState.left && document.activeElement === document.body) {
      wrap.querySelector<HTMLButtonElement>('.shelf-edge-nav.is-left')?.focus({ preventScroll: true });
    }
  }, [navState]);

  useEffect(() => {
    syncScrollState();
    const el = listRef.current;
    if (!el || expanded) return undefined;
    const onScroll = () => syncScrollState();
    el.addEventListener('scroll', onScroll, { passive: true });
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(syncScrollState);
      observer.observe(el);
    }
    return () => {
      el.removeEventListener('scroll', onScroll);
      observer?.disconnect();
    };
  }, [expanded, syncScrollState]);

  const scrollByDirection = (dir: -1 | 1) => {
    const el = listRef.current;
    if (!el) return;
    const distance = Math.max(280, Math.round(el.clientWidth * 0.78));
    const reduced = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollBy({ left: dir * distance, behavior: reduced ? 'auto' : 'smooth' });
  };

  if (expanded) {
    return (
      <ul id={`carousel-${shelfId}`} ref={listRef} className="discovery-shelf-grid">
        {children}
      </ul>
    );
  }

  return (
    <div
      ref={wrapRef}
      className="discovery-carousel-wrap"
      data-can-left={navState.left ? 'true' : undefined}
      data-can-right={navState.right ? 'true' : undefined}
    >
      {navState.left && (
        <button
          type="button"
          className="shelf-edge-nav is-left"
          aria-label={`Cuộn sang trái ${shelfTitle}`}
          onClick={() => scrollByDirection(-1)}
        >
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
      )}
      <ul id={`carousel-${shelfId}`} ref={listRef} className="discovery-shelf-carousel">
        {children}
      </ul>
      {navState.right && (
        <button
          type="button"
          className="shelf-edge-nav is-right"
          aria-label={`Cuộn sang phải ${shelfTitle}`}
          onClick={() => scrollByDirection(1)}
        >
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export const DiscoveryView = memo(function DiscoveryView({
  tracks = [],
  user = null,
  favorites = [],
  recentPlayed = [],
  onPlayAudio,
  onPlayRadio,
  onPlayYouTube,
  onPlayAlbum,
  activeQueueName,
  activeTrackId,
  activeArtworkUrl,
  activePlaying = false,
  onTogglePlayback,
}: DiscoveryViewProps) {
  const { pathname, search } = useLocation();
  const [filter, setFilter] = useState<DiscoveryFilter>('all');
  const [shelfSeeds, setShelfSeeds] = useState<Record<string, number>>({});
  const [expandedShelves, setExpandedShelves] = useState<Record<string, boolean>>({});
  const [shelfFreshTracks, setShelfFreshTracks] = useState<Record<string, Track[]>>({});

  const visitSeed = useMemo(() => getHomeVisitSeed(), []);
  const timeRule = useMemo(() => getTimeOfDayRule(), []);
  const recentTrackIds = useMemo(() => {
    const set = new Set<string>();
    for (const t of recentPlayed) {
      for (const k of normalizeMixTrackKeys(t.id, t.youtube_id)) {
        set.add(k);
      }
    }
    return [...set];
  }, [recentPlayed]);

  const currentAccountId = user?.id ?? null;
  const favoritesKey = useMemo(() => favorites.map((t) => t.id).join(','), [favorites]);
  const recentSignature = recentTrackIds.join(',');
  const prevAccountIdRef = useRef<string | null>(currentAccountId);
  const prevFavoritesKeyRef = useRef<string>(favoritesKey);
  const prevRecentSigRef = useRef<string>(recentSignature);
  const awaitingAccountRecentRef = useRef(false);

  const [profileSnapshot, setProfileSnapshot] = useState(() => ({
    recentPlayed,
    signals: loadInteractionSignals(currentAccountId ?? 'guest'),
  }));
  const [liveProfileSnapshot, setLiveProfileSnapshot] = useState(() => profileSnapshot);

  const [personalizedExcludedIds, setPersonalizedExcludedIds] = useState<string[]>([]);
  const [radarExcludedIds, setRadarExcludedIds] = useState<string[]>([]);
  const [radarOnlineTracks, setRadarOnlineTracks] = useState<Track[]>([]);

  useEffect(() => {
    const accountChanged = prevAccountIdRef.current !== currentAccountId;
    const favoritesChanged = prevFavoritesKeyRef.current !== favoritesKey;
    const recentChanged = prevRecentSigRef.current !== recentSignature;

    if (accountChanged) {
      prevAccountIdRef.current = currentAccountId;
      prevFavoritesKeyRef.current = favoritesKey;
      prevRecentSigRef.current = recentSignature;
      awaitingAccountRecentRef.current = !recentChanged;
      setPersonalizedExcludedIds([]);
      setRadarExcludedIds([]);
      setRadarOnlineTracks([]);
      setShelfSeeds({});
      setShelfFreshTracks({});
      const nextSnap = {
        recentPlayed,
        signals: loadInteractionSignals(currentAccountId ?? 'guest'),
      };
      setProfileSnapshot(nextSnap);
      setLiveProfileSnapshot(nextSnap);
      return;
    }

    if (awaitingAccountRecentRef.current && recentChanged) {
      awaitingAccountRecentRef.current = false;
      prevRecentSigRef.current = recentSignature;
      prevFavoritesKeyRef.current = favoritesKey;
      const nextSnap = {
        recentPlayed,
        signals: loadInteractionSignals(currentAccountId ?? 'guest'),
      };
      setProfileSnapshot(nextSnap);
      setLiveProfileSnapshot(nextSnap);
      return;
    }

    if (favoritesChanged) {
      prevFavoritesKeyRef.current = favoritesKey;
      prevRecentSigRef.current = recentSignature;
      const nextSnap = {
        recentPlayed,
        signals: loadInteractionSignals(currentAccountId ?? 'guest'),
      };
      setProfileSnapshot(nextSnap);
      setLiveProfileSnapshot(nextSnap);
      return;
    }

    if (recentChanged) {
      prevRecentSigRef.current = recentSignature;
      const nextSnap = {
        recentPlayed,
        signals: loadInteractionSignals(currentAccountId ?? 'guest'),
      };
      setLiveProfileSnapshot(nextSnap);
      setProfileSnapshot((prev) => (prev.recentPlayed.length === 0 ? nextSnap : prev));
      return;
    }

    prevRecentSigRef.current = recentSignature;
  }, [currentAccountId, favoritesKey, recentSignature, recentPlayed]);

  const personalized = useMemo(() => {
    return computePersonalizedRecommendations({
      user,
      favorites,
      recentPlayed: profileSnapshot.recentPlayed,
      catalog: ALL_CURATED_SHELVES,
      seed: (shelfSeeds['user_personalized_mix'] ?? 0) + visitSeed,
      excludeTrackIds: personalizedExcludedIds,
      interactionSignals: profileSnapshot.signals,
    });
  }, [user, favorites, profileSnapshot, shelfSeeds, visitSeed, personalizedExcludedIds]);

  const livePersonalized = useMemo(() => {
    if (liveProfileSnapshot === profileSnapshot) return personalized;
    return computePersonalizedRecommendations({
      user,
      favorites,
      recentPlayed: liveProfileSnapshot.recentPlayed,
      catalog: ALL_CURATED_SHELVES,
      seed: (shelfSeeds['user_personalized_mix'] ?? 0) + visitSeed,
      excludeTrackIds: personalizedExcludedIds,
      interactionSignals: liveProfileSnapshot.signals,
    });
  }, [
    liveProfileSnapshot,
    profileSnapshot,
    personalized,
    user,
    favorites,
    shelfSeeds,
    visitSeed,
    personalizedExcludedIds,
  ]);

  const playbackProfile = usePlaybackProfile();
  const radarArtists = useMemo(() => livePersonalized.topArtists.slice(0, 4), [livePersonalized.topArtists]);
  const radarArtistsKey = radarArtists.join(',');
  const radarVariant = ((shelfSeeds['artist_release_radar'] ?? 0) + visitSeed) % 10;

  useEffect(() => {
    if (!radarArtistsKey || (playbackProfile.requireAuthForPlayback && !user)) {
      setRadarOnlineTracks([]);
      return;
    }
    if (typeof fetch !== 'function') return;

    const controller = new AbortController();
    void (async () => {
      try {
        const res = await fetch(
          `/api/recommendations/artist-radar?artists=${encodeURIComponent(radarArtistsKey)}&variant=${radarVariant}`,
          { signal: controller.signal }
        );
        if (controller.signal.aborted || !res.ok) return;
        const data = (await res.json()) as { ok?: boolean; items?: Track[] } | null;
        if (controller.signal.aborted || !data?.ok || !Array.isArray(data.items)) return;
        const cleanOnline = data.items
          .filter((item): item is Track => Boolean(item && item.id && isCleanSingleTrack(item)))
          .map((item) => ({ ...item, analytics_allowed: false as const }));
        setRadarOnlineTracks(cleanOnline);
      } catch {
        // Fail silently when offline, aborted, or endpoint unavailable
      }
    })();

    return () => {
      controller.abort();
    };
  }, [playbackProfile.requireAuthForPlayback, radarArtistsKey, radarVariant, user]);

  const artistReleaseRadarShelf = useMemo<CuratedShelfData | null>(() => {
    if (radarArtists.length === 0) return null;

    const localTracks = getArtistReleaseRadarLocalTracks({
      topArtists: radarArtists,
      recentTrackIds,
      excludeTrackIds: radarExcludedIds,
      variant: radarVariant,
      limit: 12,
    });

    const excludedSet = new Set(radarExcludedIds);
    const recentSet = new Set(recentTrackIds);
    const matchesAnyKey = (track: Track, set: ReadonlySet<string>) =>
      normalizeMixTrackKeys(track.id, track.youtube_id).some((k) => set.has(k));

    const freshOnline = radarOnlineTracks.filter(
      (t) => !matchesAnyKey(t, excludedSet) && !matchesAnyKey(t, recentSet)
    );
    const fallbackOnline = radarOnlineTracks.filter(
      (t) => matchesAnyKey(t, excludedSet) || matchesAnyKey(t, recentSet)
    );

    const merged: Track[] = [];
    const seenIds = new Set<string>();
    const seenTitles = new Set<string>();
    const pushUnique = (list: readonly Track[]) => {
      for (const track of list) {
        if (merged.length >= 12) break;
        const keys = normalizeMixTrackKeys(track.id, track.youtube_id);
        if (keys.some((k) => seenIds.has(k))) continue;
        const normTitle = normalizeArtistText(track.title);
        if (normTitle && seenTitles.has(normTitle)) continue;
        for (const k of keys) seenIds.add(k);
        if (normTitle) seenTitles.add(normTitle);
        merged.push(track);
      }
    };

    pushUnique(freshOnline);
    pushUnique(localTracks);
    pushUnique(fallbackOnline);

    if (merged.length === 0) return null;

    return {
      id: 'artist_release_radar',
      title: 'Mới phát hành từ nghệ sĩ bạn nghe',
      subtitle: `Khám phá từ ${radarArtists.slice(0, 3).join(', ')} và các nghệ sĩ cùng gu`,
      tracks: merged,
    };
  }, [radarArtists, radarOnlineTracks, recentTrackIds, radarExcludedIds, radarVariant]);

  const effectiveShelfSeeds = useMemo(() => {
    if (visitSeed <= 0) return shelfSeeds;
    const next: Record<string, number> = { ...shelfSeeds };
    for (const shelf of ALL_CURATED_SHELVES) {
      if (next[shelf.id] === undefined) {
        next[shelf.id] = visitSeed;
      }
    }
    return next;
  }, [shelfSeeds, visitSeed]);

  const curatedShelves = useMemo(() => {
    return filterAndOrderShelves({
      shelves: ALL_CURATED_SHELVES,
      filter,
      timeRule,
      shelfSeeds: effectiveShelfSeeds,
    });
  }, [filter, timeRule, effectiveShelfSeeds]);

  const displayShelves = useMemo(() => {
    const list: CuratedShelfData[] = [];
    const hasLiveProfile = personalized.hasProfile || livePersonalized.hasProfile;
    if (hasLiveProfile) {
      if (filter === 'all') {
        if (personalized.madeForYouShelf && personalized.madeForYouShelf.tracks.length > 0) {
          list.push(personalized.madeForYouShelf);
        }
        if (artistReleaseRadarShelf && artistReleaseRadarShelf.tracks.length > 0) {
          list.push(artistReleaseRadarShelf);
        }
        if (livePersonalized.artistSpotlightShelf && livePersonalized.artistSpotlightShelf.tracks.length > 0) {
          list.push(livePersonalized.artistSpotlightShelf);
        }
      } else if (filter === 'for_you') {
        if (personalized.madeForYouShelf && personalized.madeForYouShelf.tracks.length > 0) {
          list.push(personalized.madeForYouShelf);
        }
        if (artistReleaseRadarShelf && artistReleaseRadarShelf.tracks.length > 0) {
          list.push(artistReleaseRadarShelf);
        }
        if (livePersonalized.artistSpotlightShelf && livePersonalized.artistSpotlightShelf.tracks.length > 0) {
          list.push(livePersonalized.artistSpotlightShelf);
        }
        if (livePersonalized.recentShelf && livePersonalized.recentShelf.tracks.length > 0) {
          list.push(livePersonalized.recentShelf);
        }
      }
    }

    if (filter !== 'for_you') {
      list.push(...curatedShelves);
    }

    const recentSet = visitSeed > 0 ? new Set(recentTrackIds) : null;
    return list.map((shelf) => {
      const fresh = shelfFreshTracks[shelf.id];
      if (fresh && fresh.length > 0) {
        return { ...shelf, tracks: fresh };
      }
      if (visitSeed > 0 && ROLLING_THEMATIC_SHELVES.has(shelf.id)) {
        const candidates = getCuratedCandidatesForShelf(shelf.id);
        if (candidates.length > 0) {
          const unplayed = recentSet
            ? candidates.filter((t) => !normalizeMixTrackKeys(t.id, t.youtube_id).some((k) => recentSet.has(k)))
            : candidates;
          const pool = unplayed.length >= 10 ? unplayed : candidates;
          const offset = (visitSeed * 4) % pool.length;
          const rotated = offset > 0 ? [...pool.slice(offset), ...pool.slice(0, offset)] : pool;
          return { ...shelf, tracks: rotated.slice(0, 10) };
        }
      }
      return shelf;
    });
  }, [
    personalized,
    livePersonalized,
    artistReleaseRadarShelf,
    filter,
    curatedShelves,
    shelfFreshTracks,
    visitSeed,
    recentTrackIds,
  ]);

  const buildEditorialCandidatePool = useCallback(() => {
    const pools = (curatedShelves.length > 0 ? curatedShelves : ALL_CURATED_SHELVES)
      .slice(0, 4)
      .map((s) => getCuratedCandidatesForShelf(s.id));
    const maxLen = Math.max(0, ...pools.map((p) => p.length));
    const interleaved: Track[] = [];
    const seen = new Set<string>();
    for (let i = 0; i < maxLen; i++) {
      for (const pool of pools) {
        const track = pool[i];
        if (!track || seen.has(track.id)) continue;
        seen.add(track.id);
        interleaved.push(track);
      }
    }
    return interleaved;
  }, [curatedShelves]);

  const editorialTableTracks = useMemo<Track[]>(() => {
    const fresh = shelfFreshTracks[EDITORIAL_TABLE_ID];
    if (fresh && fresh.length > 0) return fresh.slice(0, 8);
    const basePool = buildEditorialCandidatePool();
    const offset = visitSeed > 0 && basePool.length > 0 ? (visitSeed * 3) % basePool.length : 0;
    const rotated = offset > 0 ? [...basePool.slice(offset), ...basePool.slice(0, offset)] : basePool;
    return pickDiverseEditorialTracks(rotated, 8);
  }, [buildEditorialCandidatePool, shelfFreshTracks, visitSeed]);

  const playCuratedAlbum = useCallback(
    (album: AlbumDetailData) => {
      const playable = albumTracksToAllPlayable(album.tracks, album.cover_url);
      if (onPlayAlbum && playable.length > 0) {
        onPlayAlbum(album, playable);
        return;
      }
      const ytQueue = playable.map(youtubeTrackSelection).filter((v): v is YouTubeVideo => v !== null);
      if (ytQueue.length > 0 && onPlayYouTube) {
        onPlayYouTube({ ...ytQueue[0], queue: ytQueue, queueName: album.release_title, replaceQueue: true });
      } else if (playable[0] && onPlayAudio) {
        onPlayAudio(playable[0]);
      }
    },
    [onPlayAlbum, onPlayAudio, onPlayYouTube],
  );

  const { orderedAlbums, recentAlbumSet } = useMemo(() => {
    const recentAlbumIds: string[] = [];
    for (const recent of recentPlayed) {
      const matched = CURATED_ALBUMS.find((album) =>
        album.tracks.some((t) => t.provider_track_id && (t.provider_track_id === recent.youtube_id || `yt-${t.provider_track_id}` === recent.id))
      );
      if (matched && !recentAlbumIds.includes(matched.release_id)) {
        recentAlbumIds.push(matched.release_id);
      }
      if (recentAlbumIds.length >= 3) break;
    }

    const defaultFeaturedIds = [
      'album_giua_mot_van_nguoi',
      'album_loichoi',
      'album_citopia',
      'album_after_hours',
      'album_rosie',
      'album_starboy',
    ];
    const recentAlbums: AlbumDetailData[] = [];
    for (const id of recentAlbumIds) {
      const found = CURATED_ALBUMS.find((a) => a.release_id === id);
      if (found && !recentAlbums.includes(found)) recentAlbums.push(found);
    }

    const fallbackPool: AlbumDetailData[] = [];
    for (const id of defaultFeaturedIds) {
      const found = CURATED_ALBUMS.find((a) => a.release_id === id);
      if (found && !recentAlbums.includes(found) && !fallbackPool.includes(found)) {
        fallbackPool.push(found);
      }
    }
    for (const album of CURATED_ALBUMS) {
      if (!recentAlbums.includes(album) && !fallbackPool.includes(album)) {
        fallbackPool.push(album);
      }
    }

    const rotatedFallback =
      visitSeed > 0 && fallbackPool.length > 1
        ? (() => {
            const offset = visitSeed % fallbackPool.length;
            return [...fallbackPool.slice(offset), ...fallbackPool.slice(0, offset)];
          })()
        : fallbackPool;

    const filterKeywords = FILTER_ALBUM_KEYWORDS[filter];
    const combined = [...recentAlbums, ...rotatedFallback];
    const prioritized = filterKeywords
      ? [
          ...combined.filter((a) => filterKeywords.some((k) => (a.category ?? '').toLowerCase().includes(k))),
          ...combined.filter((a) => !filterKeywords.some((k) => (a.category ?? '').toLowerCase().includes(k))),
        ]
      : combined;

    return {
      orderedAlbums: prioritized,
      recentAlbumSet: new Set(recentAlbumIds),
    };
  }, [filter, recentPlayed, visitSeed]);

  const spotlightAlbum = useMemo<AlbumDetailData | null>(() => {
    if (activeQueueName) {
      const playingAlbum = CURATED_ALBUMS.find((a) => a.release_title === activeQueueName);
      if (playingAlbum) return playingAlbum;
    }
    return orderedAlbums[0] ?? null;
  }, [activeQueueName, orderedAlbums]);

  const editorialFeatureAlbums = useMemo<AlbumDetailData[]>(() => {
    return orderedAlbums
      .filter((album) => album.release_id !== spotlightAlbum?.release_id)
      .slice(0, 3);
  }, [orderedAlbums, spotlightAlbum]);

  const quickResumeItems = useMemo<QuickResumeItem[]>(() => {
    const items: QuickResumeItem[] = [];
    const seenIds = new Set<string>();

    if (user) {
      seenIds.add('qr-favorites');
      items.push({
        id: 'qr-favorites',
        title: 'Bài hát yêu thích',
        subtitle: `${favorites.length} bài`,
        isFavorites: true,
        presetRgb: FAVORITES_RGB,
        to: '/favorites',
        queueName: 'Bài hát yêu thích',
        onPlay: () => {
          const ytFavs = favorites.map(youtubeTrackSelection).filter((v): v is YouTubeVideo => v !== null);
          if (ytFavs.length > 0 && onPlayYouTube) {
            onPlayYouTube({ ...ytFavs[0], queue: ytFavs, queueName: 'Bài hát yêu thích', replaceQueue: true });
          } else if (favorites[0] && onPlayAudio) {
            onPlayAudio(favorites[0]);
          } else {
            onPlayRadio?.();
          }
        },
      });
    }

    const today = getTodayDateString();
    const dailyMixes = generateDailyMixes(today, readTodayMixVariant(today), { excludeTrackIds: recentTrackIds });
    for (const mix of dailyMixes.slice(0, 2)) {
      if (items.length >= 4) break;
      const mixQueue = mix.tracks.map(youtubeTrackSelection).filter((v): v is YouTubeVideo => v !== null);
      if (mixQueue.length === 0) continue;
      const key = `qr-${mix.id}`;
      if (seenIds.has(key)) continue;
      seenIds.add(key);
      items.push({
        id: key,
        title: mix.title,
        subtitle: `${mixQueue.length} bài`,
        artworkUrl: mix.coverImage ?? mixQueue[0].artwork_url,
        queueName: mix.title,
        onPlay: () => {
          if (onPlayYouTube) {
            onPlayYouTube({ ...mixQueue[0], queue: mixQueue, queueName: mix.title, replaceQueue: true });
          } else {
            onPlayRadio?.();
          }
        },
      });
    }

    for (const album of orderedAlbums) {
      if (items.length >= 4) break;
      if (album.release_id === spotlightAlbum?.release_id) continue;
      const key = `qr-album-${album.release_id}`;
      if (seenIds.has(key)) continue;
      seenIds.add(key);
      items.push({
        id: key,
        title: album.release_title,
        subtitle: album.artist_name,
        artworkUrl: album.cover_url,
        to: `/album/${album.release_id}`,
        queueName: album.release_title,
        onPlay: () => playCuratedAlbum(album),
      });
    }

    return items.slice(0, 4);
  }, [
    favorites,
    onPlayAudio,
    onPlayRadio,
    onPlayYouTube,
    orderedAlbums,
    playCuratedAlbum,
    recentTrackIds,
    spotlightAlbum,
    user,
  ]);

  const baseWashUrl = activeArtworkUrl || spotlightAlbum?.cover_url || quickResumeItems[0]?.artworkUrl || undefined;
  const baseWashSeed = activeTrackId || spotlightAlbum?.release_id || quickResumeItems[0]?.id || 'discovery-home';
  const baseWashRgb = useAdaptiveArtworkRgb(baseWashUrl, baseWashSeed);

  const [hoveredWashRgb, setHoveredWashRgb] = useState<string | null>(null);
  const hoverRequestSeqRef = useRef(0);
  const targetWashRgb = hoveredWashRgb ?? baseWashRgb;

  const [washLayers, setWashLayers] = useState<{ slot: 0 | 1; rgb0: string; rgb1: string }>(() => ({
    slot: 0,
    rgb0: targetWashRgb,
    rgb1: targetWashRgb,
  }));

  useEffect(() => {
    setWashLayers((prev) => {
      const activeRgb = prev.slot === 0 ? prev.rgb0 : prev.rgb1;
      if (activeRgb === targetWashRgb) return prev;
      return prev.slot === 0
        ? { slot: 1, rgb0: prev.rgb0, rgb1: targetWashRgb }
        : { slot: 0, rgb0: targetWashRgb, rgb1: prev.rgb1 };
    });
  }, [targetWashRgb]);

  const handleWashHover = useCallback((id: string, artworkUrl?: string | null, presetRgb?: string) => {
    const seq = ++hoverRequestSeqRef.current;
    if (presetRgb) {
      setHoveredWashRgb(presetRgb);
      return;
    }
    const immediate = getDeterministicArtworkRgb(id);
    setHoveredWashRgb(immediate);
    if (artworkUrl) {
      void extractArtworkRgb(artworkUrl, id).then((resolved) => {
        if (hoverRequestSeqRef.current === seq) setHoveredWashRgb(resolved);
      });
    }
  }, []);

  const handleWashLeave = useCallback(() => {
    hoverRequestSeqRef.current += 1;
    setHoveredWashRgb(null);
  }, []);

  function rerollShelf(shelfId: string) {
    const nextSeed = (shelfSeeds[shelfId] ?? 0) + 1;
    setShelfSeeds((prev) => ({ ...prev, [shelfId]: nextSeed }));

    if (shelfId === 'user_personalized_mix') {
      const currentShelf = displayShelves.find((s) => s.id === shelfId);
      const currentKeys = (currentShelf?.tracks ?? []).flatMap((t) =>
        normalizeMixTrackKeys(t.id, t.youtube_id)
      );
      setPersonalizedExcludedIds((prev) => {
        const merged = Array.from(new Set([...prev, ...currentKeys, ...recentTrackIds]));
        const excludedSet = new Set(merged);
        const remainingCount = PERSONALIZED_CANDIDATE_KEYS.filter(
          (item) => !excludedSet.has(item.id) && (!item.yt || !excludedSet.has(item.yt))
        ).length;
        return remainingCount >= 10 ? merged : currentKeys;
      });
      const nextSnap = {
        recentPlayed,
        signals: loadInteractionSignals(currentAccountId ?? 'guest'),
      };
      setProfileSnapshot(nextSnap);
      setLiveProfileSnapshot(nextSnap);
      setShelfFreshTracks((prev) => {
        const next = { ...prev };
        delete next[shelfId];
        return next;
      });
      return;
    }

    if (shelfId === 'artist_release_radar') {
      const currentShelf = displayShelves.find((s) => s.id === shelfId);
      const currentKeys = (currentShelf?.tracks ?? []).flatMap((t) =>
        normalizeMixTrackKeys(t.id, t.youtube_id)
      );
      setRadarExcludedIds((prev) => {
        const merged = Array.from(new Set([...prev, ...currentKeys, ...recentTrackIds]));
        return merged.length > 60 ? currentKeys : merged;
      });
      setShelfFreshTracks((prev) => {
        const next = { ...prev };
        delete next[shelfId];
        return next;
      });
      return;
    }

    if (shelfId.startsWith('spotlight_') || shelfId === 'recently_played_shelf') {
      setShelfFreshTracks((prev) => {
        const next = { ...prev };
        delete next[shelfId];
        return next;
      });
      return;
    }

    const sourceTracks =
      shelfId === EDITORIAL_TABLE_ID
        ? editorialTableTracks
        : (displayShelves.find((s) => s.id === shelfId)?.tracks ?? []);
    const currentKeys = new Set<string>();
    for (const track of sourceTracks) {
      for (const k of normalizeMixTrackKeys(track.id, track.youtube_id)) {
        currentKeys.add(k);
      }
    }
    const recentSet = new Set(recentTrackIds);
    const hasMatchInSet = (t: Track, set: ReadonlySet<string>) =>
      normalizeMixTrackKeys(t.id, t.youtube_id).some((k) => set.has(k));

    const candidates =
      shelfId === EDITORIAL_TABLE_ID ? buildEditorialCandidatePool() : getCuratedCandidatesForShelf(shelfId);
    const notShown = candidates.filter((t) => !hasMatchInSet(t, currentKeys));
    const basePool = notShown.length >= 6 ? notShown : candidates;
    const unplayed = basePool.filter((t) => !hasMatchInSet(t, recentSet));
    const played = basePool.filter((t) => hasMatchInSet(t, recentSet));
    const pool = unplayed.length >= 10 ? unplayed : [...unplayed, ...played];

    const count = shelfId === EDITORIAL_TABLE_ID ? 8 : 10;
    const offset = (nextSeed * 6) % Math.max(1, pool.length);
    const rotated = [...pool.slice(offset), ...pool.slice(0, offset)];
    const selected =
      shelfId === EDITORIAL_TABLE_ID ? pickDiverseEditorialTracks(rotated, count) : rotated.slice(0, count);

    setShelfFreshTracks((prev) => ({ ...prev, [shelfId]: selected }));
  }

  function toggleExpand(shelfId: string) {
    setExpandedShelves((prev) => ({ ...prev, [shelfId]: !prev[shelfId] }));
  }

  const greetingHeading = personalized.hasProfile
    ? `${timeRule.greeting.replace(/[^\p{L}\p{N}\s]/gu, '').trim()}, ${personalized.userGreetingName}!`
    : timeRule.greeting;

  const isSpotlightActive = Boolean(spotlightAlbum && activeQueueName === spotlightAlbum.release_title);
  const isSpotlightPlaying = isSpotlightActive && activePlaying;
  const spotlightEyebrow = isSpotlightActive
    ? 'ĐANG NGHE'
    : spotlightAlbum && recentAlbumSet.has(spotlightAlbum.release_id)
      ? 'NGHE TIẾP GẦN ĐÂY'
      : 'TIÊU ĐIỂM HÔM NAY';

  const editorialTableQueue = useMemo(
    () => editorialTableTracks.map(youtubeTrackSelection).filter((v): v is YouTubeVideo => v !== null),
    [editorialTableTracks],
  );

  return (
    <div className="discover audio-discovery">
      <div
        className="discovery-top-wash"
        aria-hidden="true"
        style={{ '--home-wash-rgb': targetWashRgb } as CSSProperties}
      >
        <span
          className="discovery-wash-layer"
          data-active={washLayers.slot === 0 ? 'true' : 'false'}
          style={{ '--adaptive-rgb': washLayers.rgb0 } as CSSProperties}
        />
        <span
          className="discovery-wash-layer"
          data-active={washLayers.slot === 1 ? 'true' : 'false'}
          style={{ '--adaptive-rgb': washLayers.rgb1 } as CSSProperties}
        />
      </div>

      <header className="discovery-header discovery-top-bar">
        <div className="discovery-top-row">
          <nav className="discovery-filter-bar" aria-label="Bộ lọc thể loại và tâm trạng">
            {DISCOVERY_FILTERS.map((f) => {
              const isActive = filter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  className={`discovery-filter-pill ${isActive ? 'active' : ''}`}
                  aria-pressed={isActive}
                  onClick={() => setFilter(f.id)}
                >
                  {f.label}
                </button>
              );
            })}
          </nav>

          <div className="discovery-radio-actions">
            <Link to="/library" className="discovery-radio-library">
              <Library size={14} aria-hidden="true" /> Nhập tệp nhạc
            </Link>
            <button type="button" className="discovery-radio-play" onClick={onPlayRadio} disabled={!onPlayRadio}>
              <Play size={14} fill="currentColor" aria-hidden="true" /> Bắt đầu phát
            </button>
          </div>
        </div>

        <h1 className="discovery-compact-greeting">{greetingHeading}</h1>
        <span className="discovery-greeting-subtitle visually-hidden">Tuyển chọn theo nhịp nghe hôm nay</span>
      </header>

      {/* Tier 1: Editorial Spotlight Hero + Slim Quick-Resume Strip */}
      {spotlightAlbum && (
        <section className="editorial-hero" aria-label="Tiêu điểm biên tập hôm nay">
          <div className="editorial-hero-main">
            <CrossfadeArtwork
              src={spotlightAlbum.cover_url}
              alt=""
              isYouTube={Boolean(spotlightAlbum.cover_url?.includes('i.ytimg.com'))}
              className="editorial-hero-art"
              imgClassName="editorial-hero-img"
              fallbackIconSize={38}
            />

            <div className="editorial-hero-body">
              <div className="editorial-hero-eyebrow-row">
                <span className="editorial-hero-eyebrow">{spotlightEyebrow}</span>
                {isSpotlightActive && <EqualizerBars playing={activePlaying} className="editorial-hero-eq" />}
              </div>

              <h2 className="editorial-hero-title">{spotlightAlbum.release_title}</h2>

              <p className="editorial-hero-meta">
                <span>{spotlightAlbum.artist_name}</span>
                <span aria-hidden="true">·</span>
                <span>{spotlightAlbum.release_date?.slice(0, 4) || 'Ấn bản chọn lọc'}</span>
                <span aria-hidden="true">·</span>
                <span>{spotlightAlbum.tracks.length} bài hát</span>
              </p>

              <div className="editorial-hero-actions">
                <button
                  type="button"
                  className="btn-hero-play editorial-hero-play"
                  aria-label={
                    isSpotlightPlaying
                      ? `Tạm dừng ${spotlightAlbum.release_title}`
                      : `Nghe ngay ${spotlightAlbum.release_title}`
                  }
                  onClick={() => {
                    if (isSpotlightActive && onTogglePlayback) {
                      onTogglePlayback();
                    } else {
                      playCuratedAlbum(spotlightAlbum);
                    }
                  }}
                >
                  {isSpotlightPlaying ? (
                    <Pause size={16} fill="currentColor" aria-hidden="true" />
                  ) : (
                    <Play size={16} fill="currentColor" className="sw-play-optical" aria-hidden="true" />
                  )}
                  <span>{isSpotlightPlaying ? 'Tạm dừng' : 'Nghe ngay'}</span>
                </button>

                <Link to={`/album/${spotlightAlbum.release_id}`} className="editorial-hero-secondary">
                  Xem album
                </Link>
              </div>
            </div>
          </div>

          {quickResumeItems.length > 0 && (
            <div className="editorial-quick-strip" aria-label="Nghe tiếp nhanh" onMouseLeave={handleWashLeave}>
              {quickResumeItems.map((item) => {
                const isItemActive = Boolean(item.queueName && activeQueueName === item.queueName);
                const isItemPlaying = isItemActive && activePlaying;
                const isYtArt = Boolean(item.artworkUrl?.includes('i.ytimg.com'));
                const handleItemPlay = () => {
                  if (isItemActive && onTogglePlayback) {
                    onTogglePlayback();
                  } else {
                    item.onPlay();
                  }
                };

                const thumbNode = (
                  <span className={`editorial-quick-thumb${item.isFavorites ? ' is-favorites' : ''}`} aria-hidden="true">
                    {item.isFavorites ? (
                      <Heart size={16} fill="#ffffff" color="#ffffff" />
                    ) : (
                      <>
                        {item.artworkUrl ? (
                          <img
                            src={item.artworkUrl}
                            alt=""
                            loading="lazy"
                            className={isYtArt ? 'is-yt-crop' : undefined}
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                          />
                        ) : null}
                        <Disc3 size={16} className="discovery-track-fallback-icon" />
                      </>
                    )}
                  </span>
                );

                return (
                  <div
                    key={item.id}
                    className={`editorial-quick-chip${isItemActive ? ' is-active' : ''}${isItemPlaying ? ' is-playing' : ''}`}
                    data-active={isItemActive ? 'true' : undefined}
                    onMouseEnter={() => handleWashHover(item.id, item.artworkUrl, item.presetRgb)}
                    onFocus={() => handleWashHover(item.id, item.artworkUrl, item.presetRgb)}
                  >
                    {item.to ? (
                      <Link to={item.to} className="editorial-quick-link">
                        {thumbNode}
                        <span className="editorial-quick-text">
                          <strong>{item.title}</strong>
                          {item.subtitle && <small>{item.subtitle}</small>}
                        </span>
                      </Link>
                    ) : (
                      <button type="button" className="editorial-quick-link" onClick={handleItemPlay}>
                        {thumbNode}
                        <span className="editorial-quick-text">
                          <strong>{item.title}</strong>
                          {item.subtitle && <small>{item.subtitle}</small>}
                        </span>
                      </button>
                    )}

                    {isItemActive ? <EqualizerBars playing={activePlaying} className="editorial-quick-eq" /> : null}

                    <button
                      type="button"
                      className="editorial-quick-play"
                      aria-label={isItemPlaying ? `Tạm dừng ${item.title}` : `Phát ${item.title}`}
                      onClick={(event) => {
                        event.stopPropagation();
                        handleItemPlay();
                      }}
                    >
                      {isItemPlaying ? (
                        <Pause size={13} fill="currentColor" aria-hidden="true" />
                      ) : (
                        <Play size={13} fill="currentColor" className="sw-play-optical" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Tier 2: 16:10 Landscape Editorial Feature Collection Cards */}
      {editorialFeatureAlbums.length > 0 && (
        <section className="discovery-shelf editorial-feature-section" aria-labelledby="editorial-feature-heading">
          <div className="discovery-shelf-header discovery-shelf-header-row">
            <div>
              <h2 id="editorial-feature-heading">Bộ sưu tập tiêu điểm</h2>
              <p className="discovery-shelf-subtitle">Tuyển tập album nguyên bản được biên tập theo dòng chảy âm nhạc</p>
            </div>
            <div className="discovery-shelf-controls">
              <Link to="/albums" className="discovery-shelf-btn">
                Khám phá album
              </Link>
            </div>
          </div>

          <ul className="editorial-feature-grid" onMouseLeave={handleWashLeave}>
            {editorialFeatureAlbums.map((album) => {
              const isAlbumActive = activeQueueName === album.release_title;
              const isAlbumPlaying = isAlbumActive && activePlaying;
              const isYtCover = Boolean(album.cover_url?.includes('i.ytimg.com'));
              return (
                <li key={album.release_id}>
                  <article
                    className={`editorial-feature-card${isAlbumActive ? ' is-active' : ''}${isAlbumPlaying ? ' is-playing' : ''}`}
                    onMouseEnter={() => handleWashHover(album.release_id, album.cover_url)}
                    onFocus={() => handleWashHover(album.release_id, album.cover_url)}
                  >
                    <span className="editorial-feature-art" aria-hidden="true">
                      <Disc3 size={38} strokeWidth={1.2} className="discovery-track-fallback-icon" />
                      {album.cover_url ? (
                        <img
                          src={album.cover_url}
                          alt=""
                          loading="lazy"
                          className={isYtCover ? 'is-yt-crop' : undefined}
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                        />
                      ) : null}
                    </span>

                    <Link to={`/album/${album.release_id}`} className="editorial-feature-link">
                      <span className="editorial-feature-tag">
                        {formatEditorialCategoryLabel(album.category)}
                      </span>
                      <span className="editorial-feature-meta">
                        <strong className="editorial-feature-title">{album.release_title}</strong>
                        <small className="editorial-feature-sub">
                          {album.artist_name} · {album.tracks.length} bài
                        </small>
                      </span>
                    </Link>

                    <button
                      type="button"
                      className="editorial-feature-play"
                      aria-label={
                        isAlbumPlaying
                          ? `Tạm dừng album ${album.release_title}`
                          : `Phát album ${album.release_title}`
                      }
                      onClick={() => {
                        if (isAlbumActive && onTogglePlayback) {
                          onTogglePlayback();
                        } else {
                          playCuratedAlbum(album);
                        }
                      }}
                    >
                      {isAlbumPlaying ? (
                        <Pause size={18} fill="currentColor" aria-hidden="true" />
                      ) : (
                        <Play size={18} fill="currentColor" aria-hidden="true" />
                      )}
                    </button>
                  </article>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Daily Mixes */}
      {onPlayYouTube && (
        <DailyMixesSection
          onPlayYouTube={onPlayYouTube}
          recentTrackIds={recentTrackIds}
          accountId={currentAccountId}
          activeQueueName={activeQueueName}
          activeTrackId={activeTrackId}
          activePlaying={activePlaying}
          onTogglePlayback={onTogglePlayback}
        />
      )}

      {/* Auth Banner for Logged-Out Users */}
      {!user && (filter === 'all' || filter === 'for_you') && (
        <section className="discovery-auth-teaser" aria-label="Đăng nhập tài khoản">
          <div className="discovery-auth-teaser-content">
            <div className="discovery-auth-teaser-text">
              <h3>Đăng nhập để lưu bài hát yêu thích</h3>
              <span className="discovery-auth-teaser-sep" aria-hidden="true">·</span>
              <p>Đồng bộ danh sách phát và lịch sử nghe nhạc trên mọi thiết bị.</p>
            </div>
          </div>
          <Link to="/login" state={{ from: `${pathname}${search}` }} className="discovery-auth-teaser-btn">
            Đăng nhập ngay
          </Link>
        </section>
      )}

      {/* Tier 3A: Compact 2-Column Editorial Tracklist */}
      {onPlayYouTube && editorialTableTracks.length > 0 && (
        <section className="discovery-shelf editorial-table-section" aria-labelledby="shelf-editorial_picks">
          <div className="discovery-shelf-header discovery-shelf-header-row">
            <div>
              <h2 id="shelf-editorial_picks">Bản thu chọn lọc hôm nay</h2>
              <p className="discovery-shelf-subtitle">Danh sách nghe nhanh tinh tuyển theo nhịp ngày</p>
            </div>
            <div className="discovery-shelf-controls">
              <button
                type="button"
                className="discovery-shelf-btn"
                aria-label="Làm mới kệ Bản thu chọn lọc hôm nay"
                onClick={() => rerollShelf(EDITORIAL_TABLE_ID)}
              >
                <Shuffle size={13} aria-hidden="true" /> Làm mới kệ
              </button>
            </div>
          </div>

          <ul id="carousel-editorial_picks" className="editorial-tracklist-grid">
            {editorialTableTracks.map((track, idx) => {
              const video = youtubeTrackSelection(track);
              const normVideoId = video ? resolveOfficialYouTubeId(video.id) : '';
              const isTrackActive = Boolean(
                activeTrackId && ((normVideoId && activeTrackId === normVideoId) || activeTrackId === track.id)
              );
              const isTrackPlaying = isTrackActive && activePlaying;
              return (
                <li key={track.id}>
                  <button
                    type="button"
                    className={`editorial-track-row${isTrackActive ? ' is-active' : ''}${isTrackPlaying ? ' is-playing' : ''}`}
                    aria-label={`Phát nhanh ${track.title} của ${track.artist}`}
                    onClick={() => {
                      if (isTrackActive && onTogglePlayback) {
                        onTogglePlayback();
                        return;
                      }
                      if (video) {
                        const startIdx = editorialTableQueue.findIndex((v) => v.id === video.id);
                        const queueFromClicked = startIdx >= 0 ? editorialTableQueue.slice(startIdx) : editorialTableQueue;
                        onPlayYouTube({
                          ...video,
                          queue: queueFromClicked,
                          queueName: 'Bản thu chọn lọc hôm nay',
                        });
                      } else if (onPlayAudio) {
                        onPlayAudio(track);
                      }
                    }}
                  >
                    <span className="editorial-track-num" aria-hidden="true">
                      {isTrackActive ? (
                        <EqualizerBars playing={activePlaying} />
                      ) : (
                        <>
                          <span className="editorial-track-idx">{String(idx + 1).padStart(2, '0')}</span>
                          <Play size={13} fill="currentColor" className="editorial-track-hover-play" />
                        </>
                      )}
                    </span>

                    <span className="editorial-track-thumb" aria-hidden="true">
                      {track.artwork_url ? (
                        <img
                          src={track.artwork_url}
                          alt=""
                          loading="lazy"
                          className={track.artwork_url.includes('i.ytimg.com') ? 'is-yt-crop' : undefined}
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                        />
                      ) : null}
                      <Disc3 size={16} className="discovery-track-fallback-icon" />
                    </span>

                    <span className="editorial-track-info">
                      <strong title={track.title}>{cleanMusicTitle(track.title)}</strong>
                      <small title={track.artist}>{track.artist}</small>
                    </span>

                    <span className="editorial-track-dur">
                      {formatEditorialDuration(track.duration_ms)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Tier 3B: Personalized & Curated Music Shelves */}
      {onPlayYouTube && (
        <div className="discovery-shelves">
          {displayShelves.map((shelf) => {
            const shelfQueue = shelf.tracks
              .map(youtubeTrackSelection)
              .filter((v): v is YouTubeVideo => v !== null);

            const isExpanded = Boolean(expandedShelves[shelf.id]);
            const isPersonalized =
              shelf.id === 'user_personalized_mix' ||
              shelf.id === 'artist_release_radar' ||
              shelf.id.startsWith('spotlight_') ||
              shelf.id === 'recently_played_shelf';

            return (
              <section key={shelf.id} className="discovery-shelf" aria-labelledby={`shelf-${shelf.id}`}>
                <div className="discovery-shelf-header discovery-shelf-header-row">
                  <div>
                    {isPersonalized && (
                      <span className="discovery-personalized-badge">
                        Cá nhân hóa
                      </span>
                    )}
                    <h2 id={`shelf-${shelf.id}`}>{shelf.title}</h2>
                    {shelf.subtitle && <p className="discovery-shelf-subtitle">{shelf.subtitle}</p>}
                  </div>

                  <div className="discovery-shelf-controls">
                    {shelf.id !== 'recently_played_shelf' && (
                      <button
                        type="button"
                        className="discovery-shelf-btn"
                        title="Đổi gợi ý danh sách này"
                        aria-label={`Đổi gợi ý cho ${shelf.title}`}
                        onClick={() => rerollShelf(shelf.id)}
                      >
                        <Shuffle size={13} aria-hidden="true" /> Đổi gợi ý
                      </button>
                    )}

                    {shelf.tracks.length > 6 && (
                      <button
                        type="button"
                        className="discovery-shelf-btn"
                        onClick={() => toggleExpand(shelf.id)}
                        aria-expanded={isExpanded}
                      >
                        {isExpanded ? 'Thu gọn' : `Xem tất cả (${shelf.tracks.length})`}
                      </button>
                    )}
                  </div>
                </div>

                <ShelfCarousel shelfId={shelf.id} shelfTitle={shelf.title} expanded={isExpanded}>
                  {shelf.tracks.map((track) => {
                    const video = youtubeTrackSelection(track);
                    return (
                      <li key={track.id}>
                        <button
                          type="button"
                          className="discovery-track-card"
                          aria-label={`Phát ${track.title} của ${track.artist}`}
                          onClick={() => {
                            if (video) {
                              const startIdx = shelfQueue.findIndex((v) => v.id === video.id);
                              const queueFromClicked = startIdx >= 0 ? shelfQueue.slice(startIdx) : shelfQueue;
                              onPlayYouTube({
                                ...video,
                                queue: queueFromClicked,
                                queueName: shelf.title
                              });
                            } else if (onPlayAudio) {
                              onPlayAudio(track);
                            }
                          }}
                        >
                          <span className="discovery-track-art" aria-hidden="true">
                            {track.artwork_url ? (
                              <img
                                src={track.artwork_url}
                                alt=""
                                loading="lazy"
                                className={track.artwork_url.includes('i.ytimg.com') ? 'is-yt-crop' : undefined}
                                onLoad={(e) => {
                                  if (e.currentTarget.naturalWidth <= 120 && e.currentTarget.naturalHeight <= 90) {
                                    e.currentTarget.style.display = 'none';
                                  } else {
                                    const fallback = e.currentTarget.parentElement?.querySelector('.discovery-track-fallback-icon') as HTMLElement | null;
                                    if (fallback) fallback.style.display = 'none';
                                  }
                                }}
                                onError={(e) => {
                                  e.currentTarget.style.display = 'none';
                                }}
                              />
                            ) : null}
                            <Disc3 size={42} strokeWidth={1.3} className="discovery-track-fallback-icon" />
                            <span className="discovery-track-play">
                              <Play size={18} fill="currentColor" />
                            </span>
                          </span>
                          <div className="discovery-track-info">
                            <strong title={track.title}>{cleanMusicTitle(track.title)}</strong>
                            <small title={track.artist}>{track.artist}</small>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ShelfCarousel>
              </section>
            );
          })}
        </div>
      )}

      {tracks.length > 0 && (
        <footer className="discovery-open-footer" aria-labelledby="discovery-audio-heading">
          <div className="discovery-open-footer-head">
            <h2 id="discovery-audio-heading">Nhạc mở</h2>
            <p className="discovery-audio-license">
              {tracks.length} bản nhạc phát trực tiếp
              <a
                href="https://creativecommons.org/licenses/by/4.0/"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Xem giấy phép CC BY 4.0, mở tab mới"
              >
                CC BY 4.0 <ArrowUpRight size={13} aria-hidden="true" />
              </a>
            </p>
          </div>
          <ul className="discovery-audio-grid">
            {tracks.map((track) => (
              <li key={track.id}>
                <button
                  type="button"
                  className="discovery-audio-card"
                  aria-label={`Phát ${track.title} của ${track.artist}`}
                  onClick={() => onPlayAudio?.(track)}
                >
                  <span className="discovery-audio-art" aria-hidden="true">
                    <Disc3 size={18} strokeWidth={1.5} />
                    <span className="discovery-audio-play">
                      <Play size={13} fill="currentColor" />
                    </span>
                  </span>
                  <span className="discovery-audio-meta">
                    <strong>{track.title}</strong>
                    <small>{track.artist}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </footer>
      )}
    </div>
  );
});
