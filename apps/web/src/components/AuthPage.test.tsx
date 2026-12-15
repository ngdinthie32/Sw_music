// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import { AccountPage } from './AccountPage';
import { AuthPage } from './AuthPage';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="loc">{`${location.pathname}${location.search}`}</div>;
}

function setInputValue(input: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('AuthPage', () => {
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('renders full-screen /login with zero <dialog>, password visibility toggle, error feedback, and returns to state.from on login or back', async () => {
    const onLogin = vi.fn().mockRejectedValueOnce(new Error('Sai email hoặc mật khẩu.')).mockResolvedValue(undefined);
    const onRegister = vi.fn();

    act(() => {
      root.render(
        <MemoryRouter initialEntries={[{ pathname: '/login', state: { from: '/playlists?id=pl_1' } }]}>
          <Routes>
            <Route path="/login" element={<AuthPage mode="login" onLogin={onLogin} onRegister={onRegister} />} />
            <Route path="/register" element={<AuthPage mode="register" onLogin={onLogin} onRegister={onRegister} />} />
            <Route path="/playlists" element={<LocationProbe />} />
            <Route path="/" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>,
      );
    });

    expect(host.querySelector('dialog')).toBeNull();
    expect(host.querySelector('.auth-page')).not.toBeNull();
    expect(host.querySelector('#auth-page-title')?.textContent).toBe('Đăng nhập vào SW Music');

    const pwInput = host.querySelector<HTMLInputElement>('#auth-password')!;
    const emailInput = host.querySelector<HTMLInputElement>('#auth-email')!;
    const submitBtn = host.querySelector<HTMLButtonElement>('.auth-submit-btn')!;
    const toggleBtn = host.querySelector<HTMLButtonElement>('.auth-pw-toggle')!;

    expect(emailInput.getAttribute('autocomplete')).toBe('username');
    expect(pwInput.getAttribute('autocomplete')).toBe('current-password');
    expect(submitBtn.disabled).toBe(false);
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');
    expect(pwInput.type).toBe('password');

    act(() => toggleBtn.click());
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
    expect(pwInput.type).toBe('text');

    act(() => {
      setInputValue(emailInput, 'user@swmusic.local');
      setInputValue(pwInput, 'wrong-password-123');
    });

    await act(async () => {
      host.querySelector<HTMLFormElement>('form.auth-form')?.requestSubmit();
    });
    expect(onLogin).toHaveBeenCalledWith({ email: 'user@swmusic.local', password: 'wrong-password-123' });
    expect(host.querySelector('[role="alert"]')?.textContent).toBe('Sai email hoặc mật khẩu.');
    expect(host.querySelector('[data-testid="loc"]')).toBeNull();

    await act(async () => {
      host.querySelector<HTMLFormElement>('form.auth-form')?.requestSubmit();
    });
    expect(host.querySelector('[data-testid="loc"]')?.textContent).toBe('/playlists?id=pl_1');

    // Re-open /login and verify "← Quay lại" navigates cleanly back to state.from
    act(() => {
      root.unmount();
      root = createRoot(host);
      root.render(
        <MemoryRouter initialEntries={[{ pathname: '/login', state: { from: '/favorites' } }]}>
          <Routes>
            <Route path="/login" element={<AuthPage mode="login" onLogin={onLogin} onRegister={onRegister} />} />
            <Route path="/favorites" element={<LocationProbe />} />
            <Route path="/" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>,
      );
    });
    act(() => host.querySelector<HTMLButtonElement>('.auth-back-btn')?.click());
    expect(host.querySelector('[data-testid="loc"]')?.textContent).toBe('/favorites');
  });

  it('switches cleanly between /login and /register preserving state.from, validates displayName, and redirects signed-in users', async () => {
    const onLogin = vi.fn().mockResolvedValue(undefined);
    const onRegister = vi.fn().mockResolvedValue(undefined);

    act(() => {
      root.render(
        <MemoryRouter initialEntries={[{ pathname: '/login', state: { from: '/favorites' } }]}>
          <Routes>
            <Route path="/login" element={<AuthPage mode="login" onLogin={onLogin} onRegister={onRegister} />} />
            <Route path="/register" element={<AuthPage mode="register" onLogin={onLogin} onRegister={onRegister} />} />
            <Route path="/favorites" element={<LocationProbe />} />
            <Route path="/" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>,
      );
    });

    const switchToRegister = host.querySelector<HTMLAnchorElement>('.auth-switch-link')!;
    expect(switchToRegister.textContent).toBe('Đăng ký ngay');
    act(() => switchToRegister.click());

    expect(host.querySelector('#auth-page-title')?.textContent).toBe('Tạo tài khoản SW Music');
    const nameInput = host.querySelector<HTMLInputElement>('#auth-display-name')!;
    const emailInput = host.querySelector<HTMLInputElement>('#auth-email')!;
    const pwInput = host.querySelector<HTMLInputElement>('#auth-password')!;
    expect(nameInput).not.toBeNull();
    expect(nameInput.getAttribute('autocomplete')).toBe('name');
    expect(pwInput.getAttribute('autocomplete')).toBe('new-password');

    // Switch back to /login via bottom link and return to /register again
    const switchToLogin = host.querySelector<HTMLAnchorElement>('.auth-switch-link')!;
    expect(switchToLogin.textContent).toBe('Đăng nhập');
    act(() => switchToLogin.click());
    expect(host.querySelector('#auth-page-title')?.textContent).toBe('Đăng nhập vào SW Music');

    act(() => host.querySelector<HTMLAnchorElement>('.auth-switch-link')!.click());
    expect(host.querySelector('#auth-page-title')?.textContent).toBe('Tạo tài khoản SW Music');

    const regName = host.querySelector<HTMLInputElement>('#auth-display-name')!;
    const regEmail = host.querySelector<HTMLInputElement>('#auth-email')!;
    const regPw = host.querySelector<HTMLInputElement>('#auth-password')!;

    act(() => {
      setInputValue(regName, '   ');
      setInputValue(regEmail, 'new@swmusic.local');
      setInputValue(regPw, 'correct-horse-battery-staple');
    });
    await act(async () => {
      host.querySelector<HTMLFormElement>('form.auth-form')?.requestSubmit();
    });
    expect(onRegister).not.toHaveBeenCalled();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Nhập tên hiển thị');

    act(() => setInputValue(regName, 'Minh Anh'));
    await act(async () => {
      host.querySelector<HTMLFormElement>('form.auth-form')?.requestSubmit();
    });
    expect(onRegister).toHaveBeenCalledWith({
      displayName: 'Minh Anh',
      email: 'new@swmusic.local',
      password: 'correct-horse-battery-staple',
    });
    expect(host.querySelector('[data-testid="loc"]')?.textContent).toBe('/favorites');

    // Already logged in user visiting /login redirects straight to state.from (or '/')
    act(() => {
      root.unmount();
      root = createRoot(host);
      root.render(
        <MemoryRouter initialEntries={[{ pathname: '/login', state: { from: '/favorites' } }]}>
          <Routes>
            <Route path="/login" element={<AuthPage mode="login" user={{ id: 'usr_1' }} onLogin={onLogin} onRegister={onRegister} />} />
            <Route path="/favorites" element={<LocationProbe />} />
            <Route path="/" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>,
      );
    });
    expect(host.querySelector('.auth-page')).toBeNull();
    expect(host.querySelector('[data-testid="loc"]')?.textContent).toBe('/favorites');
  });

  it('hides PlayerBar UI via .app-auth-screen on /login and /register even when activeTrack is playing without unmounting engine', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ user: null, favorites: [], albums: [] }),
    }));
    vi.stubGlobal('YT', {
      Player: class {
        constructor() {
          return {
            playVideo: vi.fn(), playVideoAt: vi.fn(), loadVideoById: vi.fn(),
            cuePlaylist: vi.fn(), pauseVideo: vi.fn(), destroy: vi.fn(),
            getPlaylist: () => [], getPlaylistIndex: () => 0, getPlayerState: () => 1,
            getDuration: () => 180, getCurrentTime: () => 5, getVolume: () => 100, isMuted: () => false,
            mute: vi.fn(), unMute: vi.fn(), setVolume: vi.fn(),
          };
        }
      },
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>,
      );
      await Promise.resolve();
    });

    const firstCard = host.querySelector<HTMLButtonElement>('.discovery-track-card')!;
    expect(firstCard).not.toBeNull();
    await act(async () => firstCard.click());
    const activeTitle = host.querySelector('.player-meta strong')?.textContent;
    expect(activeTitle).toBeTruthy();

    await act(async () => host.querySelector<HTMLAnchorElement>('.topbar .btn-login')!.click());
    expect(host.querySelector('.app.app-auth-screen')).not.toBeNull();
    expect(host.querySelector('.player-bar')).not.toBeNull();
    expect(host.querySelector('iframe')).not.toBeNull();
    expect(host.querySelector('.player-meta strong')?.textContent).toBe(activeTitle);

    await act(async () => host.querySelector<HTMLAnchorElement>('.auth-switch-link')!.click());
    expect(host.querySelector('#auth-page-title')?.textContent).toBe('Tạo tài khoản SW Music');
    expect(host.querySelector('.app.app-auth-screen')).not.toBeNull();
    expect(host.querySelector('.player-bar')).not.toBeNull();
    expect(host.querySelector('.player-meta strong')?.textContent).toBe(activeTitle);
  });

  it('toggles Registration Invite Code input via registrationInviteRequired and handles Forgot Password (recovery code & ?resetToken) plus AccountPage 8-code generation', async () => {
    const onLogin = vi.fn().mockResolvedValue(undefined);
    const onRegister = vi.fn().mockResolvedValue(undefined);

    // 1. Default registrationInviteRequired=false hides #auth-invite-code
    act(() => {
      root.render(
        <MemoryRouter initialEntries={['/register']}>
          <Routes>
            <Route
              path="/register"
              element={<AuthPage mode="register" registrationInviteRequired={false} onLogin={onLogin} onRegister={onRegister} />}
            />
            <Route path="/" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>,
      );
    });
    expect(host.querySelector('#auth-invite-code')).toBeNull();

    // 2. registrationInviteRequired=true displays #auth-invite-code and submits trimmed inviteCode
    act(() => {
      root.render(
        <MemoryRouter initialEntries={['/register']}>
          <Routes>
            <Route
              path="/register"
              element={<AuthPage mode="register" registrationInviteRequired={true} onLogin={onLogin} onRegister={onRegister} />}
            />
            <Route path="/" element={<LocationProbe />} />
          </Routes>
        </MemoryRouter>,
      );
    });
    const inviteInput = host.querySelector<HTMLInputElement>('#auth-invite-code')!;
    expect(inviteInput).not.toBeNull();
    act(() => {
      setInputValue(host.querySelector<HTMLInputElement>('#auth-display-name')!, 'Khách Mời');
      setInputValue(host.querySelector<HTMLInputElement>('#auth-email')!, 'invited@swmusic.local');
      setInputValue(host.querySelector<HTMLInputElement>('#auth-password')!, 'StrongPassphrase#2026');
      setInputValue(inviteInput, '  SW-INVITE-2026  ');
    });
    await act(async () => {
      host.querySelector<HTMLFormElement>('form.auth-form')?.requestSubmit();
    });
    expect(onRegister).toHaveBeenCalledWith({
      displayName: 'Khách Mời',
      email: 'invited@swmusic.local',
      password: 'StrongPassphrase#2026',
      inviteCode: 'SW-INVITE-2026',
    });

    // 3. Forgot Password flow on /login (recovery code + ?resetToken URL)
    const confirmPayloads: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes('/api/auth/password-reset/confirm')) {
          confirmPayloads.push(JSON.parse(String(init?.body ?? '{}')));
          return new Response(
            JSON.stringify({ ok: true, message: 'Đã đặt lại mật khẩu thành công.' }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(JSON.stringify({ ok: true, message: 'Đã xử lý.' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );

    act(() => {
      root.unmount();
      root = createRoot(host);
      root.render(
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<AuthPage mode="login" onLogin={onLogin} onRegister={onRegister} />} />
          </Routes>
        </MemoryRouter>,
      );
    });

    const forgotBtn = host.querySelector<HTMLButtonElement>('[data-testid="auth-forgot-password-btn"]')!;
    expect(forgotBtn).not.toBeNull();
    act(() => forgotBtn.click());
    expect(host.querySelector('#auth-page-title')?.textContent).toBe('Đặt lại mật khẩu');
    expect(host.querySelector<HTMLInputElement>('#auth-recovery-code')?.placeholder).toBe(
      'XXXXXXXX-XXXXXXXX-XXXXXXXX-XXXXXXXX',
    );

    act(() => {
      setInputValue(host.querySelector<HTMLInputElement>('#auth-reset-email')!, 'user@swmusic.local');
      setInputValue(host.querySelector<HTMLInputElement>('#auth-recovery-code')!, 'A1B2C3D4-E5F67890-12345678-9ABCDEF0');
      setInputValue(host.querySelector<HTMLInputElement>('#auth-new-password')!, 'FreshStrongSecret!99');
    });
    await act(async () => {
      host.querySelector<HTMLFormElement>('form.auth-form')?.requestSubmit();
    });

    expect(confirmPayloads[0]).toEqual({
      email: 'user@swmusic.local',
      recoveryCode: 'A1B2C3D4-E5F67890-12345678-9ABCDEF0',
      newPassword: 'FreshStrongSecret!99',
    });
    expect(host.querySelector('#auth-page-title')?.textContent).toBe('Đăng nhập vào SW Music');
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Đã đặt lại mật khẩu thành công');

    // Direct ?resetToken= URL mode
    act(() => {
      root.unmount();
      root = createRoot(host);
      root.render(
        <MemoryRouter initialEntries={['/login?resetToken=tok_24bytes_base64url_valid_12345']}>
          <Routes>
            <Route path="/login" element={<AuthPage mode="login" onLogin={onLogin} onRegister={onRegister} />} />
          </Routes>
        </MemoryRouter>,
      );
    });
    expect(host.querySelector('#auth-page-title')?.textContent).toBe('Đặt lại mật khẩu');
    expect(host.querySelector('#auth-recovery-code')).toBeNull();
    act(() => {
      setInputValue(host.querySelector<HTMLInputElement>('#auth-new-password')!, 'AnotherFreshSecret!88');
    });
    await act(async () => {
      host.querySelector<HTMLFormElement>('form.auth-form')?.requestSubmit();
    });
    expect(confirmPayloads[1]).toEqual({
      token: 'tok_24bytes_base64url_valid_12345',
      newPassword: 'AnotherFreshSecret!88',
    });
    expect(host.querySelector('#auth-page-title')?.textContent).toBe('Đăng nhập vào SW Music');
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Đã đặt lại mật khẩu thành công');

    // 4. AccountPage 8-code generation & clipboard copy
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    const mock8Codes = Array.from({ length: 8 }, (_, idx) => `AAAA000${idx}-BBBB000${idx}-CCCC000${idx}-DDDD000${idx}`);
    const onRegenerate = vi.fn().mockResolvedValue(mock8Codes);

    act(() => {
      root.unmount();
      root = createRoot(host);
      root.render(
        <AccountPage
          user={{ id: 'usr_1', email: 'user@swmusic.local', displayName: 'Minh Anh' }}
          onUpdateProfile={vi.fn()}
          onChangePassword={vi.fn()}
          onRegenerateRecoveryCodes={onRegenerate}
          onDeleteTelemetry={vi.fn()}
          onLogout={vi.fn()}
        />,
      );
    });

    const pwField = host.querySelector<HTMLInputElement>('input[name="recoveryCurrentPassword"]')!;
    act(() => setInputValue(pwField, 'CurrentValidSecret!22'));
    await act(async () => {
      pwField.closest('form')?.requestSubmit();
    });
    expect(onRegenerate).toHaveBeenCalledWith('CurrentValidSecret!22');
    expect(host.querySelectorAll('[data-testid="recovery-code-item"]')).toHaveLength(8);

    await act(async () => {
      host.querySelector<HTMLButtonElement>('[data-testid="copy-recovery-codes-btn"]')?.click();
    });
    expect(writeText).toHaveBeenCalledWith(mock8Codes.join('\n'));
  });
});
