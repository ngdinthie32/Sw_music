import { useEffect, useMemo, useState } from 'react';
import { Disc3, Heart, Music, Play, Search, User, X } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { resolveOfficialYouTubeId, type PlaybackContext, type Track } from '@swmusic/contracts';
import type { AlbumDetailData } from './AlbumDetailView';
import type { UserPlaylist } from '../player/personalPlaylists';
import type { YouTubeSelection } from '../player/trackSources';
import { buildArtistProfilePath, getPrimaryArtistHref } from '../player/artistDirectory';
import { BrowseGenres } from './SearchBrowse';
import { SearchSkeleton } from './PageSkeletons';
import { TrackRowMoreMenu } from './TrackRowMoreMenu';
import './albums.css';
import './searchResults.css';
import {
  activateUnifiedSearchItem,
  formatUnifiedItemSubtitle,
  stripRedundantArtistPrefix,
  useUnifiedSearch,
  type CommandPaletteItem,
  type OnlineAlbumResult,
} from './useUnifiedSearch';

export type SearchResultTab = 'all' | 'songs' | 'albums' | 'library';

export interface SearchResultsPageProps {
  albums: AlbumDetailData[];
  curatedTracks: Track[];
  libraryTracks: Track[];
  favorites: Track[];
  onlineTracks?: Track[];
  onlineAlbums?: OnlineAlbumResult[];
  isSearchingOnline?: boolean;
  userId?: string | null;
  playlists?: UserPlaylist[];
  onToggleFavorite: (track: Track) => void;
  onPlayTrack: (track: Track, context: PlaybackContext, queue?: Track[]) => void;
  onPlayYouTube: (selection: YouTubeSelection) => void;
  onPlayAlbum: (album: AlbumDetailData, tracks: Track[]) => void;
  onAddToQueue: (track: Track) => void;
  onOpenAlbum: (albumId: string) => void;
  onRequireAuth?: () => void;
  onOpenShareStudio?: (track: Track) => void;
  onNotify?: (message: string) => void;
}

type SongItem = Extract<CommandPaletteItem, { kind: 'track' | 'library' | 'direct' }>;
type AlbumItem = Extract<CommandPaletteItem, { kind: 'album' }>;
type LibraryItem = Extract<CommandPaletteItem, { kind: 'library' }>;

function formatDuration(durationMs?: number): string {
  if (!durationMs || durationMs <= 0) return '—';
  const totalSec = Math.floor(durationMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

export function SearchResultsPage({
  albums,
  curatedTracks,
  libraryTracks,
  favorites,
  onlineTracks,
  onlineAlbums,
  isSearchingOnline: isSearchingOnlineOverride,
  userId,
  playlists,
  onToggleFavorite,
  onPlayTrack,
  onPlayYouTube,
  onPlayAlbum,
  onAddToQueue,
  onOpenAlbum,
  onRequireAuth,
  onOpenShareStudio,
  onNotify,
}: SearchResultsPageProps) {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const rawQuery = searchParams.get('q') ?? '';
  const [mobileQuery, setMobileQuery] = useState(rawQuery);
  const [tab, setTab] = useState<SearchResultTab>('all');

  useEffect(() => {
    setMobileQuery(rawQuery);
  }, [rawQuery]);

  const { searchTerm, results, isSearchingOnline, guestOnlineRestricted } = useUnifiedSearch({
    active: Boolean(rawQuery.trim()),
    query: rawQuery,
    albums,
    curatedTracks,
    libraryTracks,
    onlineTracksOverride: onlineTracks,
    onlineAlbumsOverride: onlineAlbums,
    isSearchingOnlineOverride,
    maxResults: 72,
  });

  useEffect(() => {
    setTab('all');
  }, [searchTerm]);

  const favoriteIds = useMemo(() => new Set(favorites.map((track) => track.id)), [favorites]);
  const favoriteYtIds = useMemo(() => {
    const s = new Set<string>();
    for (const fav of favorites) {
      const raw = fav.youtube_id || (fav.id.startsWith('yt-') ? fav.id.slice(3) : (fav.provider === 'youtube' ? fav.id : ''));
      if (raw) s.add(resolveOfficialYouTubeId(raw));
    }
    return s;
  }, [favorites]);
  const playableQueue = useMemo(
    () => results
      .map((entry) => ('queueTrack' in entry ? entry.queueTrack : undefined))
      .filter((t): t is Track => Boolean(t && t.provider !== 'youtube' && !t.youtube_id)),
    [results]
  );

  const topResult = results[0] ?? null;
  const songItems = useMemo(
    () => results.filter((item): item is SongItem => item.kind === 'track' || item.kind === 'library' || item.kind === 'direct'),
    [results]
  );
  const albumItems = useMemo(
    () => results.filter((item): item is AlbumItem => item.kind === 'album'),
    [results]
  );
  const libraryItems = useMemo(
    () => results.filter((item): item is LibraryItem => item.kind === 'library'),
    [results]
  );

  function activateItem(item: CommandPaletteItem, playImmediately: boolean) {
    activateUnifiedSearchItem(item, playImmediately, {
      searchTerm,
      onClose: () => {},
      onSelectArtist: (artistName) => {
        const href = getPrimaryArtistHref(artistName) ?? buildArtistProfilePath(artistName);
        navigate(href ?? `/search?q=${encodeURIComponent(artistName)}`);
      },
      onPlayTrack,
      playableQueue,
      onPlayYouTube,
      onPlayAlbum,
      onOpenAlbum,
    });
  }

  function renderSongRow(item: SongItem) {
    const track = item.queueTrack;
    if (!track) return null;
    const rawYt = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : (track.provider === 'youtube' ? track.id : ''));
    const isLiked = favoriteIds.has(track.id) || Boolean(rawYt && favoriteYtIds.has(resolveOfficialYouTubeId(rawYt)));
    const isLocalFile = track.id.startsWith('local:');
    const displayTitle = stripRedundantArtistPrefix(item.title, track.artist);
    return (
      <div className="cmd-palette-row sr-song-row" key={item.key}>
        <button type="button" className="cp-row-btn" onClick={() => activateItem(item, false)}>
          <span className="cp-thumb" aria-hidden="true">
            {item.artwork ? (
              <img
                src={item.artwork}
                alt=""
                loading="lazy"
                className={item.isYouTubeThumb ? 'is-yt' : undefined}
                onError={(e) => { e.currentTarget.hidden = true; }}
              />
            ) : (
              <Music size={18} />
            )}
          </span>
          <span className="cp-meta">
            <strong className="cmd-palette-title">{displayTitle}</strong>
            <span className="cp-sub">{track.artist || item.subtitle}</span>
          </span>
        </button>
        <div className="cp-end sr-song-actions">
          {!isLocalFile && (
            <button
              type="button"
              className={`track-action-btn${isLiked ? ' active' : ''}`}
              aria-label={isLiked ? `Bỏ yêu thích ${displayTitle}` : `Yêu thích ${displayTitle}`}
              onClick={() => onToggleFavorite(track)}
            >
              <Heart size={16} fill={isLiked ? 'var(--accent)' : 'none'} color={isLiked ? 'var(--accent)' : 'currentColor'} />
            </button>
          )}
          <span className="track-duration-col">{formatDuration(track.duration_ms)}</span>
          <TrackRowMoreMenu
            track={track}
            displayTitle={displayTitle}
            liked={isLiked}
            userId={userId}
            playlists={playlists}
            onToggleFavorite={onToggleFavorite}
            onAddToQueue={onAddToQueue}
            onNavigate={(href) => {
              if (href.startsWith('/album/')) {
                onOpenAlbum(href.slice('/album/'.length));
              } else {
                navigate(href);
              }
            }}
            onRequireAuth={onRequireAuth}
            onOpenShareStudio={onOpenShareStudio}
            onNotify={onNotify}
          />
        </div>
      </div>
    );
  }

  function renderAlbumCards(items: AlbumItem[]) {
    return (
      <div className="albums-grid">
        {items.map((item) => {
          const { album } = item;
          const isOnlineAlbum = album.release_id.startsWith('yt-');
          const content = (
            <>
              <div className="album-card-artwork">
                {album.cover_url ? (
                  <img
                    src={album.cover_url}
                    alt=""
                    loading="lazy"
                    className={`album-cover-img${album.cover_url.includes('i.ytimg.com') ? ' is-yt-crop' : ''}`}
                    onError={(e) => { e.currentTarget.hidden = true; }}
                  />
                ) : (
                  <div className="album-artwork-fallback"><Disc3 size={34} /></div>
                )}
              </div>
              <div className="album-card-info">
                <span className="album-card-title">{album.release_title}</span>
                <span className="album-card-artist">
                  {item.subtitle.includes('Góp mặt') ? `${album.artist_name} · Góp mặt` : album.artist_name}
                </span>
              </div>
            </>
          );
          return (
            <article key={album.release_id} className="album-card">
              {isOnlineAlbum ? (
                <button
                  type="button"
                  className="album-card-link"
                  style={{ width: '100%', textAlign: 'left' }}
                  onClick={() => activateItem(item, true)}
                >
                  {content}
                </button>
              ) : (
                <Link to={`/album/${album.release_id}`} className="album-card-link">
                  {content}
                </Link>
              )}
            </article>
          );
        })}
      </div>
    );
  }

  const mobileSearchForm = (
    <form
      className="sr-mobile-search-form"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = mobileQuery.trim();
        navigate(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : '/search');
      }}
    >
      <Search size={18} aria-hidden="true" />
      <input
        type="search"
        value={mobileQuery}
        placeholder="Bạn muốn nghe gì?"
        aria-label="Tìm bài hát, nghệ sĩ trên điện thoại"
        autoComplete="off"
        maxLength={512}
        onChange={(event) => {
          const nextValue = event.currentTarget.value;
          setMobileQuery(nextValue);
          const trimmed = nextValue.trim();
          navigate(trimmed ? `/search?q=${encodeURIComponent(trimmed)}` : '/search', { replace: true });
        }}
      />
      {mobileQuery && (
        <button
          type="button"
          className="sr-mobile-search-clear"
          aria-label="Xóa từ khóa tìm kiếm"
          onClick={() => {
            setMobileQuery('');
            navigate('/search', { replace: true });
          }}
        >
          <X size={16} aria-hidden="true" />
        </button>
      )}
    </form>
  );

  if (!searchTerm) {
    return (
      <div className="sr-page">
        {mobileSearchForm}
        <header className="sr-header">
          <h1>Tìm kiếm</h1>
          <p>Khám phá theo thể loại hoặc nhập từ khóa bạn muốn nghe.</p>
        </header>
        <BrowseGenres onSearch={(term) => navigate(`/search?q=${encodeURIComponent(term)}`)} />
      </div>
    );
  }

  return (
    <div className="sr-page">
      {mobileSearchForm}
      <header className="sr-header">
        <h1>Kết quả cho “{searchTerm}”</h1>
        {guestOnlineRestricted && (
          <p className="sr-guest-online-hint" data-testid="search-guest-online-hint">
            Đang hiển thị kết quả từ kho tuyển chọn.{' '}
            {onRequireAuth ? (
              <button type="button" className="auth-switch-link" onClick={onRequireAuth}>
                Đăng nhập để tìm trực tuyến
              </button>
            ) : (
              <Link to="/login" className="auth-switch-link">
                Đăng nhập để tìm trực tuyến
              </Link>
            )}
          </p>
        )}
        <div className="albums-filter-tabs" role="tablist" aria-label="Lọc loại kết quả">
          {(
            [
              ['all', 'Tất cả'],
              ['songs', 'Bài hát'],
              ['albums', 'Album'],
              ['library', 'Thư viện'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={tab === value}
              className={`filter-tab${tab === value ? ' active' : ''}`}
              onClick={() => setTab(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </header>

      {isSearchingOnline && results.length === 0 ? (
        <SearchSkeleton rows={4} showSearchInput={false} label="Đang tìm kiếm" />
      ) : results.length === 0 ? (
        <div className="state-container">
          <Search size={38} color="var(--text-muted)" aria-hidden="true" />
          <h2 className="state-title">Chưa tìm thấy kết quả cho “{searchTerm}”</h2>
          <p className="state-desc">Thử từ khóa khác, tên nghệ sĩ hoặc duyệt nhanh theo thể loại bên dưới.</p>
          <button type="button" className="btn-hero-play" onClick={() => navigate('/search')}>
            Duyệt thể loại
          </button>
        </div>
      ) : tab === 'all' ? (
        <div className="sr-sections">
          <div className="sr-top">
            {topResult && (
              <section className="sr-sec" aria-labelledby="sr-top-heading">
                <h2 id="sr-top-heading">Kết quả hàng đầu</h2>
                <article className="sr-top-card">
                  <span className={`sr-top-art${topResult.kind === 'artist' ? ' is-artist' : ''}`} aria-hidden="true">
                    {topResult.artwork ? (
                      <img
                        src={topResult.artwork}
                        alt=""
                        className={topResult.isYouTubeThumb ? 'is-yt' : undefined}
                        onError={(e) => { e.currentTarget.hidden = true; }}
                      />
                    ) : topResult.kind === 'artist' ? (
                      <User size={34} />
                    ) : topResult.kind === 'album' ? (
                      <Disc3 size={34} />
                    ) : (
                      <Music size={34} />
                    )}
                  </span>
                  <h3 className="sr-top-title">
                    <button type="button" className="sr-top-link" onClick={() => activateItem(topResult, false)}>
                      {topResult.title}
                    </button>
                  </h3>
                  <p className="sr-top-sub">{formatUnifiedItemSubtitle(topResult)}</p>
                  <button
                    type="button"
                    className="sr-play"
                    aria-label={`Phát ${topResult.title}`}
                    onClick={() => activateItem(topResult, true)}
                  >
                    <Play size={20} fill="currentColor" aria-hidden="true" />
                  </button>
                </article>
              </section>
            )}

            <section className="sr-sec" aria-labelledby="sr-songs-heading">
              <h2 id="sr-songs-heading">Bài hát</h2>
              {songItems.length > 0 ? (
                <div className="sr-song-list">{songItems.slice(0, 4).map(renderSongRow)}</div>
              ) : (
                <p className="cmd-palette-empty">Chưa có bài hát trực tiếp khớp từ khóa.</p>
              )}
            </section>
          </div>

          {albumItems.length > 0 && (
            <section className="sr-sec" aria-labelledby="sr-albums-heading">
              <h2 id="sr-albums-heading">Album</h2>
              {renderAlbumCards(albumItems)}
            </section>
          )}

          {songItems.length > 4 && (
            <section className="sr-sec" aria-labelledby="sr-more-songs-heading">
              <h2 id="sr-more-songs-heading">Bài hát khác</h2>
              <div className="sr-song-list">{songItems.slice(4).map(renderSongRow)}</div>
            </section>
          )}
        </div>
      ) : tab === 'songs' ? (
        <section className="sr-sec" aria-label="Danh sách bài hát khớp từ khóa">
          {songItems.length > 0 ? (
            <div className="sr-song-list">{songItems.map(renderSongRow)}</div>
          ) : (
            <p className="cmd-palette-empty">Không có bài hát khớp từ khóa.</p>
          )}
        </section>
      ) : tab === 'albums' ? (
        <section className="sr-sec" aria-label="Danh sách album khớp từ khóa">
          {albumItems.length > 0 ? renderAlbumCards(albumItems) : <p className="cmd-palette-empty">Không có album khớp từ khóa.</p>}
        </section>
      ) : (
        <section className="sr-sec" aria-label="Bài hát trong thư viện cục bộ">
          {libraryItems.length > 0 ? (
            <div className="sr-song-list">{libraryItems.map(renderSongRow)}</div>
          ) : (
            <p className="cmd-palette-empty">Không có bài nào trong thư viện cá nhân khớp từ khóa.</p>
          )}
        </section>
      )}
    </div>
  );
}
