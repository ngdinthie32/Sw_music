import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Trash2, X } from 'lucide-react';
import type { UserPlaylist } from '../player/personalPlaylists';
import { PlaylistCoverArtwork } from './PlaylistArtwork';

export interface PlaylistEditDialogProps {
  playlist: UserPlaylist;
  onSave: (details: { name: string; description: string }) => boolean;
  onClose: () => void;
  onDelete?: () => void;
}

export function PlaylistEditDialog({ playlist, onSave, onClose, onDelete }: PlaylistEditDialogProps) {
  const [name, setName] = useState(playlist.name);
  const [description, setDescription] = useState(playlist.description ?? '');
  const [error, setError] = useState('');
  const nameInputRef = useRef<HTMLInputElement>(null);
  const pointerOnBackdropRef = useRef(false);
  const trimmedName = name.trim();
  const isDirty = trimmedName !== playlist.name.trim() || description.trim() !== (playlist.description ?? '').trim();

  useEffect(() => {
    setName(playlist.name);
    setDescription(playlist.description ?? '');
    setError('');
  }, [playlist.id, playlist.name, playlist.description]);

  useEffect(() => {
    const input = nameInputRef.current;
    if (!input) return;
    input.focus({ preventScroll: true });
    if (typeof input.select === 'function') input.select();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  function commitSave() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Vui lòng nhập tên danh sách phát.');
      nameInputRef.current?.focus({ preventScroll: true });
      return;
    }
    if (onSave({ name: trimmed, description: description.trim() })) {
      onClose();
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    commitSave();
  }

  function handleNameKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229) {
      event.preventDefault();
      commitSave();
    }
  }

  return (
    <div
      className="pl-edit-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pl-edit-dialog-title"
      onPointerDown={(event) => {
        pointerOnBackdropRef.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        const startedHere = pointerOnBackdropRef.current;
        pointerOnBackdropRef.current = false;
        if (startedHere && event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="pl-edit-card">
        <div className="pl-edit-grab" aria-hidden="true" />
        <header className="pl-edit-header">
          <button
            type="button"
            className="pl-edit-cancel-btn"
            onClick={onClose}
          >
            Hủy
          </button>
          <h2 id="pl-edit-dialog-title">
            <span className="pl-edit-title-desktop">Sửa thông tin chi tiết</span>
            <span className="pl-edit-title-mobile">Tên và thông tin chi tiết</span>
          </h2>
          <button
            type="button"
            className="pl-edit-mobile-save-btn"
            data-dirty={isDirty ? 'true' : undefined}
            disabled={!trimmedName}
            onClick={commitSave}
          >
            Lưu
          </button>
          <button
            type="button"
            className="pl-edit-close-btn"
            aria-label="Đóng"
            title="Đóng (Esc)"
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <form className="pl-edit-form" noValidate onSubmit={handleSubmit}>
          <div className="pl-edit-body">
            <div className="pl-edit-artwork" aria-hidden="true">
              <PlaylistCoverArtwork videos={playlist.videos} variant="hero" />
            </div>

            <div className="pl-edit-fields">
              <label className="pl-edit-field">
                <span className="pl-edit-label">Tên</span>
                <input
                  ref={nameInputRef}
                  type="text"
                  className="pl-edit-input"
                  aria-label="Tên danh sách phát"
                  maxLength={80}
                  required
                  value={name}
                  placeholder="Ví dụ: Nhạc chill đêm khuya"
                  onChange={(event) => {
                    setName(event.currentTarget.value);
                    if (error) setError('');
                  }}
                  onKeyDown={handleNameKeyDown}
                />
              </label>

              <label className="pl-edit-field pl-edit-field-desc">
                <span className="pl-edit-label">Mô tả tùy chọn</span>
                <textarea
                  className="pl-edit-textarea"
                  aria-label="Mô tả danh sách phát"
                  maxLength={240}
                  value={description}
                  placeholder="Thêm phần mô tả không bắt buộc"
                  onChange={(event) => setDescription(event.currentTarget.value)}
                />
              </label>
            </div>
          </div>

          {error && <p className="pl-edit-error" role="alert">{error}</p>}

          <footer className="pl-edit-footer">
            <button type="submit" className="pl-edit-save-btn">
              Lưu
            </button>
          </footer>

          {onDelete && (
            <div className="pl-edit-danger-row">
              <button
                type="button"
                className="pl-edit-delete-btn"
                onClick={() => {
                  onClose();
                  onDelete();
                }}
              >
                <Trash2 size={18} aria-hidden="true" />
                <span>Xóa danh sách phát</span>
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
