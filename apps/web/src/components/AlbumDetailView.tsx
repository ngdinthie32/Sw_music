// apps/web/src/components/AlbumDetailView.tsx
import React, { useEffect, useState, useCallback, useSyncExternalStore } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Play, Disc3, ArrowLeft, ArrowUpRight, ListPlus } from 'lucide-react';
import type { Track, PlaybackContext } from '@swmusic/contracts';
import { player } from '../player/engine';
import { checkTrackAvailability } from '../player/trackAvailability';
import { AttributionBadge } from './AttributionBadge';
import { getCuratedAlbumById, type AlbumTrackItem, type AlbumCategory, type AlbumDetailData } from '../data/curatedAlbums';
import {youtubeWatchUrl} from '../player/trackSources';

export type { AlbumTrackItem, AlbumCategory, AlbumDetailData };

interface AlbumDetailViewProps {
  apiBaseUrl?: string;
  initialData?: AlbumDetailData;
  onPlayTrack?: (track: Track, context: PlaybackContext) => void;
  onPlayQueue?: (track: Track, context: PlaybackContext, queue: Track[]) => void;
  onAddToQueue?: (track: Track, context: PlaybackContext) => void;
}

export const AlbumDetailView: React.FC<AlbumDetailViewProps> = ({
  apiBaseUrl = '',
  initialData,
  onPlayTrack,
  onPlayQueue,
  onAddToQueue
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
    if (!item.provider || item.provider === 'youtube' || !item.provider_track_id
      || !item.source_page_url || !item.stream_url || !item.license_type || !item.license_url) continue;

    playableByReleaseId.set(item.release_track_id, {
      id: item.provider === 'jamendo' ? `jamendo:${item.provider_track_id}` : item.provider_track_id,
      provider: item.provider,
      title: item.title,
      artist: item.artist,
      duration_ms: item.duration_ms,
      source_url: item.source_page_url,
      stream_url: item.stream_url,
      license_type: item.license_type,
      license_url: item.license_url,
      attribution_text: item.attribution_text ?? undefined,
      analytics_allowed: item.analytics_allowed === true,
      artwork_url: album?.cover_url ?? null,
      streamable: true
    });
  }
  const availableTracks = [...playableByReleaseId.values()];
  const firstTrack = availableTracks[0];

  const handlePlayTrack = (track: Track, rank: number) => {
    const context: PlaybackContext = {context_type: 'album_detail', context_id: album?.release_id, rank};
    if (onPlayQueue) onPlayQueue(track, context, availableTracks);
    else if (onPlayTrack) onPlayTrack(track, context);
    else {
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
            <img src={album.cover_url} alt={album.release_title} className="album-cover-img" />
          ) : (
            <Disc3 size={60} aria-hidden="true" />
          )}
        </div>
        <div className="album-summary">
          <p>{album.release_type === 'album' ? 'Album' : album.release_type.toUpperCase()}{album.release_date && ' · ' + album.release_date.slice(0, 4)}</p>
          <h1>{album.release_title}</h1>
          <p>{album.artist_name} · {album.total_tracks} bài hát · {Math.round(album.total_duration_ms / 60000)} phút</p>
          {firstTrack ? <button type="button" className="btn-hero-play"
            data-track-id={firstTrack.id} data-context-type="album_detail" data-context-id={album.release_id} data-rank={1}
            onClick={() => handlePlayTrack(firstTrack, 1)}>
            <Play size={17} fill="currentColor" aria-hidden="true" />
            {availableTracks.length === releaseTracks.length ? 'Phát Album' : 'Phát các bài có audio'}
          </button> : <p>Chưa có bản audio trong SW Music. <Link to="/library">Mở Thư viện audio</Link></p>}
          {playError && <p role="alert">Không xác minh được nguồn phát cho bài này.</p>}
        </div>
      </header>
      <div className="album-body">
        <section className="album-tracks" aria-labelledby="album-track-heading">
          <h2 id="album-track-heading">Danh sách bài hát</h2>
          <ol>
            {releaseTracks.map((track, index) => {
              const ready = playableByReleaseId.get(track.release_track_id);
              const externalSource = track.provider === 'youtube' ? youtubeWatchUrl(track.provider_track_id) : null;
              const isPlaying = Boolean(ready && playerState.playing && playerState.track?.id === ready.id);
              const seconds = Math.floor(track.duration_ms / 1000);
              return (
                <li key={track.release_track_id} data-playing={isPlaying}>
                  <span className="album-track-position">{track.disc_number > 1 ? track.disc_number + '.' : ''}{track.track_number}</span>
                  <div className="album-track-info">
                    {externalSource ? <a href={externalSource} target="_blank" rel="noopener noreferrer">
                      <strong>{track.title}</strong><small>{track.artist} · Cần bản audio · Mở nguồn trên YouTube <ArrowUpRight size={12} aria-hidden="true" /></small>
                    </a> : <button type="button" disabled={!ready} onClick={() => ready && handlePlayTrack(ready, index + 1)}
                      data-track-id={ready?.id} data-context-type="album_detail" data-context-id={album.release_id} data-rank={index + 1}>
                      <strong>{track.title}</strong><small>{track.artist}{isPlaying ? ' · Đang phát' : !ready ? ' · Chưa có nguồn phát' : ''}</small>
                    </button>}
                    {ready && <AttributionBadge track={ready} />}
                  </div>
                  <span className="album-track-duration">
                    {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
                    {ready && onAddToQueue && <button type="button" className="track-action-btn"
                      onClick={() => onAddToQueue(ready, {context_type: 'album_detail', context_id: album.release_id, rank: index + 1})}
                      aria-label={`Thêm ${track.title} vào hàng đợi`} title="Thêm vào hàng đợi"><ListPlus size={17} aria-hidden="true" /></button>}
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
