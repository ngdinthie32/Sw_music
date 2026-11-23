import {useState, type FormEvent, type ReactNode} from 'react';
import {LogOut, Trash2} from 'lucide-react';
import {displayNameMaxLength, passwordMaxLength, passwordMinLength} from './accountFields';
import './account.css';

type AccountUser = {id: string; email: string; displayName: string};

type AccountPageProps = {
  user: AccountUser;
  onUpdateProfile: (fields: {displayName: string}) => Promise<void>;
  onChangePassword: (fields: {currentPassword: string; newPassword: string}) => Promise<void>;
  onDeleteTelemetry: () => Promise<void>;
  onLogout: () => Promise<void>;
  children?: ReactNode;
};

type AccountAction = 'profile' | 'password' | 'logout' | 'telemetry';

export function AccountPage({user, onUpdateProfile, onChangePassword, onDeleteTelemetry, onLogout, children}: AccountPageProps) {
  const [pending, setPending] = useState<AccountAction | null>(null);
  const [feedback, setFeedback] = useState<{action: AccountAction; text: string; error: boolean} | null>(null);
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
      {children}
      <section className="account-section" aria-labelledby="account-privacy-heading">
        <h2 id="account-privacy-heading">Dữ liệu đo lường</h2>
        <div className="account-form">
          <p style={{fontSize: '13px', color: 'var(--text-muted)', lineHeight: 1.5, margin: '0 0 12px'}}>
            Xóa sự kiện phát và dữ liệu phân tích liên kết với tài khoản. Thao tác này cũng tắt tùy chọn đo lường.
          </p>
          <button
            type="button"
            className="account-secondary"
            style={{borderColor: '#e53935', color: '#e53935'}}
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
