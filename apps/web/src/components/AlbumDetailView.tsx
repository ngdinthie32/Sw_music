// apps/web/src/components/AlbumDetailView.tsx
import React, { useEffect, useState, useCallback, useSyncExternalStore } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Play, Disc3, ArrowLeft, ListPlus } from 'lucide-react';
import type { Track, PlaybackContext } from '@swmusic/contracts';
import { player } from '../player/engine';
import { checkTrackAvailability } from '../player/trackAvailability';
import { AttributionBadge } from './AttributionBadge';
import { albumTracksToAllPlayable, getCuratedAlbumById, type AlbumTrackItem, type AlbumCategory, type AlbumDetailData } from '../data/curatedAlbums';

export type { AlbumTrackItem, AlbumCategory, AlbumDetailData };

interface AlbumDetailViewProps {
  apiBaseUrl?: string;
  initialData?: AlbumDetailData;
  onPlayTrack?: (track: Track, context: PlaybackContext) => void;
  onPlayQueue?: (track: Track, context: PlaybackContext, queue: Track[], replaceQueue?: boolean) => void;
  onAddToQueue?: (track: Track, context: PlaybackContext) => void;
  activeTrackId?: string | null;
  activePlaying?: boolean;
}

export const AlbumDetailView: React.FC<AlbumDetailViewProps> = ({
  apiBaseUrl = '',
  initialData,
  onPlayTrack,
  onPlayQueue,
  onAddToQueue,
  activeTrackId,
  activePlaying
}) => {
  const { id } = useParams<{ id: string }>();
  const albumId = initialData?.release_id ?? id;

  const [album, setAlbum] = useState<AlbumDetailData | null>(initialData ?? null);
  const [loading, setLoading] = useState<boolean>(!initialData);
  const [error, setError] = useState<string | null>(null);
  const [playError, setPlayError] = useState(false);

  const fetchAlbum = useCallback(async (targetId: string) => {
    setLoading(true);
    setError(null);

    // Check curated registry first (instant load for CITOPIA, After Hours, Starboy, etc.)
    const curated = getCuratedAlbumById(targetId);
    if (curated) {
      setAlbum(curated);
      setLoading(false);
      return;
    }
    try {
      const res = await fetch(`${apiBaseUrl}/api/albums/${targetId}`);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: Không tìm thấy thông tin Album.`);
      }
      const data = (await res.json()) as { album: AlbumDetailData };
      setAlbum(data.album);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi kết nối khi tải Album');
    } finally {
      setLoading(false);
    }
  }, [apiBaseUrl]);

  useEffect(() => {
    if (!initialData && albumId) {
      void fetchAlbum(albumId);
    }
  }, [albumId, fetchAlbum, initialData]);

  const playableByReleaseId = new Map<string, Track>();
  const releaseTracks = album?.tracks ?? [];
  for (const item of releaseTracks) {
    const converted = albumTracksToAllPlayable([item], album?.cover_url ?? undefined)[0];
    if (converted) {
      playableByReleaseId.set(
        item.release_track_id,
        album?.release_title && !converted.album ? { ...converted, album: album.release_title } : converted
      );
    }
  }
  const availableTracks = [...playableByReleaseId.values()];
  const firstTrack = availableTracks[0];
  const displayTrackCount = releaseTracks.length > 0 ? releaseTracks.length : (album?.total_tracks ?? 0);
  const displayDurationMs = releaseTracks.length > 0
    ? releaseTracks.reduce((sum, item) => sum + (Number.isFinite(item.duration_ms) ? item.duration_ms : 0), 0)
    : (album?.total_duration_ms ?? 0);

  const handlePlayTrack = (track: Track, rank: number, replaceQueue = false) => {
    const context: PlaybackContext = {context_type: 'album_detail', context_id: album?.release_id, rank};
    if (onPlayQueue) onPlayQueue(track, context, availableTracks, replaceQueue);
    else if (onPlayTrack) onPlayTrack(track, context);
    else if (track.provider !== 'youtube') {
      setPlayError(false);
      void checkTrackAvailability(track, undefined, apiBaseUrl).then((approved) => {
        if (approved) void player.load(approved, context, 'track_switched');
        else setPlayError(true);
      }).catch(() => setPlayError(true));
    }
  };

  const playerState = useSyncExternalStore(player.subscribe, player.getSnapshot);

  if (loading) return <p role="status" className="catalog-state">Đang tải album…</p>;
  if (error || !album) {
    return (
      <div className="catalog-state" role="alert">
        <Link to="/albums" className="album-back"><ArrowLeft size={16} /> Quay lại Albums</Link>
        <p>{error ?? 'Không tìm thấy album.'}</p>
      </div>
    );
  }

  return (
    <article className="album-page" data-testid="album-detail-view">
      <Link to="/albums" className="album-back"><ArrowLeft size={16} /> Bộ sưu tập Album</Link>
      <header className="album-hero">
        <div className="album-cover">
          {album.cover_url ? (
            <img
              src={album.cover_url}
              alt={album.release_title}
              className={`album-cover-img${album.cover_url.includes('i.ytimg.com') ? ' is-yt-crop' : ''}`}
            />
          ) : (
            <Disc3 size={60} aria-hidden="true" />
          )}
        </div>
        <div className="album-summary">
          <p>{album.release_type === 'album' ? 'Album' : album.release_type.toUpperCase()}{album.release_date && ' · ' + album.release_date.slice(0, 4)}</p>
          <h1>{album.release_title}</h1>
          <p>{album.artist_name} · {displayTrackCount} bài hát · {Math.round(displayDurationMs / 60000)} phút</p>
          {firstTrack ? <button type="button" className="btn-hero-play"
            data-track-id={firstTrack.id} data-context-type="album_detail" data-context-id={album.release_id} data-rank={1}
            onClick={() => handlePlayTrack(firstTrack, 1, true)}>
            <Play size={17} fill="currentColor" aria-hidden="true" />
            {availableTracks.length === releaseTracks.length ? 'Phát Album' : 'Phát các bài có audio'}
          </button> : <p>Chưa có bản audio trong SW Music. <Link to="/library">Mở Thư viện audio</Link></p>}
          {playError && <p role="alert">Không xác minh được nguồn phát cho bài này.</p>}
        </div>
      </header>
      <div className="album-body">
        <section className="album-tracks" aria-labelledby="album-track-heading">
          <h2 id="album-track-heading" className="visually-hidden">Danh sách bài hát</h2>
          <div className="album-tracks-header" aria-hidden="true">
            <span className="album-header-num">#</span>
            <span>Tiêu đề</span>
            <span className="album-header-duration">Thời lượng</span>
          </div>
          <ol>
            {releaseTracks.map((track, index) => {
              const ready = playableByReleaseId.get(track.release_track_id);
              const isPlaying = Boolean(
                ready && (
                  activeTrackId !== undefined
                    ? Boolean(activePlaying) && activeTrackId === ready.id
                    : playerState.playing && playerState.track?.id === ready.id
                )
              );
              const seconds = Math.floor(track.duration_ms / 1000);
              return (
                <li key={track.release_track_id} data-playing={isPlaying}>
                  <span className="album-track-position">
                    <span className="album-track-num" aria-hidden="true">{track.disc_number > 1 ? track.disc_number + '.' : ''}{track.track_number}</span>
                    {ready && (
                      <button
                        type="button"
                        className="track-index-play"
                        aria-label={`Phát ${track.title}`}
                        onClick={() => handlePlayTrack(ready, index + 1, false)}
                      >
                        <Play size={14} fill="currentColor" aria-hidden="true" />
                      </button>
                    )}
                  </span>
                  <div className="album-track-info">
                    <button type="button" disabled={!ready} onClick={() => ready && handlePlayTrack(ready, index + 1, false)}
                      data-track-id={ready?.id} data-context-type="album_detail" data-context-id={album.release_id} data-rank={index + 1}>
                      <strong>{track.title}</strong><small>{track.artist}{isPlaying ? ' · Đang phát' : !ready ? ' · Chưa có nguồn phát' : ''}</small>
                    </button>
                    {ready && ready.provider !== 'youtube' && <AttributionBadge track={ready} />}
                  </div>
                  <span className="album-track-duration">
                    {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
                    {ready && onAddToQueue ? <button type="button" className="track-action-btn"
                      onClick={() => onAddToQueue(ready, {context_type: 'album_detail', context_id: album.release_id, rank: index + 1})}
                      aria-label={`Thêm ${track.title} vào hàng đợi`} title="Thêm vào hàng đợi"><ListPlus size={17} aria-hidden="true" /></button>
                      : <span className="album-track-action-spacer" aria-hidden="true" />}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      </div>
    </article>
  );
};
