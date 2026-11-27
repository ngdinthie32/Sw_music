import { useEffect, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, AudioLines, Eye, EyeOff } from 'lucide-react';
import { displayNameMaxLength, passwordMaxLength, passwordMinLength } from './accountFields';
import './account.css';

type LoginFields = { email: string; password: string };

export type AuthPageProps = {
  mode: 'login' | 'register';
  user?: { id: string } | null;
  onLogin: (fields: LoginFields) => Promise<void>;
  onRegister: (fields: LoginFields & { displayName: string }) => Promise<void>;
};

function resolveReturnPath(state: unknown): string {
  const raw = (state as { from?: unknown } | null)?.from;
  if (typeof raw !== 'string') return '/';
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/';
  if (raw === '/login' || raw === '/register' || raw.startsWith('/login?') || raw.startsWith('/register?')) {
    return '/';
  }
  return raw;
}

/** Full-screen distraction-free authentication page for /login and /register. */
export function AuthPage({ mode, user, onLogin, onRegister }: AuthPageProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const returnTo = resolveReturnPath(location.state);

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const registering = mode === 'register';
  const actionLabel = registering ? 'Đăng ký' : 'Đăng nhập';

  useEffect(() => {
    setShowPassword(false);
    setError('');
  }, [mode]);

  if (user) {
    return <Navigate to={returnTo} replace />;
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const fields = {
      email: email.trim(),
      password: String(data.get('password') ?? ''),
    };
    const trimmedName = displayName.trim();
    if (registering && !trimmedName) {
      setError('Nhập tên hiển thị để tạo tài khoản.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      if (registering) await onRegister({ ...fields, displayName: trimmedName });
      else await onLogin(fields);
      navigate(returnTo, { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa thực hiện được. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-page" aria-labelledby="auth-page-title">
      <div className="auth-topbar">
        <button type="button" className="auth-back-btn" onClick={() => navigate(returnTo)}>
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Quay lại</span>
        </button>
      </div>

      <div className="auth-stage">
        <div className="auth-card">
          <header className="auth-header">
            <div className="auth-brand">
              <span className="auth-brand-glyph" aria-hidden="true">
                <AudioLines size={18} />
              </span>
              <span>SW Music</span>
            </div>
            <h1 id="auth-page-title" className="auth-title">
              {registering ? 'Tạo tài khoản SW Music' : 'Đăng nhập vào SW Music'}
            </h1>
            <p className="auth-subtitle">
              {registering
                ? 'Lưu danh sách phát cá nhân, bài hát yêu thích và đồng bộ gu nghe.'
                : 'Tiếp tục nghe nhạc, đồng bộ danh sách phát và bài hát yêu thích.'}
            </p>
          </header>

          <form className="auth-form" method="post" key={mode} onSubmit={(event) => { void submit(event); }} aria-busy={busy}>
            {registering && (
              <div className="auth-field">
                <label htmlFor="auth-display-name">Tên hiển thị</label>
                <input
                  id="auth-display-name"
                  name="displayName"
                  type="text"
                  autoComplete="name"
                  enterKeyHint="next"
                  maxLength={displayNameMaxLength}
                  required
                  autoFocus
                  readOnly={busy}
                  value={displayName}
                  onChange={(event) => {
                    setDisplayName(event.currentTarget.value);
                    if (error) setError('');
                  }}
                />
              </div>
            )}

            <div className="auth-field">
              <label htmlFor="auth-email">Email</label>
              <input
                id="auth-email"
                name="email"
                type="email"
                autoComplete="username"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="next"
                maxLength={254}
                required
                autoFocus={!registering}
                readOnly={busy}
                value={email}
                onChange={(event) => {
                  setEmail(event.currentTarget.value);
                  if (error) setError('');
                }}
              />
            </div>

            <div className="auth-field">
              <label htmlFor="auth-password">Mật khẩu</label>
              <div className="auth-password-wrap">
                <input
                  id="auth-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  readOnly={busy}
                  spellCheck={false}
                  autoCapitalize="none"
                  autoComplete={registering ? 'new-password' : 'current-password'}
                  enterKeyHint="done"
                  minLength={registering ? passwordMinLength : undefined}
                  maxLength={passwordMaxLength}
                  aria-describedby={registering ? 'auth-password-hint' : undefined}
                  onChange={() => {
                    if (error) setError('');
                  }}
                />
                <button
                  type="button"
                  className="auth-pw-toggle"
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((shown) => !shown)}
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  disabled={busy}
                >
                  {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                </button>
              </div>
              {registering && <small id="auth-password-hint" className="auth-hint">Dùng ít nhất {passwordMinLength} ký tự.</small>}
            </div>

            <div className="auth-feedback-slot" aria-live="polite">
              {error && <p role="alert" className="account-feedback error">{error}</p>}
            </div>

            <button type="submit" className="btn-primary auth-submit-btn" disabled={busy}>
              {busy ? `${actionLabel}…` : actionLabel}
            </button>
          </form>

          <div className="auth-switch">
            <span>{registering ? 'Đã có tài khoản?' : 'Chưa có tài khoản?'}</span>{' '}
            <Link
              to={registering ? '/login' : '/register'}
              state={{ from: returnTo }}
              className="auth-switch-link"
            >
              {registering ? 'Đăng nhập' : 'Đăng ký ngay'}
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
