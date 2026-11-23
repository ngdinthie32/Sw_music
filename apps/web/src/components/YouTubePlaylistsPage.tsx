import {useEffect, useState, type FormEvent} from 'react';
import {ArrowDown, ArrowUp, ArrowUpRight, ListMusic, Trash2} from 'lucide-react';
import {Link} from 'react-router-dom';
import {youtubeWatchUrl} from '../player/trackSources';
import './youtube-playlists.css';

type PlaylistVideo = {id: string; label?: string};
type Playlist = {id: string; name: string; videos: PlaylistVideo[]};

const storageKey = 'swmusic.youtube-playlists.v1';
const selectionKey = 'swmusic.youtube-playlists.selection';

function readPlaylists(): Playlist[] {
  const stored: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? '[]');
  if (!Array.isArray(stored)) return [];

  return stored.flatMap((entry: unknown) => {
    if (typeof entry !== 'object' || !entry) return [];
    const {id, name, videos} = entry as Partial<Playlist>;
    if (typeof id !== 'string' || typeof name !== 'string' || !name.trim() || !Array.isArray(videos)) return [];

    const seen = new Set<string>();
    const validVideos = videos.flatMap((video): PlaylistVideo[] => {
      if (typeof video?.id !== 'string' || !youtubeWatchUrl(video.id) || seen.has(video.id)) return [];
      seen.add(video.id);
      return [{id: video.id, label: typeof video.label === 'string' ? video.label : undefined}];
    });
    return [{id, name, videos: validVideos}];
  });
}

function initialPlaylists(): Playlist[] {
  try {return readPlaylists();} catch {return [];}
}

export function YouTubePlaylistsPage() {
  const [playlists, setPlaylists] = useState(initialPlaylists);
  const [selectedId, setSelectedId] = useState(() => {
    try {return window.sessionStorage.getItem(selectionKey) ?? '';} catch {return '';}
  });
  const [editedName, setEditedName] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const playlist = playlists.find(({id}) => id === selectedId) ?? playlists[0];

  useEffect(() => {
    const refresh = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setPlaylists(initialPlaylists());
    };
    window.addEventListener('storage', refresh);
    return () => window.removeEventListener('storage', refresh);
  }, []);

  function save(update: (current: Playlist[]) => Playlist[]): boolean {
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
    try {window.sessionStorage.setItem(selectionKey, id);} catch { /* Selection still works within this view. */ }
    setSelectedId(id);
    setEditedName(null);
    setConfirmDelete(false);
    setError('');
    setNotice('');
  }

  function editPlaylist(update: (current: Playlist) => Playlist) {
    return playlist && save(current => current.map(item => item.id === playlist.id ? update(item) : item));
  }

  function renamePlaylist(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = editedName?.trim();
    if (!name) {setError('Hãy nhập tên danh sách phát.'); return;}
    if (editPlaylist(item => ({...item, name}))) {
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
      return {...item, videos};
    });
  }

  return (
    <section className="personal-playlists" aria-labelledby="personal-playlists-title">
      <header className="personal-playlists-header">
        <h1 id="personal-playlists-title">Danh sách đã lưu</h1>
        <p>Các liên kết đã lưu trước đây vẫn có thể mở tại nguồn. <Link to="/library">Mở Thư viện audio</Link></p>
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
          {playlist ? <section aria-labelledby="personal-playlist-title">
            <header className="personal-playlist-heading">
              <div>
                <h2 id="personal-playlist-title">{playlist.name}</h2>
                <p>{playlist.videos.length} liên kết</p>
              </div>
              <button type="button" onClick={() => {setConfirmDelete(false); setEditedName(playlist.name);}}>Đổi tên</button>
              <button type="button" aria-label="Xóa danh sách phát" onClick={() => {setEditedName(null); setConfirmDelete(true);}}>
                <Trash2 size={17} aria-hidden="true" />
              </button>
            </header>
            {editedName !== null && <form className="personal-playlist-edit" onSubmit={renamePlaylist}>
              <label htmlFor="personal-playlist-edit">Tên danh sách phát</label>
              <div className="personal-playlists-field-row">
                <input id="personal-playlist-edit" value={editedName} maxLength={80}
                  onChange={event => setEditedName(event.currentTarget.value)} />
                <button type="submit">Lưu tên</button>
                <button type="button" onClick={() => setEditedName(null)}>Hủy</button>
              </div>
            </form>}
            {confirmDelete && <div className="personal-playlist-confirm">
              <p>Xóa danh sách “{playlist.name}” khỏi trình duyệt này?</p>
              <button type="button" onClick={() => {
                if (save(current => current.filter(item => item.id !== playlist.id))) {
                  select('');
                  setNotice('Đã xóa danh sách phát.');
                }
              }}>Xóa danh sách</button>
              <button type="button" onClick={() => setConfirmDelete(false)}>Hủy</button>
            </div>}
            {playlist.videos.length ? <ol className="personal-playlist-videos">
              {playlist.videos.map((video, index) => <li key={video.id}>
                <span className="personal-playlist-position" aria-hidden="true">{index + 1}</span>
                <span className="personal-playlist-art" aria-hidden="true"><ListMusic size={20} /></span>
                <div className="personal-playlist-source">
                  <strong>{video.label ?? 'Liên kết YouTube'}</strong>
                  <small>Cần bản audio để phát trong SW Music</small>
                </div>
                <div className="personal-playlist-video-actions">
                  <a href={youtubeWatchUrl(video.id) ?? undefined} target="_blank" rel="noopener noreferrer"
                    aria-label={`Mở liên kết ${index + 1} trên YouTube, mở thẻ mới`}><ArrowUpRight size={17} aria-hidden="true" /></a>
                  <button type="button" disabled={index === 0} aria-label={`Đưa liên kết ${index + 1} lên`}
                    onClick={() => moveVideo(video.id, -1)}><ArrowUp size={17} aria-hidden="true" /></button>
                  <button type="button" disabled={index === playlist.videos.length - 1} aria-label={`Đưa liên kết ${index + 1} xuống`}
                    onClick={() => moveVideo(video.id, 1)}><ArrowDown size={17} aria-hidden="true" /></button>
                  <button type="button" aria-label={`Xóa liên kết ${index + 1}`}
                    onClick={() => editPlaylist(item => ({...item, videos: item.videos.filter(entry => entry.id !== video.id)}))}>
                    <Trash2 size={17} aria-hidden="true" />
                  </button>
                </div>
              </li>)}
            </ol> : <p>Danh sách này chưa có liên kết.</p>}
          </section> : <p>Bạn chưa có danh sách liên kết đã lưu.</p>}
        </div>
      </div>
    </section>
  );
}
