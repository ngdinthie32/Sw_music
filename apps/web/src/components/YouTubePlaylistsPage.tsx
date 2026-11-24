// apps/web/src/components/YouTubePlaylistsPage.tsx
import { useEffect, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, ArrowUpRight, ListMusic, Play, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Track } from '@swmusic/contracts';
import { youtubeWatchUrl, type YouTubeVideo } from '../player/trackSources';
import './youtube-playlists.css';

export interface PlaylistVideoItem {
  id: string;
  label?: string;
  title?: string;
  artist?: string;
  artwork_url?: string;
  provider?: string;
  youtube_id?: string;
  duration_ms?: number;
}

export interface UserPlaylist {
  id: string;
  name: string;
  videos: PlaylistVideoItem[];
}

const storageKey = 'swmusic.youtube-playlists.v1';
const selectionKey = 'swmusic.youtube-playlists.selection';

export function readPlaylists(): UserPlaylist[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? '[]');
    if (!Array.isArray(stored)) return [];

    return stored.flatMap((entry: unknown) => {
      if (typeof entry !== 'object' || !entry) return [];
      const { id, name, videos } = entry as Partial<UserPlaylist>;
      if (typeof id !== 'string' || typeof name !== 'string' || !name.trim() || !Array.isArray(videos)) return [];

      const seen = new Set<string>();
      const validVideos = videos.flatMap((video): PlaylistVideoItem[] => {
        if (typeof video?.id !== 'string' || !youtubeWatchUrl(video.id) || seen.has(video.id)) return [];
        seen.add(video.id);
        return [{
          id: video.id,
          label: typeof video.label === 'string' ? video.label : undefined,
          title: typeof video.title === 'string' ? video.title : (typeof video.label === 'string' ? video.label : undefined),
          artist: typeof video.artist === 'string' ? video.artist : undefined,
          artwork_url: typeof video.artwork_url === 'string' ? video.artwork_url : `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`,
          provider: typeof video.provider === 'string' ? video.provider : 'youtube',
          youtube_id: typeof video.youtube_id === 'string' ? video.youtube_id : video.id,
          duration_ms: typeof video.duration_ms === 'number' ? video.duration_ms : 210000
        }];
      });
      return [{ id, name, videos: validVideos }];
    });
  } catch {
    return [];
  }
}

export function savePlaylists(playlists: UserPlaylist[]): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(playlists));
    return true;
  } catch {
    return false;
  }
}

export function addTrackToUserPlaylist(playlistId: string, track: Track): boolean {
  const current = readPlaylists();
  const target = current.find((p) => p.id === playlistId);
  if (!target) return false;
  const ytId = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : track.id);
  if (!ytId || target.videos.some((v) => v.id === ytId)) return false;

  target.videos.push({
    id: ytId,
    label: track.title,
    title: track.title,
    artist: track.artist,
    artwork_url: track.artwork_url || `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
    provider: track.provider || 'youtube',
    youtube_id: ytId,
    duration_ms: track.duration_ms || 210000
  });

  return savePlaylists(current);
}

export function createUserPlaylist(name: string): UserPlaylist | null {
  const trimmed = name.trim();
  if (!trimmed) return null;
  const current = readPlaylists();
  const newPl: UserPlaylist = {
    id: `pl_${Date.now()}`,
    name: trimmed,
    videos: []
  };
  current.push(newPl);
  if (savePlaylists(current)) {
    return newPl;
  }
  return null;
}

export interface YouTubePlaylistsPageProps {
  onPlayTracks?: (tracks: Track[], playlistName: string, startIndex?: number) => void;
  onPlayYouTubeVideo?: (video: YouTubeVideo, queue: YouTubeVideo[], queueName: string) => void;
}

export function YouTubePlaylistsPage({ onPlayTracks, onPlayYouTubeVideo }: YouTubePlaylistsPageProps = {}) {
  const [playlists, setPlaylists] = useState<UserPlaylist[]>(readPlaylists);
  const [selectedId, setSelectedId] = useState(() => {
    try { return window.sessionStorage.getItem(selectionKey) ?? ''; } catch { return ''; }
  });
  const [editedName, setEditedName] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const playlist = playlists.find(({ id }) => id === selectedId) ?? playlists[0];

  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setPlaylists(readPlaylists());
    };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);

  function save(update: (current: UserPlaylist[]) => UserPlaylist[]): boolean {
    setError('');
    setNotice('');
    try {
      const next = update(readPlaylists());
      window.localStorage.setItem(storageKey, JSON.stringify(next));
      setPlaylists(next);
      return true;
    } catch {
      setError('Không lưu được danh sách phát trong trình duyệt này.');
      return false;
    }
  }

  function select(id: string) {
    try { window.sessionStorage.setItem(selectionKey, id); } catch { /* Selection still works within this view. */ }
    setSelectedId(id);
    setEditedName(null);
    setConfirmDelete(false);
    setError('');
    setNotice('');
  }

  function editPlaylist(update: (current: UserPlaylist) => UserPlaylist) {
    return playlist && save(current => current.map(item => item.id === playlist.id ? update(item) : item));
  }

  function handleCreatePlaylist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newPlaylistName.trim();
    if (!name) { setError('Hãy nhập tên danh sách phát mới.'); return; }
    const created = createUserPlaylist(name);
    if (created) {
      setPlaylists(readPlaylists());
      select(created.id);
      setIsCreating(false);
      setNewPlaylistName('');
      setNotice(`Đã tạo danh sách phát “${name}”.`);
    } else {
      setError('Không thể tạo danh sách phát.');
    }
  }

  function renamePlaylist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = editedName?.trim();
    if (!name) { setError('Hãy nhập tên danh sách phát.'); return; }
    if (editPlaylist(item => ({ ...item, name }))) {
      setEditedName(null);
      setNotice('Đã đổi tên danh sách phát.');
    }
  }

  function moveVideo(id: string, direction: -1 | 1) {
    editPlaylist(item => {
      const position = item.videos.findIndex(video => video.id === id);
      const destination = position + direction;
      if (position < 0 || destination < 0 || destination >= item.videos.length) return item;
      const videos = [...item.videos];
      [videos[position], videos[destination]] = [videos[destination], videos[position]];
      return { ...item, videos };
    });
  }

  function playlistToTracks(p: UserPlaylist): Track[] {
    return p.videos.map((v) => ({
      id: `yt-${v.id}`,
      title: v.title || v.label || 'Bài hát',
      artist: v.artist || 'YouTube',
      album: p.name,
      artwork_url: v.artwork_url || `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg`,
      provider: 'youtube',
      youtube_id: v.id,
      source_url: `https://www.youtube.com/watch?v=${v.id}`,
      streamable: true,
      analytics_allowed: false,
      duration_ms: v.duration_ms || 210000
    }));
  }

  function playAll(startIndex = 0) {
    if (!playlist || playlist.videos.length === 0) return;
    const tracks = playlistToTracks(playlist);
    if (onPlayTracks) {
      onPlayTracks(tracks, playlist.name, startIndex);
    } else if (onPlayYouTubeVideo) {
      const videos: YouTubeVideo[] = playlist.videos.map((v) => ({
        id: v.id,
        title: v.title || v.label || 'Bài hát',
        artist: v.artist || 'YouTube'
      }));
      onPlayYouTubeVideo(videos[startIndex] || videos[0], videos, playlist.name);
    }
  }

  return (
    <section className="personal-playlists" aria-labelledby="personal-playlists-title">
      <header className="personal-playlists-header">
        <div className="personal-playlists-header-row">
          <div>
            <h1 id="personal-playlists-title">Danh sách đã lưu</h1>
            <p>Các liên kết đã lưu trước đây vẫn có thể mở tại nguồn. <Link to="/library">Mở Thư viện audio</Link></p>
          </div>
          <button
            type="button"
            className="btn-primary personal-playlists-new-btn"
            onClick={() => { setIsCreating(true); setError(''); setNotice(''); }}
          >
            <Plus size={16} strokeWidth={2.2} />
            <span>Tạo danh sách mới</span>
          </button>
        </div>

        {isCreating && (
          <form className="personal-playlist-create-form" onSubmit={handleCreatePlaylist}>
            <input
              id="new-playlist-input"
              type="text"
              placeholder="Tên danh sách mới..."
              value={newPlaylistName}
              maxLength={80}
              autoFocus
              onChange={(e) => setNewPlaylistName(e.currentTarget.value)}
            />
            <button type="submit" className="btn-primary">Tạo</button>
            <button type="button" className="btn-ghost" onClick={() => { setIsCreating(false); setNewPlaylistName(''); }}>Hủy</button>
          </form>
        )}
      </header>

      <div className="personal-playlists-layout">
        <aside className="personal-playlists-list" aria-label="Danh sách của bạn">
          <ul>
            {playlists.map(item => <li key={item.id}>
              <button type="button" aria-current={item.id === playlist?.id ? 'true' : undefined} onClick={() => select(item.id)}>
                <ListMusic size={18} aria-hidden="true" />
                <span>{item.name}</span>
                <small>{item.videos.length}</small>
              </button>
            </li>)}
          </ul>
        </aside>

        <div className="personal-playlists-detail">
          {error && <p role="alert" className="personal-playlists-error">{error}</p>}
          {notice && <p role="status" className="personal-playlists-notice">{notice}</p>}
          {playlist ? (
            <section aria-labelledby="personal-playlist-title">
              <header className="personal-playlist-heading">
                <div>
                  <h2 id="personal-playlist-title">{playlist.name}</h2>
                  <p>{playlist.videos.length} liên kết</p>
                </div>
                <div className="personal-playlist-header-actions">
                  {playlist.videos.length > 0 && (
                    <button
                      type="button"
                      className="btn-primary personal-playlist-play-btn"
                      onClick={() => playAll(0)}
                    >
                      <Play size={16} fill="currentColor" />
                      <span>Phát tất cả</span>
                    </button>
                  )}
                  <button type="button" className="btn-secondary" onClick={() => { setConfirmDelete(false); setEditedName(playlist.name); }}>
                    Đổi tên
                  </button>
                  <button type="button" className="btn-icon" aria-label="Xóa danh sách phát" onClick={() => { setEditedName(null); setConfirmDelete(true); }}>
                    <Trash2 size={17} aria-hidden="true" />
                  </button>
                </div>
              </header>

              {editedName !== null && (
                <form className="personal-playlist-edit" onSubmit={renamePlaylist}>
                  <label htmlFor="personal-playlist-edit">Tên danh sách phát</label>
                  <div className="personal-playlists-field-row">
                    <input
                      id="personal-playlist-edit"
                      value={editedName}
                      maxLength={80}
                      onChange={event => setEditedName(event.currentTarget.value)}
                    />
                    <button type="submit">Lưu tên</button>
                    <button type="button" onClick={() => setEditedName(null)}>Hủy</button>
                  </div>
                </form>
              )}

              {confirmDelete && (
                <div className="personal-playlist-confirm">
                  <p>Xóa danh sách “{playlist.name}” khỏi trình duyệt này?</p>
                  <button type="button" onClick={() => {
                    if (save(current => current.filter(item => item.id !== playlist.id))) {
                      select('');
                      setNotice('Đã xóa danh sách phát.');
                    }
                  }}>Xóa danh sách</button>
                  <button type="button" onClick={() => setConfirmDelete(false)}>Hủy</button>
                </div>
              )}

              {playlist.videos.length ? (
                <ol className="personal-playlist-videos">
                  {playlist.videos.map((video, index) => (
                    <li key={video.id}>
                      <span className="personal-playlist-position" aria-hidden="true">{index + 1}</span>
                      <span className="personal-playlist-art" aria-hidden="true">
                        {video.artwork_url ? (
                          <img src={video.artwork_url} alt="" loading="lazy" />
                        ) : (
                          <ListMusic size={20} />
                        )}
                      </span>
                      <div className="personal-playlist-source">
                        <strong>{video.title || video.label || 'Liên kết YouTube'}</strong>
                        <small>{video.artist || 'Phát trực tiếp trong app'}</small>
                      </div>
                      <div className="personal-playlist-video-actions">
                        <button
                          type="button"
                          className="btn-icon personal-playlist-item-play"
                          aria-label={`Phát bài ${index + 1}`}
                          onClick={() => playAll(index)}
                        >
                          <Play size={16} fill="currentColor" />
                        </button>
                        <a
                          href={youtubeWatchUrl(video.id) ?? undefined}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Mở liên kết ${index + 1} trên YouTube, mở thẻ mới`}
                        >
                          <ArrowUpRight size={17} aria-hidden="true" />
                        </a>
                        <button
                          type="button"
                          disabled={index === 0}
                          aria-label={`Đưa liên kết ${index + 1} lên`}
                          onClick={() => moveVideo(video.id, -1)}
                        >
                          <ArrowUp size={17} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          disabled={index === playlist.videos.length - 1}
                          aria-label={`Đưa liên kết ${index + 1} xuống`}
                          onClick={() => moveVideo(video.id, 1)}
                        >
                          <ArrowDown size={17} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Xóa liên kết ${index + 1}`}
                          onClick={() => editPlaylist(item => ({
                            ...item,
                            videos: item.videos.filter(entry => entry.id !== video.id)
                          }))}
                        >
                          <Trash2 size={17} aria-hidden="true" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ol>
              ) : (
                <p>Danh sách này chưa có liên kết.</p>
              )}
            </section>
          ) : (
            <p>Bạn chưa có danh sách liên kết đã lưu.</p>
          )}
        </div>
      </div>
    </section>
  );
}
