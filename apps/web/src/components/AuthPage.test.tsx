// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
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
});
