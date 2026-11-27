// apps/web/src/components/DiscoveryView.tsx
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Track } from '@swmusic/contracts';
import {
  ArrowUpRight,
  AudioLines,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Library,
  Play,
  RotateCcw,
  Shuffle,
  UserCheck
} from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import type { AccountUser } from '../account/client';
import { DailyMixesSection } from './DailyMixesSection';
import { ALL_CURATED_SHELVES, type CuratedShelfData } from '../data/curatedTracks';
import { CURATED_ALBUMS, albumTracksToAllPlayable } from '../data/curatedAlbums';
import {
  DISCOVERY_FILTERS,
  filterAndOrderShelves,
  getDayOfWeekSpotlight,
  getTimeOfDayRule,
  type DiscoveryFilter
} from '../player/dynamicShelfRules';
import { computePersonalizedRecommendations, loadInteractionSignals } from '../player/personalRecommender';
import {
  cleanMusicTitle,
  youtubeTrackSelection,
  type YouTubeSelection,
  type YouTubeVideo
} from '../player/trackSources';
import './discovery.css';

export interface DiscoveryViewProps {
  tracks?: Track[];
  user?: AccountUser | null;
  favorites?: Track[];
  recentPlayed?: Track[];
  onPlayAudio?: (track: Track) => void;
  onPlayRadio?: () => void;
  onPlayYouTube?: (selection: YouTubeSelection) => void;
  activeQueueName?: string;
  activeTrackId?: string | null;
  activePlaying?: boolean;
  onTogglePlayback?: () => void;
}

const ARTIST_SHELF_MATCHERS: Record<string, string[]> = {
  doja_cat_hits: ['doja cat'],
  the_weeknd_hits: ['the weeknd'],
  phung_khanh_linh_vpop: ['phùng khánh linh', 'phung khanh linh'],
};

const SHELF_CATEGORY_KEYWORDS: Record<string, string[]> = {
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

export function DiscoveryView({
  tracks = [],
  user = null,
  favorites = [],
  recentPlayed = [],
  onPlayAudio,
  onPlayRadio,
  onPlayYouTube,
  activeQueueName,
  activeTrackId,
  activePlaying = false,
  onTogglePlayback,
}: DiscoveryViewProps) {
  const { pathname, search } = useLocation();
  const [filter, setFilter] = useState<DiscoveryFilter>('all');
  const [shelfSeeds, setShelfSeeds] = useState<Record<string, number>>({});
  const [expandedShelves, setExpandedShelves] = useState<Record<string, boolean>>({});
  const [shelfFreshTracks, setShelfFreshTracks] = useState<Record<string, Track[]>>({});

  const timeRule = useMemo(() => getTimeOfDayRule(), []);
  const daySpotlight = useMemo(() => getDayOfWeekSpotlight(), []);
  const recentTrackIds = useMemo(() => recentPlayed.map((t) => t.id), [recentPlayed]);

  const currentAccountId = user?.id ?? null;
  const favoritesKey = useMemo(() => favorites.map((t) => t.id).join(','), [favorites]);
  const recentSignature = recentTrackIds.join(',');
  const prevAccountIdRef = useRef<string | null>(currentAccountId);
  const prevFavoritesKeyRef = useRef<string>(favoritesKey);
  const prevRecentSigRef = useRef<string>(recentSignature);
  const awaitingAccountRecentRef = useRef(false);

  // Freeze personalization snapshot per session / account / favorites / manual reroll
  // Playing a new track or clicking Next will NOT trigger reshuffling for the same account
  const [profileSnapshot, setProfileSnapshot] = useState(() => ({
    recentPlayed,
    signals: loadInteractionSignals(currentAccountId ?? 'guest'),
  }));

  const [personalizedExcludedIds, setPersonalizedExcludedIds] = useState<string[]>([]);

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
      setShelfSeeds({});
      setShelfFreshTracks({});
      setProfileSnapshot({
        recentPlayed,
        signals: loadInteractionSignals(currentAccountId ?? 'guest'),
      });
      return;
    }

    if (awaitingAccountRecentRef.current && recentChanged) {
      awaitingAccountRecentRef.current = false;
      prevRecentSigRef.current = recentSignature;
      prevFavoritesKeyRef.current = favoritesKey;
      setProfileSnapshot({
        recentPlayed,
        signals: loadInteractionSignals(currentAccountId ?? 'guest'),
      });
      return;
    }

    if (favoritesChanged) {
      prevFavoritesKeyRef.current = favoritesKey;
      prevRecentSigRef.current = recentSignature;
      setProfileSnapshot({
        recentPlayed,
        signals: loadInteractionSignals(currentAccountId ?? 'guest'),
      });
      return;
    }

    prevRecentSigRef.current = recentSignature;
  }, [currentAccountId, favoritesKey, recentSignature, recentPlayed]);

  // Compute personalized recommendations for logged-in accounts using frozen snapshot
  const personalized = useMemo(() => {
    return computePersonalizedRecommendations({
      user,
      favorites,
      recentPlayed: profileSnapshot.recentPlayed,
      catalog: ALL_CURATED_SHELVES,
      seed: shelfSeeds['user_personalized_mix'] ?? 0,
      excludeTrackIds: personalizedExcludedIds,
      interactionSignals: profileSnapshot.signals,
    });
  }, [user, favorites, profileSnapshot, shelfSeeds, personalizedExcludedIds]);

  // Dynamic curated shelves based on rules, context, and active filter
  const curatedShelves = useMemo(() => {
    return filterAndOrderShelves({
      shelves: ALL_CURATED_SHELVES,
      filter,
      timeRule,
      shelfSeeds
    });
  }, [filter, timeRule, shelfSeeds]);

  // Combined shelves to display
  const displayShelves = useMemo(() => {
    const list: CuratedShelfData[] = [];

    // Gọn số lượng kệ cá nhân hóa:
    // Trên tab Tất cả ('all'), chỉ hiển thị đúng 1 kệ cá nhân hóa duy nhất là Dành riêng cho <Tên>
    // Tab Dành cho bạn ('for_you'): hiển thị Dành riêng cho <Tên> và Nghe lại gần đây (bỏ kệ Gợi ý từ <Nghệ sĩ> bị trùng)
    if (personalized.hasProfile) {
      if (filter === 'all') {
        if (personalized.madeForYouShelf && personalized.madeForYouShelf.tracks.length > 0) {
          list.push(personalized.madeForYouShelf);
        }
      } else if (filter === 'for_you') {
        if (personalized.madeForYouShelf && personalized.madeForYouShelf.tracks.length > 0) {
          list.push(personalized.madeForYouShelf);
        }
        if (personalized.recentShelf && personalized.recentShelf.tracks.length > 0) {
          list.push(personalized.recentShelf);
        }
      }
    }

    if (filter !== 'for_you') {
      list.push(...curatedShelves);
    }

    // Apply 100% fresh tracks when user clicks "Đổi gợi ý"
    return list.map((shelf) => {
      const fresh = shelfFreshTracks[shelf.id];
      if (fresh && fresh.length > 0) {
        return {
          ...shelf,
          tracks: fresh
        };
      }
      return shelf;
    });
  }, [personalized, filter, curatedShelves, shelfFreshTracks]);

  function rerollShelf(shelfId: string) {
    const nextSeed = (shelfSeeds[shelfId] ?? 0) + 1;
    setShelfSeeds((prev) => ({
      ...prev,
      [shelfId]: nextSeed
    }));

    // For user personalized mix, accumulate displayed IDs across rerolls and only reset when candidates are exhausted
    if (shelfId === 'user_personalized_mix') {
      const currentShelf = displayShelves.find((s) => s.id === shelfId);
      const currentKeys = (currentShelf?.tracks ?? []).flatMap((t) =>
        t.youtube_id && t.youtube_id !== t.id ? [t.id, t.youtube_id] : [t.id]
      );
      setPersonalizedExcludedIds((prev) => {
        const merged = Array.from(new Set([...prev, ...currentKeys]));
        const excludedSet = new Set(merged);
        const remainingCount = PERSONALIZED_CANDIDATE_KEYS.filter(
          (item) => !excludedSet.has(item.id) && (!item.yt || !excludedSet.has(item.yt))
        ).length;
        return remainingCount >= 10 ? merged : currentKeys;
      });
      setProfileSnapshot({
        recentPlayed,
        signals: loadInteractionSignals(currentAccountId ?? 'guest'),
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

    const currentShelf = displayShelves.find((s) => s.id === shelfId);
    const currentKeys = new Set<string>();
    for (const track of currentShelf?.tracks ?? []) {
      currentKeys.add(track.id);
      if (track.youtube_id) currentKeys.add(track.youtube_id);
    }
    const candidates = getCuratedCandidatesForShelf(shelfId);
    const fresh = candidates.filter((t) => !currentKeys.has(t.id) && (!t.youtube_id || !currentKeys.has(t.youtube_id)));
    const pool = fresh.length >= 6 ? fresh : candidates;

    const offset = (nextSeed * 6) % Math.max(1, pool.length);
    const rotated = [...pool.slice(offset), ...pool.slice(0, offset)];
    const selected = rotated.slice(0, 10);

    setShelfFreshTracks((prev) => ({
      ...prev,
      [shelfId]: selected
    }));
  }

  function toggleExpand(shelfId: string) {
    setExpandedShelves((prev) => ({
      ...prev,
      [shelfId]: !prev[shelfId]
    }));
  }

  function scrollCarousel(shelfId: string, direction: 'left' | 'right') {
    const el = document.getElementById(`carousel-${shelfId}`);
    if (el) {
      const scrollAmount = Math.max(280, el.clientWidth * 0.75);
      el.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth'
      });
    }
  }

  const greetingHeading = personalized.hasProfile
    ? `${timeRule.greeting.replace(/[^\p{L}\p{N}\s]/gu, '').trim()}, ${personalized.userGreetingName}!`
    : timeRule.greeting;

  return (
    <div className="discover audio-discovery">
      {/* Contextual Time-of-day Header */}
      <header className="discovery-header discovery-greeting-section">
        <div className="discovery-greeting-left">
          <h1>{greetingHeading}</h1>
          <p className="discovery-greeting-subtitle">Tuyển chọn theo nhịp nghe hôm nay</p>
        </div>
        <div className="discovery-radio-actions">
          <button type="button" className="discovery-radio-play" onClick={onPlayRadio} disabled={!onPlayRadio}>
            <Play size={17} fill="currentColor" aria-hidden="true" /> Bắt đầu phát
          </button>
          <Link to="/library" className="discovery-radio-library">
            <Library size={17} aria-hidden="true" /> Nhập tệp nhạc
          </Link>
        </div>
      </header>

      {/* Daily Mixes */}
      {onPlayYouTube && (
        <DailyMixesSection
          onPlayYouTube={onPlayYouTube}
          recentTrackIds={recentTrackIds}
          activeQueueName={activeQueueName}
          activeTrackId={activeTrackId}
          activePlaying={activePlaying}
          onTogglePlayback={onTogglePlayback}
        />
      )}

      {/* Quick Category Filter Pills */}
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

      {/* Curated & Personalized Music Shelves (Spotify style with Carousel + Expand) */}
      {onPlayYouTube && (
        <div className="discovery-shelves">
          {displayShelves.map((shelf) => {
            const shelfQueue = shelf.tracks
              .map(youtubeTrackSelection)
              .filter((v): v is YouTubeVideo => v !== null);

            const isExpanded = Boolean(expandedShelves[shelf.id]);
            const isPersonalized =
              shelf.id === 'user_personalized_mix' ||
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

                    {!isExpanded && shelf.tracks.length > 5 && (
                      <>
                        <button
                          type="button"
                          className="discovery-shelf-btn discovery-shelf-nav-btn"
                          aria-label={`Cuộn sang trái ${shelf.title}`}
                          onClick={() => scrollCarousel(shelf.id, directionLeft)}
                        >
                          <ChevronLeft size={16} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="discovery-shelf-btn discovery-shelf-nav-btn"
                          aria-label={`Cuộn sang phải ${shelf.title}`}
                          onClick={() => scrollCarousel(shelf.id, directionRight)}
                        >
                          <ChevronRight size={16} aria-hidden="true" />
                        </button>
                      </>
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

                <ul
                  id={`carousel-${shelf.id}`}
                  className={isExpanded ? 'discovery-shelf-grid' : 'discovery-shelf-carousel'}
                >
                  {shelf.tracks.map((track, idx) => {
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
                </ul>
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
}

const directionLeft = 'left' as const;
const directionRight = 'right' as const;
