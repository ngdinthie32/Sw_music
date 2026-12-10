import { useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Disc3, Plus, Search, X } from 'lucide-react';
import { resolveOfficialYouTubeId, type Track } from '@swmusic/contracts';
import { CURATED_ALBUMS } from '../data/curatedAlbums';
import {
  addTrackToPersonalPlaylist,
  isTrackInPersonalPlaylist,
  isTrackSupportedInPersonalPlaylist,
  type UserPlaylist,
} from '../player/personalPlaylists';
import { getPlaylistTrackRecommendations } from '../player/personalRecommender';
import { cleanMusicTitle } from '../player/trackSources';
import { buildSearchableCatalogTracks, useUnifiedSearch } from './useUnifiedSearch';
import type { ToastInput } from './YouTubePlaylistsPage';

export interface AddToPlaylistPanelProps {
  userId: string | null;
  playlist: UserPlaylist | null;
  favorites: Track[];
  onClose: () => void;
  onBack?: () => void;
  onNotify?: (notice: ToastInput) => void;
  onPlaylistUpdated?: () => void;
  embedded?: boolean;
}

type FilterTab = 'recommended' | 'catalog';

function getCandidateTrackThumb(track: Track): { url: string; isYt: boolean } {
  const isYt = track.provider === 'youtube'
    || Boolean(track.youtube_id)
    || track.id.startsWith('yt-')
    || Boolean(track.artwork_url?.includes('i.ytimg.com'));
  if (track.artwork_url) {
    return { url: track.artwork_url, isYt };
  }
  const rawYt = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : '');
  const ytId = rawYt ? resolveOfficialYouTubeId(rawYt) : '';
  if (ytId && /^[a-zA-Z0-9_-]{11}$/.test(ytId)) {
    return { url: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`, isYt: true };
  }
  return { url: '', isYt };
}

export function AddToPlaylistPanel({
  userId,
  playlist,
  favorites,
  onClose,
  onBack,
  onNotify,
  onPlaylistUpdated,
  embedded = false,
}: AddToPlaylistPanelProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [activeTab, setActiveTab] = useState<FilterTab>('recommended');
  const inputRef = useRef<HTMLInputElement>(null);
  const searchableTracks = useMemo(() => buildSearchableCatalogTracks(), []);

  const { results: searchResults, isSearchingOnline } = useUnifiedSearch({
    active: true,
    query: searchQuery,
    albums: CURATED_ALBUMS,
    curatedTracks: searchableTracks,
    libraryTracks: [],
    maxResults: 16,
  });

  const searchTracks = useMemo(() => {
    const seen = new Set<string>();
    const list: Track[] = [];
    const pushTrack = (track: Track) => {
      if (!isTrackSupportedInPersonalPlaylist(track)) return;
      const yt = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : '');
      const key = yt && (track.provider === 'youtube' || track.youtube_id)
        ? `yt:${resolveOfficialYouTubeId(yt)}`
        : `id:${track.id}`;
      if (seen.has(key)) return;
      seen.add(key);
      list.push(track);
    };
    for (const item of searchResults) {
      if ('queueTrack' in item && item.queueTrack) {
        pushTrack(item.queueTrack);
      } else if (item.kind === 'artist') {
        for (const t of item.tracks.slice(0, 4)) pushTrack(t);
      }
    }
    return list.slice(0, 16);
  }, [searchResults]);

  const recommendedTracks = useMemo(
    () => (playlist ? getPlaylistTrackRecommendations(playlist.videos, favorites, 0, 12) : []),
    [favorites, playlist],
  );

  const catalogTracks = useMemo(() => {
    if (!playlist) return [];
    const seen = new Set<string>();
    const list: Track[] = [];
    for (const track of searchableTracks) {
      if (!isTrackSupportedInPersonalPlaylist(track)) continue;
      if (isTrackInPersonalPlaylist(playlist, track)) continue;
      if (seen.has(track.id)) continue;
      seen.add(track.id);
      list.push(track);
      if (list.length >= 30) break;
    }
    return list;
  }, [playlist, searchableTracks]);

  const trimmedQuery = searchQuery.trim();
  const visibleTracks = trimmedQuery
    ? searchTracks
    : activeTab === 'recommended'
      ? recommendedTracks
      : catalogTracks;

  function handleAddTrack(track: Track) {
    if (!playlist) return;
    const result = addTrackToPersonalPlaylist(userId, playlist.id, track);
    const displayTitle = cleanMusicTitle(track.title) || track.title;
    if (!result.ok) {
      if (result.status === 'duplicate') {
        onNotify?.(`“${displayTitle}” đã có trong danh sách “${playlist.name}”.`);
      } else if (result.status === 'unsupported') {
        onNotify?.('Bài hát trên máy hiện chưa hỗ trợ lưu vào danh sách phát.');
      } else {
        onNotify?.('Không thể thêm bài hát vào danh sách phát.');
      }
      return;
    }
    onNotify?.(`Đã thêm “${displayTitle}” vào “${playlist.name}”.`);
    onPlaylistUpdated?.();
  }

  return (
    <section
      className={embedded ? 'pl-add-panel is-embedded' : 'pl-add-panel'}
      id="playlist-add-panel"
      aria-labelledby="pl-add-panel-heading"
    >
      <header className="rp-header">
        {!embedded && onBack && (
          <button
            type="button"
            className="rp-back-btn"
            aria-label="Quay lại bảng trước"
            title="Quay lại"
            onClick={onBack}
          >
            <ArrowLeft size={16} aria-hidden="true" />
          </button>
        )}
        <div className="rp-header-text">
          <h2 id="pl-add-panel-heading">Thêm vào danh sách phát</h2>
          {playlist && <p title={playlist.name}>{playlist.name}</p>}
        </div>
        {!embedded && (
          <button
            type="button"
            className="btn-icon sp-queue-close-btn"
            onClick={onClose}
            aria-label="Đóng thêm vào danh sách phát"
            title="Đóng (Esc)"
          >
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </header>

      <div className="rp-add-controls">
        <div className="rp-add-search">
          <Search size={15} aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={searchQuery}
            aria-label="Tìm bài hát cho danh sách của bạn"
            placeholder="Tìm bài hát, nghệ sĩ hoặc dán liên kết YouTube..."
            onChange={(event) => setSearchQuery(event.currentTarget.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="rp-add-clear"
              aria-label="Xóa từ khóa tìm bài"
              onClick={() => {
                setSearchQuery('');
                inputRef.current?.focus();
              }}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </div>

        {!trimmedQuery && (
          <div className="rp-add-chips" role="tablist" aria-label="Nguồn gợi ý bài hát">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'recommended'}
              className={`rp-add-chip${activeTab === 'recommended' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('recommended')}
            >
              Đề xuất
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'catalog'}
              className={`rp-add-chip${activeTab === 'catalog' ? ' is-active' : ''}`}
              onClick={() => setActiveTab('catalog')}
            >
              Danh mục
            </button>
          </div>
        )}
      </div>

      <div className="rp-add-scroll">
        {!playlist ? (
          <p className="rp-add-status">Chọn hoặc tạo một danh sách phát để thêm bài hát.</p>
        ) : visibleTracks.length > 0 ? (
          <ul
            className="rp-add-list"
            aria-label={trimmedQuery ? 'Kết quả tìm kiếm bài hát' : 'Danh sách bài hát gợi ý'}
          >
            {visibleTracks.map((track) => {
              const displayTitle = cleanMusicTitle(track.title) || track.title;
              const { url, isYt } = getCandidateTrackThumb(track);
              const alreadyIn = isTrackInPersonalPlaylist(playlist, track);

              return (
                <li key={track.id} className="rp-add-row">
                  <span className="rp-add-thumb" aria-hidden="true">
                    {url ? (
                      <img src={url} alt="" loading="lazy" className={isYt || url.includes('i.ytimg.com') ? 'is-yt-crop' : undefined} />
                    ) : (
                      <Disc3 size={16} />
                    )}
                  </span>
                  <span className="rp-add-info">
                    <strong>{displayTitle}</strong>
                    <small>{track.artist}</small>
                  </span>
                  {alreadyIn ? (
                    <button
                      type="button"
                      className="rp-add-circle-btn is-added"
                      disabled
                      aria-label={`Đã có ${displayTitle} trong ${playlist.name}`}
                      title="Đã có trong danh sách"
                    >
                      <Check size={15} aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="rp-add-circle-btn"
                      aria-label={`Thêm ${displayTitle} vào ${playlist.name}`}
                      title="Thêm vào danh sách"
                      onClick={() => handleAddTrack(track)}
                    >
                      <Plus size={16} aria-hidden="true" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="rp-add-status">
            {trimmedQuery
              ? (isSearchingOnline
                ? 'Đang tìm kiếm bài hát...'
                : `Chưa tìm thấy bài hát phù hợp cho “${trimmedQuery}”.`)
              : 'Chưa có bài hát gợi ý phù hợp.'}
          </p>
        )}
      </div>
    </section>
  );
}
