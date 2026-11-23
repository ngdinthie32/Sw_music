import {useEffect, useRef, useState, type FormEvent} from 'react';
import {Eye, EyeOff, X} from 'lucide-react';
import {passwordMaxLength, passwordMinLength, displayNameMaxLength} from './accountFields';
import './account.css';

type LoginFields = {email: string; password: string};

type AuthModalProps = {
  isOpen: boolean;
  onClose: () => void;
  onLogin: (fields: LoginFields) => Promise<void>;
  onRegister: (fields: LoginFields & {displayName: string}) => Promise<void>;
};

export function AuthModal({isOpen, ...props}: AuthModalProps) {
  return isOpen ? <AuthDialog {...props} /> : null;
}

function AuthDialog({onClose, onLogin, onRegister}: Omit<AuthModalProps, 'isOpen'>) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const registering = mode === 'register';
  const actionLabel = registering ? 'Đăng ký' : 'Đăng nhập';

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({preventScroll: true});
      else document.querySelector<HTMLElement>('[data-account-trigger]')?.focus({preventScroll: true});
    };
  }, []);

  function changeMode(next: 'login' | 'register') {
    setMode(next);
    setShowPassword(false);
    setError('');
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const fields = {email: email.trim(), password: String(data.get('password') ?? '')};
    const displayName = String(data.get('displayName') ?? '').trim();
    if (registering && !displayName) {
      setError('Nhập tên hiển thị để tạo tài khoản.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      if (registering) await onRegister({...fields, displayName});
      else await onLogin(fields);
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa thực hiện được. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialogRef} className="account-dialog" aria-labelledby="auth-modal-title" onCancel={(event) => {
      event.preventDefault();
      onClose();
    }} onClick={(event) => {if (event.target === event.currentTarget) onClose();}}>
      <section className="account-dialog-card">
        <button type="button" className="account-icon-button account-dialog-close" onClick={onClose} aria-label="Đóng cửa sổ tài khoản">
          <X size={20} aria-hidden="true" />
        </button>
        <h2 id="auth-modal-title">Tài khoản SW Music</h2>
        <div className="account-mode" role="group" aria-label="Chọn thao tác tài khoản">
          <button type="button" aria-pressed={!registering} disabled={busy} onClick={() => changeMode('login')}>Đăng nhập</button>
          <button type="button" aria-pressed={registering} disabled={busy} onClick={() => changeMode('register')}>Đăng ký</button>
        </div>
        <form className="account-form" key={mode} onSubmit={(event) => {void submit(event);}} aria-busy={busy}>
          {registering && (
            <label className="account-field">
              <span>Tên hiển thị</span>
              <input name="displayName" autoComplete="nickname" maxLength={displayNameMaxLength} required readOnly={busy} />
            </label>
          )}
          <label className="account-field">
            <span>Email</span>
            <input name="email" type="email" autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={254}
              required autoFocus readOnly={busy} value={email} onChange={(event) => setEmail(event.currentTarget.value)} />
          </label>
          <div className="account-field">
            <label htmlFor="auth-password">Mật khẩu</label>
            <div className="account-password-field">
              <input id="auth-password" name="password" type={showPassword ? 'text' : 'password'} required readOnly={busy}
                spellCheck={false} autoCapitalize="none" autoComplete={registering ? 'new-password' : 'current-password'}
                minLength={registering ? passwordMinLength : undefined} maxLength={passwordMaxLength}
                aria-describedby={registering ? 'auth-password-hint' : undefined} />
              <button type="button" className="account-icon-button" onClick={() => setShowPassword((shown) => !shown)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} disabled={busy}>
                {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
              </button>
            </div>
            {registering && <small id="auth-password-hint">Dùng ít nhất {passwordMinLength} ký tự.</small>}
          </div>
          {error && <p role="alert" className="account-feedback error">{error}</p>}
          <button type="submit" className="account-primary" disabled={busy}>{busy ? `${actionLabel}…` : actionLabel}</button>
        </form>
      </section>
    </dialog>
  );
}
