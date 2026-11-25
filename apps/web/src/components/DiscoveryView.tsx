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
import { Link } from 'react-router-dom';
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
}

const SHELF_CATEGORY_KEYWORDS: Record<string, string[]> = {
  global_hot_trend: ['international', 'pop'],
  vpop_hot_trend: ['vpop', 'genz'],
  vpop_ballad_favorites: ['vpop', 'ballad'],
  indie_viet_chill: ['indie', 'vpop'],
  kpop_asian_hits: ['kpop', 'asian'],
  pop_dance_energy: ['energy', 'international', 'pop'],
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

function getCuratedCandidatesForShelf(shelfId: string): Track[] {
  const shelf = ALL_CURATED_SHELVES.find((s) => s.id === shelfId);
  const keywords = SHELF_CATEGORY_KEYWORDS[shelfId] || ['vpop'];
  const albumTracks = CURATED_ALBUMS
    .filter((a) => keywords.some((k) => (a.category?.toLowerCase() || '').includes(k)))
    .flatMap((a) => albumTracksToAllPlayable(a.tracks ?? [], a.cover_url));
  const otherShelfTracks = ALL_CURATED_SHELVES
    .filter((s) => s.id !== shelfId && keywords.some((k) => s.id.includes(k) || (s.category && (s.category as string).includes(k))))
    .flatMap((s) => s.tracks);
  const allCandidates = [...(shelf?.tracks ?? []), ...albumTracks, ...otherShelfTracks];
  const unique = new Map<string, Track>();
  for (const t of allCandidates) {
    if (t.id && !unique.has(t.id) && isCleanSingleTrack(t)) {
      unique.set(t.id, t);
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
  onPlayYouTube
}: DiscoveryViewProps) {
  const [filter, setFilter] = useState<DiscoveryFilter>('all');
  const [shelfSeeds, setShelfSeeds] = useState<Record<string, number>>({});
  const [expandedShelves, setExpandedShelves] = useState<Record<string, boolean>>({});
  const [shelfFreshTracks, setShelfFreshTracks] = useState<Record<string, Track[]>>({});
  const seenShelfTrackIdsRef = useRef<Set<string>>(new Set());

  const timeRule = useMemo(() => getTimeOfDayRule(), []);
  const daySpotlight = useMemo(() => getDayOfWeekSpotlight(), []);
  const recentTrackIds = useMemo(() => recentPlayed.map((t) => t.id), [recentPlayed]);

  // Freeze personalization snapshot per session / account / favorites / manual reroll
  // Playing a new track or clicking Next will NOT trigger reshuffling
  const [profileSnapshot, setProfileSnapshot] = useState(() => ({
    recentPlayed,
    signals: loadInteractionSignals(user ? user.id : 'guest'),
  }));

  const favoritesKey = useMemo(() => favorites.map((t) => t.id).join(','), [favorites]);

  useEffect(() => {
    setProfileSnapshot({
      recentPlayed,
      signals: loadInteractionSignals(user ? user.id : 'guest'),
    });
  }, [user?.id, favoritesKey]);

  const [personalizedExcludedIds, setPersonalizedExcludedIds] = useState<string[]>([]);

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

    // For user personalized mix, pass current track IDs to excludeTrackIds for 100% fresh tracks
    if (shelfId === 'user_personalized_mix') {
      const currentShelf = displayShelves.find((s) => s.id === shelfId);
      const currentIds = currentShelf?.tracks.map((t) => t.id) ?? [];
      setPersonalizedExcludedIds(currentIds);
      setProfileSnapshot({
        recentPlayed,
        signals: loadInteractionSignals(user ? user.id : 'guest'),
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
    const currentIds = new Set(currentShelf?.tracks.map((t) => t.id) ?? []);
    const candidates = getCuratedCandidatesForShelf(shelfId);
    const fresh = candidates.filter((t) => !currentIds.has(t.id));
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
        </div>
        <div className="discovery-radio-actions">
          <button type="button" className="discovery-radio-play" onClick={onPlayRadio} disabled={!onPlayRadio}>
            <Play size={18} fill="currentColor" aria-hidden="true" /> Bắt đầu phát
          </button>
          <Link to="/library" className="discovery-radio-library">
            <Library size={18} aria-hidden="true" /> Nhập tệp nhạc
          </Link>
        </div>
      </header>

      {/* Daily Mixes */}
      {onPlayYouTube && (
        <DailyMixesSection
          onPlayYouTube={onPlayYouTube}
          recentTrackIds={recentTrackIds}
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
          <Link to="/account" className="discovery-auth-teaser-btn">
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
                    <button
                      type="button"
                      className="discovery-shelf-btn"
                      title="Đổi gợi ý danh sách này"
                      aria-label={`Đổi gợi ý cho ${shelf.title}`}
                      onClick={() => rerollShelf(shelf.id)}
                    >
                      <Shuffle size={13} aria-hidden="true" /> Đổi gợi ý
                    </button>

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
        <section aria-labelledby="discovery-audio-heading" style={{ marginTop: '36px' }}>
          <h2 id="discovery-audio-heading" className="feed-title">Nhạc mở</h2>
          <p className="discovery-audio-license">
            {tracks.length} bản nhạc phát trực tiếp · CC BY 4.0
            <a
              href="https://creativecommons.org/licenses/by/4.0/"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Xem giấy phép CC BY 4.0, mở tab mới"
            >
              <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          </p>
          <ul className="discovery-audio-grid">
            {tracks.map((track, index) => (
              <li key={track.id}>
                <button
                  type="button"
                  className="discovery-audio-card"
                  aria-label={`Phát ${track.title} của ${track.artist}`}
                  onClick={() => onPlayAudio?.(track)}
                >
                  <span className="discovery-audio-art" aria-hidden="true">
                    <Disc3 size={48} strokeWidth={1.3} />
                    <span className="discovery-audio-play">
                      <Play size={16} fill="currentColor" />
                    </span>
                  </span>
                  <strong>{track.title}</strong>
                  <small>{track.artist}</small>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

const directionLeft = 'left' as const;
const directionRight = 'right' as const;
