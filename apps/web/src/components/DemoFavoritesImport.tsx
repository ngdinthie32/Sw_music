import {useState, type FormEvent} from 'react';
import type {Track} from '@swmusic/contracts';

export function DemoFavoritesImport({onImport}: {onImport: (tracks: Track[]) => Promise<void>}) {
  const [name, setName] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !name.trim()) return;
    setPending(true);
    setFailed(false);
    setMessage('');
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(`swmusic.demo-favorites.${name.trim().toLocaleLowerCase('vi')}`) ?? '[]');
      const tracks: Track[] = Array.isArray(stored) ? stored.filter((track) => track?.streamable === true &&
        typeof track.id === 'string' && typeof track.title === 'string' && track.provider !== 'local') : [];
      if (!tracks.length) {
        setMessage('Không tìm thấy bài đã lưu cho biệt danh này.');
        return;
      }
      await onImport(tracks);
      setMessage('Đã cập nhật danh sách Yêu thích của tài khoản.');
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof Error ? error.message : 'Chưa nhập được danh sách. Vui lòng thử lại.');
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="account-section" aria-labelledby="account-demo-import-title">
      <h2 id="account-demo-import-title">Yêu thích từ hồ sơ thử</h2>
      <details className="account-demo-import">
        <summary>Nhập bài yêu thích</summary>
        <p>Dùng biệt danh cũ trên trình duyệt này để chép bài đã lưu vào tài khoản.</p>
        <form className="account-form" onSubmit={submit} aria-busy={pending}>
          <label className="account-field"><span>Biệt danh cũ</span>
            <input value={name} onChange={(event) => setName(event.currentTarget.value)} autoComplete="off" maxLength={48} required readOnly={pending} />
          </label>
          <button type="submit" className="account-secondary" disabled={pending || !name.trim()}>{pending ? 'Đang nhập…' : 'Nhập bài'}</button>
        </form>
        {message && <p className={`account-feedback${failed ? ' error' : ''}`} role={failed ? 'alert' : 'status'}>{message}</p>}
      </details>
    </section>
  );
}
