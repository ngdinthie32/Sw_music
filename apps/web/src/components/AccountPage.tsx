import {useState, type FormEvent, type ReactNode} from 'react';
import {Check, Copy, KeyRound, LogOut, Trash2} from 'lucide-react';
import {accountClient} from '../account/client';
import {displayNameMaxLength, passwordMaxLength, passwordMinLength} from './accountFields';
import './account.css';

type AccountUser = {id: string; email: string; displayName: string};

type AccountPageProps = {
  user: AccountUser;
  onUpdateProfile: (fields: {displayName: string}) => Promise<void>;
  onChangePassword: (fields: {currentPassword: string; newPassword: string}) => Promise<void>;
  onRegenerateRecoveryCodes?: (currentPassword: string) => Promise<string[]>;
  onDeleteTelemetry: () => Promise<void>;
  onLogout: () => Promise<void>;
  children?: ReactNode;
};

type AccountAction = 'profile' | 'password' | 'recovery' | 'logout' | 'telemetry';

export function AccountPage({
  user,
  onUpdateProfile,
  onChangePassword,
  onRegenerateRecoveryCodes,
  onDeleteTelemetry,
  onLogout,
  children,
}: AccountPageProps) {
  const [pending, setPending] = useState<AccountAction | null>(null);
  const [feedback, setFeedback] = useState<{action: AccountAction; text: string; error: boolean} | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [copiedCodes, setCopiedCodes] = useState(false);
  const busy = pending !== null;

  async function perform(action: AccountAction, run: () => Promise<void>, success: string) {
    if (busy) return;
    setFeedback(null);
    setPending(action);
    try {
      await run();
      if (success) setFeedback({action, text: success, error: false});
    } catch (cause) {
      setFeedback({action, text: cause instanceof Error ? cause.message : 'Chưa thực hiện được. Vui lòng thử lại.', error: true});
    } finally {
      setPending(null);
    }
  }

  function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const displayName = String(new FormData(event.currentTarget).get('displayName') ?? '').trim();
    if (!displayName) {
      setFeedback({action: 'profile', text: 'Tên hiển thị không được để trống.', error: true});
      return;
    }
    if (displayName === user.displayName) {
      setFeedback({action: 'profile', text: 'Tên hiển thị hiện tại đã được lưu.', error: false});
      return;
    }
    void perform('profile', () => onUpdateProfile({displayName}), 'Đã lưu tên hiển thị.');
  }

  function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const currentPassword = String(data.get('currentPassword') ?? '');
    const newPassword = String(data.get('newPassword') ?? '');
    if (newPassword !== data.get('confirmPassword')) {
      setFeedback({action: 'password', text: 'Mật khẩu mới và phần xác nhận chưa khớp.', error: true});
      form.querySelector<HTMLInputElement>('[name="confirmPassword"]')?.focus();
      return;
    }
    void perform('password', async () => {
      await onChangePassword({currentPassword, newPassword});
      form.reset();
    }, 'Đã đổi mật khẩu.');
  }

  function submitRecoveryCodes(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const currentPassword = String(new FormData(form).get('recoveryCurrentPassword') ?? '');
    if (!currentPassword) {
      setFeedback({action: 'recovery', text: 'Hãy nhập mật khẩu hiện tại để tạo mã khôi phục.', error: true});
      return;
    }
    void perform('recovery', async () => {
      const codes = onRegenerateRecoveryCodes
        ? await onRegenerateRecoveryCodes(currentPassword)
        : (await accountClient.regenerateRecoveryCodes(user.id, {currentPassword})).recoveryCodes;
      setRecoveryCodes(codes);
      setCopiedCodes(false);
      form.reset();
    }, 'Đã tạo bộ 8 mã khôi phục mới.');
  }

  async function copyRecoveryCodes() {
    if (!recoveryCodes?.length) return;
    try {
      await navigator.clipboard?.writeText(recoveryCodes.join('\n'));
      setCopiedCodes(true);
      setFeedback({action: 'recovery', text: 'Đã sao chép 8 mã khôi phục vào bộ nhớ tạm.', error: false});
    } catch {
      setFeedback({action: 'recovery', text: 'Không thể tự động sao chép. Hãy bôi đen và sao chép thủ công.', error: true});
    }
  }

  const message = (action: AccountAction) => feedback?.action === action && (
    <p className={`account-feedback${feedback.error ? ' error' : ''}`} role={feedback.error ? 'alert' : 'status'}>{feedback.text}</p>
  );

  return (
    <div className="account-page">
      <header className="account-page-header"><h1>Tài khoản</h1></header>
      <section className="account-section" aria-labelledby="account-profile-heading">
        <h2 id="account-profile-heading">Hồ sơ</h2>
        <form className="account-form" onSubmit={submitProfile} aria-busy={pending === 'profile'}>
          <label className="account-field">
            <span>Tên hiển thị</span>
            <input key={user.displayName} name="displayName" autoComplete="nickname" defaultValue={user.displayName}
              maxLength={displayNameMaxLength} required readOnly={busy} />
          </label>
          <dl className="account-email"><dt>Email đăng nhập</dt><dd>{user.email}</dd></dl>
          {message('profile')}
          <button type="submit" className="account-primary" disabled={busy}>{pending === 'profile' ? 'Đang lưu…' : 'Lưu tên hiển thị'}</button>
        </form>
      </section>
      <section className="account-section" aria-labelledby="account-password-heading">
        <h2 id="account-password-heading">Đổi mật khẩu</h2>
        <form className="account-form" onSubmit={submitPassword} aria-busy={pending === 'password'}>
          <input name="email" type="email" autoComplete="username" value={user.email} readOnly hidden />
          <label className="account-field">
            <span>Mật khẩu hiện tại</span>
            <input name="currentPassword" type="password" autoComplete="current-password" maxLength={passwordMaxLength} required readOnly={busy} />
          </label>
          <label className="account-field">
            <span>Mật khẩu mới</span>
            <input name="newPassword" type="password" autoComplete="new-password" minLength={passwordMinLength} maxLength={passwordMaxLength}
              aria-describedby="account-password-hint" required readOnly={busy} />
            <small id="account-password-hint">Dùng ít nhất {passwordMinLength} ký tự.</small>
          </label>
          <label className="account-field">
            <span>Nhập lại mật khẩu mới</span>
            <input name="confirmPassword" type="password" autoComplete="new-password" minLength={passwordMinLength} maxLength={passwordMaxLength}
              required readOnly={busy} />
          </label>
          {message('password')}
          <button type="submit" className="account-primary" disabled={busy}>{pending === 'password' ? 'Đang đổi…' : 'Đổi mật khẩu'}</button>
        </form>
      </section>
      <section className="account-section" aria-labelledby="account-recovery-heading">
        <h2 id="account-recovery-heading">Mã khôi phục tài khoản</h2>
        <div className="account-form">
          <p className="account-section-note">
            Tạo bộ 8 mã khôi phục 1 lần để đặt lại mật khẩu khi quên. Tạo bộ mã mới sẽ xóa hiệu lực của toàn bộ mã khôi phục trước đó.
          </p>
          <form className="account-form" onSubmit={submitRecoveryCodes} aria-busy={pending === 'recovery'}>
            <input name="email" type="email" autoComplete="username" value={user.email} readOnly hidden />
            <label className="account-field">
              <span>Mật khẩu hiện tại</span>
              <input
                name="recoveryCurrentPassword"
                type="password"
                autoComplete="current-password"
                maxLength={passwordMaxLength}
                required
                readOnly={busy}
              />
            </label>
            {message('recovery')}
            <button type="submit" className="account-primary" disabled={busy}>
              <KeyRound size={16} aria-hidden="true" />{' '}
              {pending === 'recovery' ? 'Đang tạo mã…' : recoveryCodes ? 'Tạo lại bộ 8 mã khôi phục' : 'Tạo bộ 8 mã khôi phục'}
            </button>
          </form>

          {recoveryCodes && recoveryCodes.length > 0 && (
            <div className="account-recovery-box" data-testid="account-recovery-codes-box">
              <p className="account-recovery-warning" role="status">
                Lưu ngay bộ 8 mã dưới đây ở nơi an toàn. Vì lý do bảo mật, bộ mã rõ chỉ hiển thị duy nhất 1 lần này và mỗi mã chỉ dùng được 1 lần.
              </p>
              <div className="account-recovery-grid">
                {recoveryCodes.map((code) => (
                  <code key={code} className="account-recovery-code" data-testid="recovery-code-item">
                    {code}
                  </code>
                ))}
              </div>
              <button
                type="button"
                className="account-secondary"
                data-testid="copy-recovery-codes-btn"
                onClick={() => { void copyRecoveryCodes(); }}
                disabled={busy}
              >
                {copiedCodes ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}{' '}
                {copiedCodes ? 'Đã sao chép bộ mã' : 'Sao chép bộ mã'}
              </button>
            </div>
          )}
        </div>
      </section>
      {children}
      <section className="account-section" aria-labelledby="account-privacy-heading">
        <h2 id="account-privacy-heading">Dữ liệu đo lường</h2>
        <div className="account-form">
          <p className="account-section-note">
            Xóa sự kiện phát và dữ liệu phân tích liên kết với tài khoản. Thao tác này cũng tắt tùy chọn đo lường.
          </p>
          <button
            type="button"
            className="account-secondary"
            style={{borderColor: 'var(--danger)', color: 'var(--danger)'}}
            onClick={() => {
              if (window.confirm('Xóa dữ liệu đo lường của tài khoản và tắt thu thập?')) {
                void perform('telemetry', onDeleteTelemetry, 'Đã xóa dữ liệu đo lường và tắt thu thập.');
              }
            }}
            disabled={busy}
          >
            <Trash2 size={16} aria-hidden="true" /> {pending === 'telemetry' ? 'Đang xóa dữ liệu…' : 'Xóa dữ liệu đo lường'}
          </button>
          {message('telemetry')}
        </div>
      </section>
      <section className="account-section" aria-labelledby="account-session-heading">
        <h2 id="account-session-heading">Phiên đăng nhập</h2>
        <div className="account-form">
          <button type="button" className="account-secondary" onClick={() => {void perform('logout', onLogout, '');}} disabled={busy}>
            <LogOut size={17} aria-hidden="true" /> {pending === 'logout' ? 'Đang đăng xuất…' : 'Đăng xuất'}
          </button>
          {message('logout')}
        </div>
      </section>
    </div>
  );
}
