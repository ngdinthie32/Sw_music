import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, AudioLines, Eye, EyeOff } from 'lucide-react';
import { accountClient } from '../account/client';
import { displayNameMaxLength, passwordMaxLength, passwordMinLength } from './accountFields';
import './account.css';

type LoginFields = { email: string; password: string };

export type AuthPageProps = {
  mode: 'login' | 'register';
  user?: { id: string } | null;
  registrationInviteRequired?: boolean;
  onLogin: (fields: LoginFields) => Promise<void>;
  onRegister: (fields: LoginFields & { displayName: string; inviteCode?: string }) => Promise<void>;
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
export function AuthPage({
  mode,
  user,
  registrationInviteRequired = false,
  onLogin,
  onRegister,
}: AuthPageProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const returnTo = resolveReturnPath(location.state);
  const urlResetToken = mode === 'login' ? (new URLSearchParams(location.search).get('resetToken')?.trim() ?? '') : '';

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [resetView, setResetView] = useState(() => mode === 'login' && urlResetToken.length > 0);
  const [preferRecoveryCodeInReset, setPreferRecoveryCodeInReset] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [statusNotice, setStatusNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const preserveNoticeRef = useRef(false);

  const registering = mode === 'register';
  const inResetFlow = !registering && (resetView || urlResetToken.length > 0);
  const useTokenReset = inResetFlow && urlResetToken.length > 0 && !preferRecoveryCodeInReset;
  const actionLabel = registering ? 'Đăng ký' : 'Đăng nhập';

  useEffect(() => {
    setShowPassword(false);
    setError('');
    if (preserveNoticeRef.current) {
      preserveNoticeRef.current = false;
    } else {
      setStatusNotice('');
    }
    setPreferRecoveryCodeInReset(false);
    setResetView(mode === 'login' && urlResetToken.length > 0);
  }, [mode, urlResetToken]);

  if (user) {
    return <Navigate to={returnTo} replace />;
  }

  function exitResetFlow(successNotice = '') {
    setShowPassword(false);
    setError('');
    setRecoveryCode('');
    setPreferRecoveryCodeInReset(false);
    setResetView(false);
    if (urlResetToken) {
      if (successNotice) preserveNoticeRef.current = true;
      navigate('/login', { replace: true, state: { from: returnTo } });
    }
    setStatusNotice(successNotice);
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
    const trimmedInvite = inviteCode.trim();
    if (registering && registrationInviteRequired && !trimmedInvite) {
      setError('Nhập mã mời đăng ký để tạo tài khoản.');
      return;
    }

    setBusy(true);
    setError('');
    setStatusNotice('');
    try {
      if (registering) {
        await onRegister({
          ...fields,
          displayName: trimmedName,
          ...(registrationInviteRequired ? { inviteCode: trimmedInvite } : {}),
        });
      } else {
        await onLogin(fields);
      }
      navigate(returnTo, { replace: true });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa thực hiện được. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  }

  async function submitPasswordReset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const data = new FormData(form);
    const newPassword = String(data.get('newPassword') ?? '');

    if (!useTokenReset) {
      if (!email.trim()) {
        setError('Hãy nhập email tài khoản cần đặt lại mật khẩu.');
        return;
      }
      if (!recoveryCode.trim()) {
        setError('Hãy nhập mã khôi phục tài khoản.');
        return;
      }
    }

    setBusy(true);
    setError('');
    setStatusNotice('');
    try {
      const response = await accountClient.confirmPasswordReset(
        useTokenReset
          ? { token: urlResetToken, newPassword }
          : { email: email.trim(), recoveryCode: recoveryCode.trim(), newPassword },
      );
      form.reset();
      exitResetFlow(response.message || 'Đã đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Không thể đặt lại mật khẩu. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRequestResetEmail() {
    if (busy) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Hãy nhập email tài khoản trước khi yêu cầu liên kết đặt lại.');
      return;
    }
    setBusy(true);
    setError('');
    setStatusNotice('');
    try {
      const response = await accountClient.requestPasswordReset({ email: trimmedEmail });
      setStatusNotice(response.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Chưa gửi được yêu cầu đặt lại mật khẩu.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-page" aria-labelledby="auth-page-title">
      <div className="auth-topbar">
        <button
          type="button"
          className="auth-back-btn"
          onClick={() => {
            if (inResetFlow) exitResetFlow();
            else navigate(returnTo);
          }}
        >
          <ArrowLeft size={16} aria-hidden="true" />
          <span>{inResetFlow ? 'Quay lại đăng nhập' : 'Quay lại'}</span>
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
              {inResetFlow
                ? 'Đặt lại mật khẩu'
                : registering
                  ? 'Tạo tài khoản SW Music'
                  : 'Đăng nhập vào SW Music'}
            </h1>
            <p className="auth-subtitle">
              {inResetFlow
                ? useTokenReset
                  ? 'Nhập mật khẩu mới cho tài khoản SW Music của bạn.'
                  : 'Nhập email, mã khôi phục 1 lần và mật khẩu mới để khôi phục quyền truy cập.'
                : registering
                  ? 'Lưu danh sách phát cá nhân, bài hát yêu thích và đồng bộ gu nghe.'
                  : 'Tiếp tục nghe nhạc, đồng bộ danh sách phát và bài hát yêu thích.'}
            </p>
          </header>

          {inResetFlow ? (
            <>
              <form
                className="auth-form"
                method="post"
                key={useTokenReset ? 'reset-token' : 'reset-code'}
                onSubmit={(event) => { void submitPasswordReset(event); }}
                aria-busy={busy}
              >
                {!useTokenReset && (
                  <>
                    <div className="auth-field">
                      <label htmlFor="auth-reset-email">Email</label>
                      <input
                        id="auth-reset-email"
                        name="email"
                        type="email"
                        autoComplete="username"
                        autoCorrect="off"
                        autoCapitalize="none"
                        spellCheck={false}
                        enterKeyHint="next"
                        maxLength={254}
                        required
                        autoFocus
                        readOnly={busy}
                        value={email}
                        onChange={(event) => {
                          setEmail(event.currentTarget.value);
                          if (error) setError('');
                        }}
                      />
                    </div>

                    <div className="auth-field">
                      <label htmlFor="auth-recovery-code">Mã khôi phục</label>
                      <input
                        id="auth-recovery-code"
                        name="recoveryCode"
                        type="text"
                        autoComplete="one-time-code"
                        autoCorrect="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        enterKeyHint="next"
                        maxLength={64}
                        placeholder="XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX"
                        required
                        readOnly={busy}
                        value={recoveryCode}
                        onChange={(event) => {
                          setRecoveryCode(event.currentTarget.value);
                          if (error) setError('');
                        }}
                      />
                    </div>
                  </>
                )}

                <div className="auth-field">
                  <label htmlFor="auth-new-password">Mật khẩu mới</label>
                  <div className="auth-password-wrap">
                    <input
                      id="auth-new-password"
                      name="newPassword"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoFocus={useTokenReset}
                      readOnly={busy}
                      spellCheck={false}
                      autoCapitalize="none"
                      autoComplete="new-password"
                      enterKeyHint="done"
                      minLength={passwordMinLength}
                      maxLength={passwordMaxLength}
                      aria-describedby="auth-reset-password-hint"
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
                  <small id="auth-reset-password-hint" className="auth-hint">
                    Dùng ít nhất {passwordMinLength} ký tự, tránh mật khẩu phổ biến hoặc trùng tên.
                  </small>
                </div>

                <div className="auth-feedback-slot" aria-live="polite">
                  {error ? (
                    <p role="alert" className="account-feedback error">{error}</p>
                  ) : statusNotice ? (
                    <p role="status" className="account-feedback">{statusNotice}</p>
                  ) : null}
                </div>

                <button type="submit" className="btn-primary auth-submit-btn" disabled={busy}>
                  {busy ? 'Đang đặt lại…' : 'Đặt lại mật khẩu'}
                </button>

                {!useTokenReset ? (
                  <button
                    type="button"
                    className="auth-secondary-btn"
                    onClick={() => { void handleRequestResetEmail(); }}
                    disabled={busy}
                  >
                    Gửi liên kết đặt lại qua email
                  </button>
                ) : (
                  <button
                    type="button"
                    className="auth-secondary-btn"
                    onClick={() => {
                      setError('');
                      setStatusNotice('');
                      setPreferRecoveryCodeInReset(true);
                    }}
                    disabled={busy}
                  >
                    Đặt lại bằng mã khôi phục
                  </button>
                )}
              </form>

              <div className="auth-switch">
                <span>Đã nhớ mật khẩu?</span>{' '}
                <button
                  type="button"
                  className="auth-forgot-link"
                  onClick={() => exitResetFlow()}
                  disabled={busy}
                >
                  Đăng nhập lại
                </button>
              </div>
            </>
          ) : (
            <>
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
                  <div className="auth-label-row">
                    <label htmlFor="auth-password">Mật khẩu</label>
                    {!registering && (
                      <button
                        type="button"
                        className="auth-forgot-link"
                        data-testid="auth-forgot-password-btn"
                        onClick={() => {
                          setError('');
                          setStatusNotice('');
                          setShowPassword(false);
                          setResetView(true);
                        }}
                        disabled={busy}
                      >
                        Quên mật khẩu?
                      </button>
                    )}
                  </div>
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
                      enterKeyHint={registering && registrationInviteRequired ? 'next' : 'done'}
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

                {registering && registrationInviteRequired && (
                  <div className="auth-field">
                    <label htmlFor="auth-invite-code">Mã mời đăng ký</label>
                    <input
                      id="auth-invite-code"
                      name="inviteCode"
                      type="text"
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      enterKeyHint="done"
                      maxLength={128}
                      required
                      readOnly={busy}
                      value={inviteCode}
                      onChange={(event) => {
                        setInviteCode(event.currentTarget.value);
                        if (error) setError('');
                      }}
                    />
                  </div>
                )}

                <div className="auth-feedback-slot" aria-live="polite">
                  {error ? (
                    <p role="alert" className="account-feedback error">{error}</p>
                  ) : statusNotice ? (
                    <p role="status" className="account-feedback">{statusNotice}</p>
                  ) : null}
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
            </>
          )}
        </div>
      </div>
    </section>
  );
}
