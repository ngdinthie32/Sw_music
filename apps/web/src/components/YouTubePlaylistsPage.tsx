// apps/web/src/components/YouTubePlaylistsPage.tsx
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowDown, ArrowUp, ArrowUpRight, ListMusic, Play, Plus, Trash2 } from 'lucide-react';
import type { Track } from '@swmusic/contracts';
import { youtubeWatchUrl, type YouTubeVideo } from '../player/trackSources';
import {
  PERSONAL_PLAYLIST_SELECTION_KEY,
  addTrackToPersonalPlaylist,
  createPersonalPlaylist,
  readPersonalPlaylists,
  savePersonalPlaylists,
  subscribePersonalPlaylists,
  type PlaylistVideoItem,
  type UserPlaylist,
} from '../player/personalPlaylists';
import './youtube-playlists.css';

export type { PlaylistVideoItem, UserPlaylist };

export const readPlaylists = readPersonalPlaylists;
export const savePlaylists = savePersonalPlaylists;
export const createUserPlaylist = createPersonalPlaylist;
export function addTrackToUserPlaylist(playlistId: string, track: Track): boolean {
  return addTrackToPersonalPlaylist(playlistId, track).ok;
}

const selectionKey = PERSONAL_PLAYLIST_SELECTION_KEY;

export interface YouTubePlaylistsPageProps {
  onPlayTracks?: (tracks: Track[], playlistName: string, startIndex?: number, replaceQueue?: boolean) => void;
  onPlayYouTubeVideo?: (video: YouTubeVideo, queue: YouTubeVideo[], queueName: string, replaceQueue?: boolean) => void;
}

export function YouTubePlaylistsPage({ onPlayTracks, onPlayYouTubeVideo }: YouTubePlaylistsPageProps = {}) {
  const [playlists, setPlaylists] = useState<UserPlaylist[]>(readPersonalPlaylists);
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

  useEffect(() => subscribePersonalPlaylists(setPlaylists), []);

  function save(update: (current: UserPlaylist[]) => UserPlaylist[]): boolean {
    setError('');
    setNotice('');
    const next = update(readPersonalPlaylists());
    if (savePersonalPlaylists(next)) {
      setPlaylists(next);
      return true;
    }
    setError('Không lưu được danh sách phát trong trình duyệt này.');
    return false;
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
    return p.videos.map((v) => {
      if (v.provider && v.provider !== 'youtube' && v.stream_url) {
        return {
          id: v.id,
          title: v.title || v.label || 'Bài hát',
          artist: v.artist || 'SW Music',
          album: p.name,
          artwork_url: v.artwork_url ?? null,
          provider: v.provider as Track['provider'],
          source_url: v.source_url ?? '',
          stream_url: v.stream_url,
          streamable: true,
          license_type: v.license_type,
          license_url: v.license_url,
          attribution_text: v.attribution_text,
          analytics_allowed: v.analytics_allowed === true,
          duration_ms: v.duration_ms || 210000,
        };
      }
      return {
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
        duration_ms: v.duration_ms || 210000,
      };
    });
  }

  function playAll(startIndex = 0, replaceQueue = true) {
    if (!playlist || playlist.videos.length === 0) return;
    const tracks = playlistToTracks(playlist);
    if (onPlayTracks) {
      onPlayTracks(tracks, playlist.name, startIndex, replaceQueue);
    } else if (onPlayYouTubeVideo) {
      const videos: YouTubeVideo[] = playlist.videos.map((v) => ({
        id: v.id,
        title: v.title || v.label || 'Bài hát',
        artist: v.artist || 'YouTube',
        artwork_url: v.artwork_url,
      }));
      onPlayYouTubeVideo(videos[startIndex] || videos[0], videos, playlist.name, replaceQueue);
    }
  }

  return (
    <section className="personal-playlists" aria-labelledby="personal-playlists-title">
      <header className="personal-playlists-header">
        <div className="personal-playlists-header-row">
          <div>
            <h1 id="personal-playlists-title">Danh sách đã lưu</h1>
            <p>Tạo và phát các danh sách nhạc yêu thích trực tiếp trong SW Music.</p>
          </div>
          {playlists.length > 0 && (
            <button
              type="button"
              className="btn-primary personal-playlists-new-btn"
              onClick={() => { setIsCreating(true); setError(''); setNotice(''); }}
            >
              <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
              <span>Tạo danh sách mới</span>
            </button>
          )}
        </div>

        {isCreating && (
          <CreatePlaylistDialog
            value={newPlaylistName}
            onChange={setNewPlaylistName}
            onSubmit={handleCreatePlaylist}
            onClose={() => { setIsCreating(false); setNewPlaylistName(''); }}
          />
        )}
      </header>

      {playlists.length === 0 ? (
        <div className="personal-playlists-empty-wrap">
          {error && <p role="alert" className="personal-playlists-error">{error}</p>}
          {notice && <p role="status" className="personal-playlists-notice">{notice}</p>}
          <div className="personal-playlists-empty">
            <span className="personal-playlists-empty-icon" aria-hidden="true">
              <ListMusic size={36} strokeWidth={1.6} />
            </span>
            <h2>Chưa có danh sách nhạc nào</h2>
            <p>Tạo danh sách phát đầu tiên để lưu và nghe lại các bài hát yêu thích ngay trong ứng dụng.</p>
            <button
              type="button"
              className="btn-primary personal-playlists-new-btn"
              onClick={() => { setIsCreating(true); setError(''); setNotice(''); }}
            >
              <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
              <span>Tạo danh sách mới</span>
            </button>
          </div>
        </div>
      ) : (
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
          {playlist && (
            <section aria-labelledby="personal-playlist-title">
              <header className="personal-playlist-heading">
                <div>
                  <h2 id="personal-playlist-title">{playlist.name}</h2>
                  <p>{playlist.videos.length} bài hát</p>
                </div>
                <div className="personal-playlist-header-actions">
                  {playlist.videos.length > 0 && (
                    <button
                      type="button"
                      className="btn-primary personal-playlist-play-btn"
                      onClick={() => playAll(0, true)}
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
                          onClick={() => playAll(index, false)}
                        >
                          <Play size={16} fill="currentColor" />
                        </button>
                        {youtubeWatchUrl(video.id) && (
                          <a
                            href={youtubeWatchUrl(video.id) ?? undefined}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={`Mở liên kết ${index + 1} trên YouTube, mở thẻ mới`}
                          >
                            <ArrowUpRight size={17} aria-hidden="true" />
                          </a>
                        )}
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
                <p>Danh sách này chưa có bài hát nào.</p>
              )}
            </section>
          )}
        </div>
      </div>
      )}
    </section>
  );
}

function CreatePlaylistDialog({
  value,
  onChange,
  onSubmit,
  onClose,
}: {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal?.();
    return () => {
      if (dialog.open) dialog.close?.();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="playlist-create-dialog"
      aria-labelledby="create-playlist-title"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="playlist-create-card">
        <h3 id="create-playlist-title">Tạo danh sách mới</h3>
        <form className="personal-playlist-create-form" onSubmit={onSubmit}>
          <input
            id="new-playlist-input"
            type="text"
            placeholder="Tên danh sách mới..."
            value={value}
            maxLength={80}
            autoFocus
            onChange={(e) => onChange(e.currentTarget.value)}
          />
          <div className="personal-playlist-create-actions">
            <button type="button" className="btn-ghost" onClick={onClose}>Hủy</button>
            <button type="submit" className="btn-primary">Tạo</button>
          </div>
        </form>
      </section>
    </dialog>
  );
}
