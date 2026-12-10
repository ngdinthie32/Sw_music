import { useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent as ReactMouseEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  BadgeCheck,
  Disc3,
  Heart,
  Music,
  Pause,
  Play,
  Search,
  Share2,
  Shuffle,
  User,
} from 'lucide-react';
import { resolveOfficialYouTubeId, type PlaybackContext, type Track } from '@swmusic/contracts';
import { albumTracksToAllPlayable, type AlbumDetailData } from '../data/curatedAlbums';
import { useAdaptiveArtworkRgb } from '../player/artworkColor';
import { buildArtistProfilePath, resolveArtistProfile } from '../player/artistDirectory';
import type { UserPlaylist } from '../player/personalPlaylists';
import { cleanMusicTitle } from '../player/trackSources';
import { AttributionBadge } from './AttributionBadge';
import { EqualizerBars } from './EqualizerBars';
import { StickyScrollHeader } from './StickyScrollHeader';
import { TrackRowMoreMenu } from './TrackRowMoreMenu';
import { stripRedundantArtistPrefix } from './useUnifiedSearch';
import './artist.css';

export interface ArtistPageProps {
  favorites?: Track[];
  recentPlayed?: Track[];
  localTracks?: Track[];
  queueTracks?: Track[];
  activeTrack?: Track | null;
  activeQueueName?: string;
  activePlaying?: boolean;
  userId?: string | null;
  playlists?: UserPlaylist[];
  onPlayArtistTracks: (tracks: Track[], artistName: string, startIndex?: number, shuffle?: boolean) => void;
  onPlayAlbum?: (album: AlbumDetailData, tracks: Track[]) => void;
  onTogglePlayback: () => void;
  onToggleFavorite: (track: Track) => void;
  onAddToQueue: (track: Track, context: PlaybackContext) => void;
  onRequireAuth?: () => void;
  onOpenShareStudio?: (track: Track) => void;
  onNotify?: (message: string) => void;
}

function getNormYtId(track: Track | null | undefined): string {
  if (!track) return '';
  const raw = track.youtube_id
    || (track.id.startsWith('yt-') ? track.id.slice(3) : (track.provider === 'youtube' ? track.id : ''));
  return raw ? resolveOfficialYouTubeId(raw) : '';
}

function isSameTrack(a: Track | null | undefined, b: Track | null | undefined): boolean {
  if (!a || !b) return false;
  if (a.id === b.id) return true;
  const ytA = getNormYtId(a);
  const ytB = getNormYtId(b);
  return Boolean(ytA && ytB && ytA === ytB);
}

function formatDuration(durationMs?: number): string {
  const totalSec = Math.max(0, Math.floor((durationMs || 0) / 1000));
  if (totalSec <= 0) return '—';
  const mins = Math.floor(totalSec / 60);
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export function ArtistPage({
  favorites = [],
  recentPlayed = [],
  localTracks = [],
  queueTracks = [],
  activeTrack = null,
  activeQueueName,
  activePlaying = false,
  userId,
  playlists,
  onPlayArtistTracks,
  onPlayAlbum,
  onTogglePlayback,
  onToggleFavorite,
  onAddToQueue,
  onRequireAuth,
  onOpenShareStudio,
  onNotify,
}: ArtistPageProps) {
  const { slug = '' } = useParams<{ slug: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const fallbackName = searchParams.get('name');
  const [showAllTracks, setShowAllTracks] = useState(false);
  const heroSentinelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setShowAllTracks(false);
  }, [slug]);

  const extraTracks = useMemo(() => {
    const list: Track[] = [];
    if (activeTrack) list.push(activeTrack);
    list.push(...queueTracks, ...favorites, ...recentPlayed, ...localTracks);
    return list;
  }, [activeTrack, favorites, localTracks, queueTracks, recentPlayed]);

  const profile = useMemo(
    () => resolveArtistProfile(slug, { fallbackName, extraTracks }),
    [extraTracks, fallbackName, slug],
  );

  const adaptiveRgb = useAdaptiveArtworkRgb(profile.avatarUrl ?? undefined, profile.slug || 'artist');

  const isArtistCollectionCurrent = useMemo(() => {
    if (!activeTrack || profile.popularTracks.length === 0) return false;
    if (activeQueueName && activeQueueName === profile.name) return true;
    return profile.popularTracks.some((t) => isSameTrack(t, activeTrack));
  }, [activeQueueName, activeTrack, profile.name, profile.popularTracks]);

  const isArtistPlaying = isArtistCollectionCurrent && activePlaying;
  const visibleTracks = showAllTracks ? profile.popularTracks : profile.popularTracks.slice(0, 5);

  const isTrackLiked = (track: Track): boolean => {
    return favorites.some((fav) => isSameTrack(fav, track));
  };

  const handlePrimaryPlayToggle = () => {
    if (profile.popularTracks.length === 0) return;
    if (isArtistCollectionCurrent) {
      onTogglePlayback();
      return;
    }
    onPlayArtistTracks(profile.popularTracks, profile.name, 0, false);
  };

  const handleShuffleArtist = () => {
    if (profile.popularTracks.length === 0) return;
    onPlayArtistTracks(profile.popularTracks, profile.name, 0, true);
  };

  const handleShareProfile = async () => {
    const relPath = buildArtistProfilePath(profile.name) ?? `/artist/${profile.slug}`;
    const url = `${typeof window !== 'undefined' ? window.location.origin : ''}${relPath}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
    } catch {
      // Clipboard may be restricted in non-HTTPS contexts
    }
    onNotify?.(`Đã sao chép liên kết hồ sơ ${profile.name}.`);
  };

  const handleQuickPlayAlbum = (album: AlbumDetailData, event: ReactMouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!onPlayAlbum) return;
    const playable = albumTracksToAllPlayable(album.tracks ?? [], album.cover_url);
    if (playable.length > 0) {
      onPlayAlbum(album, playable);
    }
  };

  return (
    <article
      className="artist-page sw-adaptive-page"
      data-testid="artist-page"
      style={{ '--adaptive-rgb': adaptiveRgb } as CSSProperties}
    >
      <div className="sw-hero-wash" aria-hidden="true" />
      <StickyScrollHeader
        title={profile.name}
        adaptiveRgb={adaptiveRgb}
        playing={isArtistPlaying}
        canPlay={profile.popularTracks.length > 0}
        sentinelRef={heroSentinelRef}
        onPlayToggle={handlePrimaryPlayToggle}
      />

      <div className="artist-page-inner">
        <Link to="/" className="album-back artist-back-link">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Khám phá</span>
        </Link>

        <header className="artist-hero">
          <div className="artist-avatar-shell">
            {profile.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt={profile.name}
                className={`artist-avatar-img${profile.isYtAvatar ? ' is-yt-crop' : ''}`}
                onError={(e) => {
                  e.currentTarget.hidden = true;
                }}
              />
            ) : null}
            <span className="artist-avatar-fallback" aria-hidden="true">
              <User size={56} strokeWidth={1.5} />
            </span>
          </div>

          <div className="artist-hero-meta">
            {profile.isCurated && (
              <span className="artist-verified-badge">
                <BadgeCheck size={18} className="artist-verified-icon" aria-hidden="true" />
                <span>Nghệ sĩ tuyển chọn</span>
              </span>
            )}

            <h1 className="artist-hero-title">{profile.name}</h1>

            <p className="artist-hero-stats">
              <span>{profile.popularTracks.length} bài hát</span>
              {profile.albums.length > 0 && (
                <>
                  <span aria-hidden="true"> · </span>
                  <span>{profile.albums.length} đĩa nhạc tuyển chọn</span>
                </>
              )}
            </p>
          </div>
        </header>

        <div className="artist-actions">
          {profile.popularTracks.length > 0 && (
            <>
              <button
                type="button"
                className="artist-play-circle"
                aria-label={isArtistPlaying ? 'Tạm dừng' : 'Phát tất cả'}
                title={isArtistPlaying ? 'Tạm dừng' : 'Phát tất cả'}
                onClick={handlePrimaryPlayToggle}
              >
                {isArtistPlaying ? (
                  <Pause size={22} fill="currentColor" aria-hidden="true" />
                ) : (
                  <Play size={22} fill="currentColor" className="sw-play-optical" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                className="artist-shuffle-btn"
                onClick={handleShuffleArtist}
              >
                <Shuffle size={16} aria-hidden="true" />
                <span>Trộn bài</span>
              </button>
            </>
          )}

          <button
            type="button"
            className="artist-share-btn"
            aria-label="Chia sẻ hồ sơ"
            title="Chia sẻ hồ sơ"
            onClick={() => void handleShareProfile()}
          >
            <Share2 size={18} aria-hidden="true" />
          </button>

          {!profile.isCurated && profile.popularTracks.length > 0 && (
            <Link
              to={`/search?q=${encodeURIComponent(profile.name)}`}
              className="artist-shuffle-btn"
            >
              <Search size={16} aria-hidden="true" />
              <span>Tìm trên SW Music</span>
            </Link>
          )}
        </div>

        <div ref={heroSentinelRef} className="sw-sticky-sentinel" aria-hidden="true" />

        {profile.popularTracks.length > 0 ? (
          <section className="artist-section" aria-labelledby="artist-popular-heading">
            <div className="artist-section-head">
              <h2 id="artist-popular-heading" className="artist-section-title">Phổ biến</h2>
            </div>

            <ol className="artist-tracks-list">
              {visibleTracks.map((track, idx) => {
                const isCurrent = isSameTrack(track, activeTrack);
                const isPlaying = isCurrent && activePlaying;
                const liked = isTrackLiked(track);
                const displayTitle = stripRedundantArtistPrefix(
                  cleanMusicTitle(track.title) || track.title,
                  track.artist,
                );
                const isYtThumb = Boolean(track.artwork_url && /i\.ytimg\.com/i.test(track.artwork_url));
                const isLocalOnly = track.id.startsWith('local:')
                  || ('localFile' in track && Boolean((track as { localFile?: unknown }).localFile));

                return (
                  <li
                    key={track.id}
                    className={`artist-track-row${isCurrent ? ' is-current' : ''}${isPlaying ? ' is-playing' : ''}`}
                    data-current={isCurrent ? 'true' : undefined}
                    data-playing={isPlaying ? 'true' : undefined}
                  >
                    <span className="artist-track-index">
                      {isCurrent ? (
                        <EqualizerBars playing={isPlaying} className="track-index-eq" />
                      ) : (
                        <span className="artist-track-num" aria-hidden="true">{idx + 1}</span>
                      )}
                      <button
                        type="button"
                        className="track-index-play"
                        aria-label={`Phát ${displayTitle}`}
                        onClick={() => onPlayArtistTracks(profile.popularTracks, profile.name, idx, false)}
                      >
                        <Play size={14} fill="currentColor" aria-hidden="true" />
                      </button>
                    </span>

                    <span className="artist-track-thumb" aria-hidden="true">
                      <Music size={16} color="var(--accent)" />
                      {track.artwork_url && (
                        <img
                          src={track.artwork_url}
                          alt=""
                          loading="lazy"
                          className={isYtThumb ? 'is-yt-crop' : undefined}
                          onError={(e) => {
                            e.currentTarget.hidden = true;
                          }}
                        />
                      )}
                    </span>

                    <button
                      type="button"
                      className="artist-track-main"
                      onClick={() => onPlayArtistTracks(profile.popularTracks, profile.name, idx, false)}
                    >
                      <strong className="artist-track-title" title={track.title}>{displayTitle}</strong>
                      <small className="artist-track-sub">
                        {track.artist}
                        {track.album ? ` · ${track.album}` : ''}
                      </small>
                    </button>

                    <div className="artist-track-actions">
                      {track.provider !== 'youtube' && <AttributionBadge track={track} />}
                      {!isLocalOnly && (
                        <button
                          type="button"
                          className={`track-action-btn${liked ? ' active' : ''}`}
                          aria-label={liked ? `Bỏ yêu thích ${displayTitle}` : `Yêu thích ${displayTitle}`}
                          title={liked ? 'Bỏ yêu thích' : 'Yêu thích'}
                          onClick={() => onToggleFavorite(track)}
                        >
                          <Heart
                            size={16}
                            fill={liked ? 'var(--accent)' : 'none'}
                            color={liked ? 'var(--accent)' : 'currentColor'}
                            aria-hidden="true"
                          />
                        </button>
                      )}
                      <span className="artist-track-duration">{formatDuration(track.duration_ms)}</span>
                      <TrackRowMoreMenu
                        track={track}
                        displayTitle={displayTitle}
                        liked={liked}
                        userId={userId}
                        playlists={playlists}
                        onToggleFavorite={onToggleFavorite}
                        onAddToQueue={(t) => onAddToQueue(t, { context_type: 'home_shelf', context_id: `artist:${profile.slug}`, rank: idx + 1 })}
                        onNavigate={(href) => navigate(href)}
                        onRequireAuth={onRequireAuth}
                        onOpenShareStudio={onOpenShareStudio}
                        onNotify={onNotify}
                      />
                    </div>
                  </li>
                );
              })}
            </ol>

            {profile.popularTracks.length > 5 && (
              <button
                type="button"
                className="artist-more-btn"
                onClick={() => setShowAllTracks((prev) => !prev)}
              >
                {showAllTracks ? 'Thu gọn' : `Xem thêm (${profile.popularTracks.length} bài hát)`}
              </button>
            )}
          </section>
        ) : (
          <section className="artist-empty-card" aria-label="Nghệ sĩ ngoài danh mục">
            <span className="artist-empty-icon" aria-hidden="true">
              <Disc3 size={38} strokeWidth={1.5} />
            </span>
            <h2>Chưa có bản thu tuyển chọn cho {profile.name}</h2>
            <p>
              Nghệ sĩ này hiện chưa nằm trong danh mục tuyển chọn hoặc thư viện đã nghe gần đây của bạn. Bạn có thể tra cứu trực tiếp các bản nhạc của {profile.name} trên SW Music.
            </p>
            <Link
              to={`/search?q=${encodeURIComponent(profile.name)}`}
              className="btn-hero-play artist-search-cta"
            >
              <Search size={16} aria-hidden="true" />
              <span>Tìm trên SW Music</span>
            </Link>
          </section>
        )}

        {profile.albums.length > 0 && (
          <section className="artist-section" aria-labelledby="artist-discography-heading">
            <div className="artist-section-head">
              <h2 id="artist-discography-heading" className="artist-section-title">Đĩa nhạc</h2>
              <span className="artist-section-count">{profile.albums.length} phát hành</span>
            </div>

            <div className="artist-albums-grid">
              {profile.albums.map((album) => {
                const year = album.release_date ? album.release_date.slice(0, 4) : '';
                const typeLabel = album.release_type === 'ep'
                  ? 'EP'
                  : album.release_type === 'single'
                    ? 'Single'
                    : 'Album';
                const canPlay = Boolean(onPlayAlbum && albumTracksToAllPlayable(album.tracks ?? []).length > 0);
                const isYtCover = Boolean(album.cover_url && /i\.ytimg\.com/i.test(album.cover_url));

                return (
                  <article key={album.release_id} className="artist-album-card">
                    <div className="artist-album-media">
                      <Link
                        to={`/album/${album.release_id}`}
                        className="artist-album-art-link"
                        aria-label={album.release_title}
                      >
                        <div className="artist-album-art">
                          <span className="artist-album-fallback" aria-hidden="true">
                            <Disc3 size={42} />
                          </span>
                          {album.cover_url && (
                            <img
                              src={album.cover_url}
                              alt={album.release_title}
                              loading="lazy"
                              className={isYtCover ? 'is-yt-crop' : undefined}
                              onError={(e) => {
                                e.currentTarget.hidden = true;
                              }}
                            />
                          )}
                        </div>
                      </Link>
                      {canPlay && (
                        <button
                          type="button"
                          className="album-quick-play artist-album-play"
                          aria-label={`Phát ${album.release_title}`}
                          onClick={(e) => handleQuickPlayAlbum(album, e)}
                        >
                          <Play size={18} fill="currentColor" aria-hidden="true" />
                        </button>
                      )}
                    </div>

                    <Link to={`/album/${album.release_id}`} className="artist-album-info">
                      <strong title={album.release_title}>{album.release_title}</strong>
                      <small>
                        {year ? `${year} · ` : ''}
                        {typeLabel} · {album.tracks.length} bài
                      </small>
                    </Link>
                  </article>
                );
              })}
            </div>
          </section>
        )}

        {profile.relatedArtists.length > 0 && (
          <section className="artist-section" aria-labelledby="artist-related-heading">
            <div className="artist-section-head">
              <h2 id="artist-related-heading" className="artist-section-title">Nghệ sĩ đồng điệu</h2>
            </div>

            <div className="artist-related-grid">
              {profile.relatedArtists.map((rel) => (
                <Link
                  key={rel.slug}
                  to={`/artist/${rel.slug}`}
                  className="artist-related-card"
                >
                  <span className="artist-related-avatar">
                    <span className="artist-related-fallback" aria-hidden="true">
                      <User size={34} strokeWidth={1.6} />
                    </span>
                    {rel.avatarUrl && (
                      <img
                        src={rel.avatarUrl}
                        alt={rel.name}
                        loading="lazy"
                        className={rel.isYtAvatar ? 'is-yt-crop' : undefined}
                        onError={(e) => {
                          e.currentTarget.hidden = true;
                        }}
                      />
                    )}
                  </span>
                  <strong className="artist-related-name" title={rel.name}>{rel.name}</strong>
                  <small className="artist-related-meta">
                    Nghệ sĩ · {rel.trackCount} bài hát
                  </small>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </article>
  );
}

