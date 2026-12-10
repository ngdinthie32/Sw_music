import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import { Disc3, Play } from 'lucide-react';
import type { Track, PlaybackContext } from '@swmusic/contracts';
import { CURATED_ALBUMS, albumTracksToAllPlayable, getDailyFeaturedAlbums } from '../data/curatedAlbums';
import { getPrimaryArtistHref } from '../player/artistDirectory';
import type { AlbumDetailData } from './AlbumDetailView';
import './albums.css';

export interface AlbumsPageProps {
  onPlayAlbum?: (album: AlbumDetailData, tracks: Track[]) => void;
  onAddToQueue?: (track: Track, context: PlaybackContext) => void;
  searchQuery?: string;
}

export type AlbumFilterCategory = 'all' | 'vpop' | 'international' | 'indie' | 'kpop' | 'data';

export const AlbumsPage: React.FC<AlbumsPageProps> = ({ onPlayAlbum, searchQuery: externalSearchQuery }) => {
  const inRouter = useInRouterContext();
  const [albums, setAlbums] = useState<AlbumDetailData[]>(CURATED_ALBUMS);
  const [localSearchQuery, setLocalSearchQuery] = useState('');
  const searchQuery = externalSearchQuery !== undefined ? externalSearchQuery : localSearchQuery;
  const [activeCategory, setActiveCategory] = useState<AlbumFilterCategory>('all');
  const [playingAlbumId, setPlayingAlbumId] = useState<string | null>(null);

  // Responsive default display limit: 10 on desktop, 6 on mobile (~2 rows)
  const [userExpanded, setUserExpanded] = useState(false);
  const [displayLimit, setDisplayLimit] = useState<number>(() => (typeof window !== 'undefined' && window.innerWidth <= 768 ? 6 : 10));

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const media = window.matchMedia('(max-width: 768px)');
    const updateLimit = (e: MediaQueryListEvent | MediaQueryList) => {
      if (!userExpanded) {
        setDisplayLimit(e.matches ? 6 : 10);
      }
    };
    updateLimit(media);
    media.addEventListener('change', updateLimit);
    return () => media.removeEventListener('change', updateLimit);
  }, [userExpanded]);

  const resetLimit = useCallback(() => {
    setUserExpanded(false);
    setDisplayLimit(typeof window !== 'undefined' && window.innerWidth <= 768 ? 6 : 10);
  }, []);

  // Fetch backend synthetic & fixture albums to merge with curated albums
  useEffect(() => {
    let active = true;
    const fetchBackendAlbums = async () => {
      try {
        const res = await fetch('/api/albums');
        if (!res.ok) return;
        const data = await res.json() as { data_origin?: string; albums?: AlbumDetailData[] };
        if (!active || !data.albums) return;
        const responseOrigin = data.data_origin || '';

        setAlbums((prev) => {
          const existingIds = new Set(prev.map((a) => a.release_id || (a as any).release_group_id));
          const newAlbums: AlbumDetailData[] = [];
          for (const raw of data.albums!) {
            const item = raw as any;
            const albumId = item.release_id || item.release_group_id;
            if (albumId && !existingIds.has(albumId)) {
              existingIds.add(albumId);
              newAlbums.push({
                ...item,
                release_id: albumId,
                artist_name: item.artist_name || item.artist_credit_name || '',
                tracks: item.tracks ?? [],
                data_origin: item.data_origin || responseOrigin
              });
            }
          }
          const playableNew = newAlbums.filter((a) => albumTracksToAllPlayable(a.tracks).length > 0);
          const otherNew = newAlbums.filter((a) => albumTracksToAllPlayable(a.tracks).length === 0);
          return [...playableNew, ...prev, ...otherNew];
        });
      } catch {
        // Silently preserve curated albums if backend fetch fails
      }
    };

    void fetchBackendAlbums();
    return () => {
      active = false;
    };
  }, []);

  const handlePlayCard = useCallback(async (album: AlbumDetailData, event: React.MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!onPlayAlbum) return;

    setPlayingAlbumId(album.release_id);

    try {
      let albumToPlay = album;
      if (!albumToPlay.tracks || albumToPlay.tracks.length === 0) {
        // Fetch full album details from backend
        const res = await fetch(`/api/albums/${album.release_id}`);
        if (res.ok) {
          const json = await res.json() as { album: AlbumDetailData };
          if (json.album) {
            albumToPlay = json.album;
          }
        }
      }

      const playable = albumTracksToAllPlayable(albumToPlay.tracks ?? [], albumToPlay.cover_url);
      if (playable.length > 0) {
        onPlayAlbum(albumToPlay, playable);
      }
    } finally {
      setPlayingAlbumId(null);
    }
  }, [onPlayAlbum]);

  const albumCatalog = albums;

  // Public listening catalog excludes synthetic_fixture albums (consistent across 'Tất cả (N)' chip and 'Tất cả album' grid)
  const publicAlbums = useMemo(
    () => albumCatalog.filter((album) => (album as any).data_origin !== 'synthetic_fixture'),
    [albumCatalog]
  );

  // Filter across the entire catalog (including not-yet-paginated albums)
  const filteredAlbums = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return albumCatalog.filter((album) => {
      // Exclude synthetic fixture albums from public music listening categories unless on 'data' category
      if (activeCategory !== 'data' && (album as any).data_origin === 'synthetic_fixture') {
        return false;
      }

      // Category filter: prefer explicit album.category; fall back to artist match only when category is absent
      if (activeCategory === 'vpop') {
        const isVpop = album.category
          ? album.category === 'vpop'
          : ['Phùng Khánh Linh', 'Wren Evans', 'Hoàng Dũng', 'Sơn Tùng', 'HIEUTHUHAI', 'MONO', 'GREY D'].some((art) =>
              album.artist_name.toLowerCase().includes(art.toLowerCase())
            );
        if (!isVpop) return false;
      } else if (activeCategory === 'international') {
        const isIntl = album.category
          ? album.category === 'international'
          : ['The Weeknd', 'Doja Cat', 'Taylor Swift', 'Sabrina Carpenter', 'Billie Eilish', 'Bruno Mars', 'Dua Lipa'].some((art) =>
              album.artist_name.toLowerCase().includes(art.toLowerCase())
            );
        if (!isIntl) return false;
      } else if (activeCategory === 'indie') {
        const isIndie = album.category
          ? album.category === 'indie'
          : ['Vũ.', 'Chillies', 'Đen'].some((art) =>
              album.artist_name.toLowerCase().includes(art.toLowerCase())
            );
        if (!isIndie) return false;
      } else if (activeCategory === 'kpop') {
        const isKpop = album.category
          ? album.category === 'kpop'
          : ['ROSÉ', 'NewJeans', 'BLACKPINK', 'Jung Kook', 'BTS'].some((art) =>
              album.artist_name.toLowerCase().includes(art.toLowerCase())
            );
        if (!isKpop) return false;
      } else if (activeCategory === 'data') {
        const isData = album.release_id.startsWith('e8b5a') || album.category === 'data';
        if (!isData) return false;
      }

      // Search query filter
      if (q) {
        const titleMatch = album.release_title.toLowerCase().includes(q);
        const artistMatch = album.artist_name.toLowerCase().includes(q);
        return titleMatch || artistMatch;
      }
      return true;
    });
  }, [albumCatalog, activeCategory, searchQuery]);

  // Daily featured albums: rotated daily according to Vietnam time (UTC+7), verified non-synthetic only
  const [todayKey, setTodayKey] = useState(() => {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(new Date());
  });

  useEffect(() => {
    const timer = setInterval(() => {
      const nextKey = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(new Date());
      if (nextKey !== todayKey) {
        setTodayKey(nextKey);
      }
    }, 60_000);
    return () => clearInterval(timer);
  }, [todayKey]);

  const dailyFeaturedAlbums = useMemo(() => {
    const verifiedCatalog = albumCatalog.filter((a) => (a as any).data_origin !== 'synthetic_fixture');
    return getDailyFeaturedAlbums(verifiedCatalog, 4);
  }, [albumCatalog, todayKey]);

  const visibleAlbums = useMemo(() => {
    return filteredAlbums.slice(0, displayLimit);
  }, [filteredAlbums, displayLimit]);

  const hasMore = filteredAlbums.length > displayLimit;

  const renderAlbumCard = (album: AlbumDetailData) => {
    const albumId = album.release_id || (album as any).release_group_id || '';
    const artistName = album.artist_name || (album as any).artist_credit_name || '';
    const year = album.release_date ? album.release_date.slice(0, 4) : '';
    const isPlaying = playingAlbumId === albumId;
    const canPlay = Boolean(onPlayAlbum && albumTracksToAllPlayable(album.tracks ?? []).length);
    const swCount = album.tracks && album.tracks.length > 0
      ? album.tracks.length
      : (album.swmusic_tracks_count ?? album.total_tracks ?? 0);
    const isSynthetic = (album as any).data_origin === 'synthetic_fixture';
    const artistHref = !isSynthetic ? getPrimaryArtistHref(artistName) : null;

    return (
      <article
        key={albumId}
        className={`album-card${canPlay ? ' album-card-with-play' : ''}`}
        data-album-id={albumId}
      >
        <div className="album-card-media">
          <Link to={`/album/${albumId}`} className="album-card-art-link" aria-label={album.release_title}>
            <div className="album-card-artwork">
              <div className="album-artwork-fallback" aria-hidden="true">
                <Disc3 size={48} />
              </div>
              {album.cover_url && (
                <img
                  src={album.cover_url}
                  alt={album.release_title}
                  loading="lazy"
                  className={`album-cover-img${album.cover_url.includes('i.ytimg.com') ? ' is-yt-crop' : ''}`}
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              )}
            </div>
          </Link>
          {canPlay && (
            <button
              type="button"
              className="album-quick-play"
              disabled={isPlaying}
              aria-label={`Phát album ${album.release_title}`}
              onClick={(event) => void handlePlayCard(album, event)}
            >
              <Play size={18} fill="currentColor" aria-hidden="true" />
            </button>
          )}
        </div>
        <div className="album-card-info">
          <Link to={`/album/${albumId}`} className="album-card-link">
            <strong className="album-card-title" title={album.release_title}>
              {album.release_title}
            </strong>
          </Link>
          {artistHref && inRouter ? (
            <Link to={artistHref} className="album-card-artist sw-artist-link" title={artistName}>
              {artistName}
            </Link>
          ) : (
            <span className="album-card-artist" title={artistName}>
              {artistName}
            </span>
          )}

          <div className="album-card-meta">
            <span className="album-meta-year">{year || (album.release_type === 'ep' ? 'EP' : album.release_type === 'single' ? 'Single' : 'Album')}</span>
            <span className="album-meta-dot" aria-hidden="true">·</span>
            <span className="album-meta-tracks">{swCount} bài</span>
          </div>
          {isSynthetic && (
            <span className="album-synthetic-badge">Dữ liệu mô phỏng</span>
          )}
        </div>
      </article>
    );
  };

  return (
    <div className="albums-page" data-testid="albums-page">
      {/* Header */}
      <header className="albums-compact-header">
        <div className="albums-compact-header-content">
          <h1 className="albums-hero-title">Album</h1>
        </div>
      </header>

      {/* Category Tabs */}
      <section className="albums-controls" aria-label="Bộ lọc thể loại album">
        <div className="albums-filter-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeCategory === 'all'}
            className={`filter-tab ${activeCategory === 'all' ? 'active' : ''}`}
            onClick={() => {
              setActiveCategory('all');
              resetLimit();
            }}
          >
            Tất cả ({publicAlbums.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeCategory === 'vpop'}
            className={`filter-tab ${activeCategory === 'vpop' ? 'active' : ''}`}
            onClick={() => {
              setActiveCategory('vpop');
              resetLimit();
            }}
          >
            V-Pop
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeCategory === 'international'}
            className={`filter-tab ${activeCategory === 'international' ? 'active' : ''}`}
            onClick={() => {
              setActiveCategory('international');
              resetLimit();
            }}
          >
            Quốc tế
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeCategory === 'indie'}
            className={`filter-tab ${activeCategory === 'indie' ? 'active' : ''}`}
            onClick={() => {
              setActiveCategory('indie');
              resetLimit();
            }}
          >
            Indie
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeCategory === 'kpop'}
            className={`filter-tab ${activeCategory === 'kpop' ? 'active' : ''}`}
            onClick={() => {
              setActiveCategory('kpop');
              resetLimit();
            }}
          >
            K-Pop
          </button>
        </div>
      </section>

      {/* Daily Featured Albums */}
      {!searchQuery && activeCategory === 'all' && dailyFeaturedAlbums.length > 0 && (
        <section className="albums-featured-section" aria-labelledby="albums-featured-heading">
          <div className="albums-section-header">
            <h2 id="albums-featured-heading" className="albums-section-heading">
              Tuyển chọn hôm nay
            </h2>
          </div>
          <div className="albums-grid albums-featured-grid">
            {dailyFeaturedAlbums.map(renderAlbumCard)}
          </div>
        </section>
      )}

      {/* Main Albums Grid */}
      <section className="albums-grid-section" aria-labelledby="albums-heading">
        <div className="albums-section-header">
          <h2 id="albums-heading" className="albums-section-heading">
            {!searchQuery && activeCategory === 'all' ? 'Tất cả album' : 'Danh sách album'}
          </h2>
          <span className="albums-catalog-count">{filteredAlbums.length} album</span>
        </div>

        {filteredAlbums.length === 0 ? (
          <div className="albums-empty-state">
            <Disc3 size={40} className="empty-icon" />
            <h3>Không tìm thấy album phù hợp</h3>
            <p>Hãy chuyển sang danh mục bộ lọc khác.</p>
            <button
              type="button"
              className="btn-reset-filter"
              onClick={() => {
                setLocalSearchQuery('');
                setActiveCategory('all');
                resetLimit();
              }}
            >
              Xem tất cả album
            </button>
          </div>
        ) : (
          <>
            <div className="albums-grid">
              {visibleAlbums.map(renderAlbumCard)}
            </div>

            {/* Pagination / Load more button */}
            {hasMore && (
              <div className="albums-load-more-container">
                <p className="albums-load-more-hint">
                  Đang hiển thị <strong>{visibleAlbums.length}</strong> trên <strong>{filteredAlbums.length}</strong> album
                </p>
                <button
                  type="button"
                  className="btn-load-more-albums"
                  onClick={() => {
                    setUserExpanded(true);
                    setDisplayLimit((prev) => prev + (window.innerWidth <= 768 ? 6 : 10));
                  }}
                >
                  Xem thêm ({filteredAlbums.length - visibleAlbums.length} album còn lại)
                </button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
};
