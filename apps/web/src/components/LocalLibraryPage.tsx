import {useState} from 'react';
import {ListPlus, Music, Pause, Play, Plus, Trash2} from 'lucide-react';
import type {PlaybackContext} from '@swmusic/contracts';
import {addLocalTracks, listLocalTracks, removeLocalTrack, type LocalTrack} from '../player/localLibrary';

export function LocalLibraryPage({tracks, onChange, activeId, playing, loading, loadError, onTogglePlayback, onPlayTrack, onAddToQueue, onTrackRemoved}: {
  tracks: LocalTrack[];
  onChange: (tracks: LocalTrack[]) => void;
  activeId?: string;
  playing: boolean;
  loading: boolean;
  loadError: string;
  onTogglePlayback: () => void;
  onPlayTrack: (track: LocalTrack, context: PlaybackContext, queue: LocalTrack[]) => void;
  onAddToQueue: (track: LocalTrack, context: PlaybackContext) => void;
  onTrackRemoved: (track: LocalTrack) => void;
}) {
  const [query, setQuery] = useState('');
  const [working, setWorking] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const busy = loading || working;

  const search = query.trim().toLocaleLowerCase('vi');
  const visible = tracks.filter((track) => [track.title, track.artist, track.album].some((field) => field?.toLocaleLowerCase('vi').includes(search)));

  async function importFiles(files: File[]) {
    if (!files.length || busy) return;
    setWorking(true);
    setError('');
    setStatus('');
    try {
      const result = await addLocalTracks(files);
      onChange(await listLocalTracks());
      setStatus(result.added ? `Đã xử lý ${result.added} tệp nhạc.` : '');
      if (result.skipped) setError(`${result.skipped} tệp bị bỏ qua vì trống, sai định dạng hoặc thiếu tệp nhạc trùng tên.`);
    } catch {
      setError('Không lưu được tệp. Kiểm tra dung lượng còn trống của trình duyệt rồi thử lại.');
    } finally {
      setWorking(false);
    }
  }

  async function remove(track: LocalTrack) {
    setWorking(true);
    setError('');
    setStatus('');
    try {
      await removeLocalTrack(track.id);
      onTrackRemoved(track);
      onChange(await listLocalTracks());
      setStatus('Đã xóa bản sao khỏi thư viện SW Music.');
    } catch {
      setError('Không xóa được tệp khỏi thư viện. Hãy thử lại.');
    } finally {
      setWorking(false);
    }
  }

  return (
    <section className="local-library" aria-labelledby="local-library-title"
      onDragOver={(event) => {if (event.dataTransfer.types.includes('Files')) event.preventDefault();}}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        void importFiles(Array.from(event.dataTransfer.files));
      }}>
      <header className="local-library-heading">
        <div>
          <h1 id="local-library-title">Nhạc trên máy</h1>
          <p>Chọn tệp âm thanh bạn có quyền sử dụng. Bản sao lưu trong trình duyệt này.</p>
          <p>Kéo thả tệp nhạc và tệp lời .lrc cùng tên để lưu lời đồng bộ.</p>
        </div>
        <label className="local-import">
          <Plus size={18} aria-hidden="true" /> Thêm tệp nhạc
          <input type="file" aria-label="Thêm tệp nhạc" accept="audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus,.aiff,.m4b,.lrc" multiple disabled={busy} onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = '';
            void importFiles(files);
          }} />
        </label>
      </header>
      <div className="local-library-status">
        {busy && <p role="status">Đang xử lý thư viện…</p>}
        {status && <p role="status">{status}</p>}
        {(error || loadError) && <p role="alert">{error || loadError}</p>}
      </div>
      {tracks.length > 0 && (
        <>
          <label className="local-filter">
            <span>Tìm trong nhạc trên máy</span>
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm bài hát, nghệ sĩ hoặc album" />
          </label>
          {visible.length > 0 ? (
            <ul className="local-track-list">
              {visible.map((track, index) => {
                const current = activeId === track.id;
                const audible = current && playing;
                const Icon = audible ? Pause : Play;
                const context: PlaybackContext = {context_type: 'list', context_id: 'local_library', rank: Math.min(index + 1, 1000)};
                return (
                  <li key={track.id} className="local-track" data-current={current}>
                    <button type="button" className="local-track-play" aria-label={(audible ? 'Tạm dừng ' : 'Phát ') + track.title} onClick={() => current ? onTogglePlayback() : onPlayTrack(track, context, visible)}>
                      <span className="local-track-icon">{track.artwork_url && <img src={track.artwork_url} alt="" />}<Icon size={17} aria-hidden="true" /></span>
                      <span className="local-track-meta"><strong title={track.title}>{track.title}</strong><small>{track.artist}{track.album && ` · ${track.album}`}</small></span>
                    </button>
                    <button className="track-action-btn local-track-remove" type="button" disabled={busy}
                      onClick={() => onAddToQueue(track, context)} aria-label={`Thêm ${track.title} vào hàng đợi`} title="Thêm vào hàng đợi">
                      <ListPlus size={17} aria-hidden="true" />
                    </button>
                    <button className="track-action-btn local-track-remove" type="button" disabled={busy} onClick={() => void remove(track)} aria-label={'Xóa khỏi thư viện: ' + track.title}>
                      <Trash2 size={17} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : <p className="local-empty">Không tìm thấy bài phù hợp.</p>}
        </>
      )}
      {!busy && !tracks.length && !error && !loadError && <p className="local-empty"><Music size={20} aria-hidden="true" /> Thêm tệp nhạc để bắt đầu nghe.</p>}
    </section>
  );
}
