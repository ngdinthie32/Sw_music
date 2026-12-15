// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@swmusic/contracts';
import App from '../App';
import { player } from '../player/engine';
import {
  buildJamInviteUrl,
  JAM_SESSION_STORAGE_KEY,
  JamListenerSyncGuard,
  type JamRoomSnapshot,
} from '../player/jamClient';
import { lyricsStore } from '../player/lyricsStore';
import { playbackProgressStore } from '../player/playbackProgressStore';

function LocationProbe({ onChange }: { onChange: (loc: { pathname: string; search: string }) => void }) {
  const location = useLocation();
  onChange({ pathname: location.pathname, search: location.search });
  return null;
}

async function flushLazy(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    await act(async () => {
      await vi.dynamicImportSettled();
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    if (predicate()) return;
    if (Date.now() >= deadline) {
      throw new Error(`flushLazy timed out after ${timeoutMs}ms`);
    }
  }
}

class MockEventSource {
  static instances: MockEventSource[] = [];
  url: string;
  closed = false;
  private listeners = new Map<string, Set<(ev: MessageEvent) => void>>();

  constructor(url: string) {
    this.url = url;
    MockEventSource.instances.push(this);
  }

  addEventListener(type: string, cb: (ev: MessageEvent) => void) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type)!.add(cb);
  }

  removeEventListener(type: string, cb: (ev: MessageEvent) => void) {
    this.listeners.get(type)?.delete(cb);
  }

  emit(type: string, payload: unknown) {
    if (this.closed) return;
    const ev = new MessageEvent(type, { data: JSON.stringify(payload) });
    this.listeners.get(type)?.forEach((cb) => cb(ev));
  }

  close() {
    this.closed = true;
  }
}

const samplePngBytes = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
  0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0,
  0, 0, 10, 73, 68, 65, 84, 120, 156, 99, 0, 1, 0, 0, 5, 0, 1,
  13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
]);

describe('Flagship 7B — SW Live Jam (sessionStorage + 3000ms Grace) & Lyric Card Studio (/api/artwork-proxy)', () => {
  let container: HTMLDivElement;
  let root: Root;
  let seekToSpy: ReturnType<typeof vi.fn>;
  let clipboardWriteSpy: ReturnType<typeof vi.fn>;
  let fetchCalls: string[];
  let mockYtCurrentTime = 10;

  beforeAll(async () => {
    await Promise.all([
      import('./JamPanel'),
      import('./ShareStudioModal'),
    ]);
  });

  const hostTrackA: Track = {
    id: 'yt-sxQCA_k_PcM',
    provider: 'youtube',
    youtube_id: 'sxQCA_k_PcM',
    title: 'Anh Là Thằng Tồi',
    artist: 'Phùng Khánh Linh',
    duration_ms: 214000,
    source_url: 'https://www.youtube.com/watch?v=sxQCA_k_PcM',
    artwork_url: 'https://i.ytimg.com/vi/sxQCA_k_PcM/hqdefault.jpg',
    streamable: false,
    analytics_allowed: false,
  };

  const hostTrackB: Track = {
    id: 'yt-zepHPnUDROE',
    provider: 'youtube',
    youtube_id: 'zepHPnUDROE',
    title: 'Hôm Nay Tôi Buồn',
    artist: 'Phùng Khánh Linh',
    duration_ms: 262000,
    source_url: 'https://www.youtube.com/watch?v=zepHPnUDROE',
    artwork_url: 'https://i.ytimg.com/vi/zepHPnUDROE/hqdefault.jpg',
    streamable: false,
    analytics_allowed: false,
  };

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    localStorage.clear();
    sessionStorage.clear();
    player.clear();
    playbackProgressStore.reset();
    lyricsStore.clearCache();
    MockEventSource.instances = [];
    fetchCalls = [];
    mockYtCurrentTime = 10;

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1440 });
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('min-width: 900px') || query.includes('hover: hover') || query.includes('pointer: fine'),
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    clipboardWriteSpy = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: clipboardWriteSpy },
    });

    vi.stubGlobal('EventSource', MockEventSource);

    seekToSpy = vi.fn();
    const defaultYtPlayer = {
      playVideo: vi.fn(),
      pauseVideo: vi.fn(),
      destroy: vi.fn(),
      seekTo: seekToSpy,
      loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(),
      playVideoAt: vi.fn(),
      getPlaylist: () => [],
      getPlaylistIndex: () => 0,
      getPlayerState: () => 1,
      getDuration: () => 214,
      getCurrentTime: () => mockYtCurrentTime,
      getVolume: () => 100,
      isMuted: () => false,
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
    };
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events?: { onReady?: (e: { target: unknown }) => void } }) {
          queueMicrotask(() => opts.events?.onReady?.({ target: defaultYtPlayer }));
          return defaultYtPlayer;
        }
      },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    act(() => root.unmount());
    container.remove();
    document.querySelectorAll('dialog.share-studio-dialog').forEach((el) => el.remove());
    delete (window as unknown as Record<string, unknown>).YT;
    delete (window as unknown as Record<string, unknown>).EventSource;
    vi.restoreAllMocks();
  });

  it('creates a Jam room stored strictly in sessionStorage, builds LAN invite URL on localhost, and animates reactions', async () => {
    expect(
      buildJamInviteUrl('482-916', '192.168.1.25', {
        protocol: 'http:',
        hostname: 'localhost',
        port: '5173',
        origin: 'http://localhost:5173',
      }),
    ).toBe('http://192.168.1.25:5173/jam/482916');

    const mockRoom: JamRoomSnapshot = {
      code: '482-916',
      hostParticipantId: 'host-1',
      hostName: 'Chủ phòng SW',
      track: hostTrackA,
      playing: true,
      basePositionSec: 18,
      serverTimeMs: Date.now(),
      upcoming: [],
      pendingRequests: [],
      members: [
        {
          id: 'host-1',
          displayName: 'Chủ phòng SW',
          memberTag: '#4F8A',
          avatarHue: 195,
          isHost: true,
          joinedAtMs: Date.now(),
          connected: true,
        },
      ],
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };

    let hostAuthenticated = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        fetchCalls.push(url);
        if (url.includes('/api/auth/session') || url.includes('/api/account/session')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              user: hostAuthenticated
                ? { id: 'usr-host-1', email: 'host@swmusic.local', displayName: 'Chủ phòng SW' }
                : null,
              registrationInviteRequired: false,
            }),
          } as Response;
        }
        if (url.includes('/api/jam/network-info')) {
          return { ok: true, status: 200, json: async () => ({ lanIp: '192.168.1.88', lanIps: ['192.168.1.88'] }) } as Response;
        }
        if (url.endsWith('/api/jam')) {
          if (!hostAuthenticated) {
            return {
              ok: false,
              status: 401,
              json: async () => ({ error: 'authentication_required' }),
            } as Response;
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({
              room: mockRoom,
              hostToken: 'secret-host-token',
              participantId: 'host-1',
              participantToken: 'secret-host-participant-token',
            }),
          } as Response;
        }
        if (url.includes('/react')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              reaction: {
                id: 'rx-1',
                kind: 'fire',
                participantId: 'host-1',
                displayName: 'Chủ phòng SW',
                createdAtMs: Date.now(),
              },
            }),
          } as Response;
        }
        return { ok: true, status: 200, json: async () => ({ room: mockRoom }) } as Response;
      }),
    );

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/']}>
          <App />
        </MemoryRouter>,
      );
    });

    const jamToggleBtn = container.querySelector<HTMLButtonElement>('.player-jam-toggle')!;
    expect(jamToggleBtn).not.toBeNull();
    await act(async () => {
      jamToggleBtn.click();
    });
    await flushLazy(() => Boolean(container.querySelector<HTMLButtonElement>('[data-testid="jam-create-btn"]')));

    // 1. Guest attempting to host when JAM_ALLOW_GUEST_HOST is off receives clear 401 alert and stores no room
    const createBtn = container.querySelector<HTMLButtonElement>('[data-testid="jam-create-btn"]');
    expect(createBtn).not.toBeNull();
    await act(async () => {
      createBtn!.click();
    });
    expect(container.querySelector('.jam-alert[role="alert"]')?.textContent).toContain('Vui lòng đăng nhập');
    expect(sessionStorage.getItem(JAM_SESSION_STORAGE_KEY)).toBeNull();

    // 2. Signed-in Host creates room cleanly
    hostAuthenticated = true;
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });
    await act(async () => {
      createBtn!.click();
    });
    await flushLazy(() => Boolean(container.querySelector('[data-testid="jam-room-code"]')));

    expect(container.querySelector('[data-testid="jam-room-code"]')?.textContent).toBe('482-916');
    expect(container.querySelectorAll('[data-testid="jam-member-row"]')).toHaveLength(1);
    expect(jamToggleBtn.getAttribute('data-active')).toBe('true');

    // Strictly stored in sessionStorage (including participantToken), NEVER localStorage, and EventSource passes ?token=
    expect(sessionStorage.getItem(JAM_SESSION_STORAGE_KEY)).toContain('482-916');
    expect(sessionStorage.getItem(JAM_SESSION_STORAGE_KEY)).toContain('secret-host-participant-token');
    expect(localStorage.getItem(JAM_SESSION_STORAGE_KEY)).toBeNull();
    const hostEs = MockEventSource.instances[MockEventSource.instances.length - 1]!;
    expect(hostEs.url).toContain('token=secret-host-participant-token');

    // Send fire reaction -> floating bubble renders once even when SSE broadcasts matching reaction.id
    const fireBtn = container.querySelector<HTMLButtonElement>('.jam-reaction-btn[data-reaction="fire"]')!;
    await act(async () => {
      fireBtn.click();
    });
    await act(async () => {
      hostEs.emit('reaction', {
        id: 'rx-1',
        kind: 'fire',
        participantId: 'host-1',
        displayName: 'Chủ phòng SW',
        createdAtMs: Date.now(),
      });
    });
    expect(container.querySelectorAll('.jam-reaction-fly')).toHaveLength(1);
    expect(container.querySelector('.jam-reaction-fly')?.textContent).toContain('🔥');
  }, 15000);

  it('joins via /jam/:code, requires "Chạm để bắt nhịp nghe chung" audio unlock, and enforces the 3000ms buffer grace lock against repeated seeks', async () => {
    // 1. Deterministic unit verification of JamListenerSyncGuard 3000ms grace & 2500ms seek cooldown
    const guard = new JamListenerSyncGuard();
    const t0 = 1_000_000;
    const roomA: JamRoomSnapshot = {
      code: '482-916',
      hostParticipantId: 'host-1',
      hostName: 'Host',
      track: hostTrackA,
      playing: true,
      basePositionSec: 30,
      serverTimeMs: t0,
      upcoming: [],
      pendingRequests: [],
      members: [],
      createdAtMs: t0,
      updatedAtMs: t0,
    };

    // Initial manual unlock loads Track A and seeks once to 30s
    const unlockEval = guard.evaluate({
      room: roomA,
      localTrack: null,
      localPlaying: false,
      localPositionSec: 0,
      isBufferingOrLoading: false,
      nowMs: t0,
      forceManual: true,
    });
    expect(unlockEval).toMatchObject({ action: 'load_track', shouldSeek: true, targetPosSec: 30 });

    // Host switches to Track B at t0 + 5000ms -> Listener loads Track B with shouldSeek: false (3000ms grace starts!)
    const tSwitch = t0 + 5000;
    const roomB: JamRoomSnapshot = {
      ...roomA,
      track: hostTrackB,
      basePositionSec: 20,
      serverTimeMs: tSwitch,
    };
    const switchEval = guard.evaluate({
      room: roomB,
      localTrack: hostTrackA,
      localPlaying: true,
      localPositionSec: 35,
      isBufferingOrLoading: true,
      nowMs: tSwitch,
    });
    expect(switchEval).toMatchObject({ action: 'load_track', shouldSeek: false });

    // Snapshots arriving at +500ms, +1500ms, +2900ms with 10s drift MUST NOT trigger seek()!
    for (const deltaMs of [500, 1500, 2900]) {
      const duringGrace = guard.evaluate({
        room: roomB,
        localTrack: hostTrackB,
        localPlaying: true,
        localPositionSec: 2, // > 18s drift!
        isBufferingOrLoading: false,
        nowMs: tSwitch + deltaMs,
      });
      expect(duringGrace.shouldSeek).toBe(false);
    }

    // At +3100ms (past 3000ms grace) while ready & drift > 1.5s -> triggers single seek, then locks for 2500ms!
    const afterGrace = guard.evaluate({
      room: roomB,
      localTrack: hostTrackB,
      localPlaying: true,
      localPositionSec: 2,
      isBufferingOrLoading: false,
      nowMs: tSwitch + 3100,
    });
    expect(afterGrace).toMatchObject({ action: 'seek_and_play_state', shouldSeek: true });

    const withinCooldown = guard.evaluate({
      room: roomB,
      localTrack: hostTrackB,
      localPlaying: true,
      localPositionSec: 2,
      isBufferingOrLoading: false,
      nowMs: tSwitch + 4500, // Only 1400ms since last seek (< 2500ms cooldown)
    });
    expect(withinCooldown.shouldSeek).toBe(false);

    // 2. Full <App /> integration test for /jam/482916 -> unlock card -> click unlock -> Track switch 3000ms lock
    const now = Date.now();
    const joinRoomSnap: JamRoomSnapshot = {
      code: '482-916',
      hostParticipantId: 'host-1',
      hostName: 'Minh Host',
      track: hostTrackA,
      playing: true,
      basePositionSec: 48,
      serverTimeMs: now,
      upcoming: [],
      pendingRequests: [],
      members: [
        {
          id: 'host-1',
          displayName: 'Minh Host',
          memberTag: '#4F8A',
          avatarHue: 195,
          isHost: true,
          joinedAtMs: now,
          connected: true,
        },
        {
          id: 'guest-2',
          displayName: 'Thành viên',
          memberTag: '#8C2D',
          avatarHue: 332,
          isHost: false,
          joinedAtMs: now,
          connected: true,
        },
      ],
      createdAtMs: now,
      updatedAtMs: now,
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/api/account/session')) {
          return { ok: true, status: 200, json: async () => ({ user: null, favorites: [] }) } as Response;
        }
        if (url.includes('/api/jam/482-916/join')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              room: joinRoomSnap,
              participantId: 'guest-2',
              participantToken: 'guest-p-token-2',
            }),
          } as Response;
        }
        if (url.includes('/api/jam/network-info')) {
          return { ok: true, status: 200, json: async () => ({ lanIp: null, lanIps: [] }) } as Response;
        }
        return { ok: true, status: 200, json: async () => ({ room: joinRoomSnap }) } as Response;
      }),
    );

    let currentLoc = { pathname: '/jam/482916', search: '' };
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/jam/482916']}>
          <LocationProbe onChange={(loc) => { currentLoc = loc; }} />
          <App />
        </MemoryRouter>,
      );
    });
    await flushLazy(() => Boolean(container.querySelector('[data-testid="jam-code-input"]')));

    // URL replaced cleanly to '/', JamPanel opened in Lobby with prefilled code '482-916', NOT auto-joined yet
    expect(currentLoc.pathname).toBe('/');
    expect(container.querySelector('[data-testid="jam-unlock-btn"]')).toBeNull();
    const codeInput = container.querySelector<HTMLInputElement>('[data-testid="jam-code-input"]')!;
    expect(codeInput.value).toBe('482-916');

    // Join button MUST remain disabled while display name is empty
    const joinBtn = container.querySelector<HTMLButtonElement>('[data-testid="jam-join-btn"]')!;
    expect(joinBtn.disabled).toBe(true);

    // Fill display name -> Join button unlocks -> submit to enter room
    const nameInput = container.querySelector<HTMLInputElement>('[data-testid="jam-display-name-input"]')!;
    const nativeInputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      nativeInputSetter?.call(nameInput, 'Minh Khách');
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(joinBtn.disabled).toBe(false);

    await act(async () => {
      joinBtn.click();
    });
    await flushLazy(() => Boolean(container.querySelector('[data-testid="jam-unlock-btn"]')));

    // Unlock card shown, audio NOT auto-started yet
    expect(container.querySelector('.player-meta strong')?.textContent).toBe('Chọn một bài để nghe');

    const unlockBtn = container.querySelector<HTMLButtonElement>('[data-testid="jam-unlock-btn"]')!;
    expect(unlockBtn.textContent).toContain('Chạm để bắt nhịp nghe chung');

    await act(async () => {
      unlockBtn.click();
    });
    await flushLazy(() => container.querySelector('.player-meta strong')?.textContent?.includes('Anh Là Thằng Tồi') ?? false);

    expect(container.querySelector('[data-testid="jam-unlock-card"]')).toBeNull();
    expect(seekToSpy).toHaveBeenCalledTimes(1);

    // Verify PlayerBar controls are locked for Listener while Volume/Mute remain enabled
    const playerBar = container.querySelector<HTMLElement>('.player-bar')!;
    expect(playerBar.getAttribute('data-jam-locked')).toBe('true');
    expect(playerBar.querySelector<HTMLButtonElement>('.ctrl-btn-play')?.disabled).toBe(true);
    expect(playerBar.querySelector<HTMLButtonElement>('button[aria-label="Bài trước"]')?.disabled).toBe(true);
    expect(playerBar.querySelector<HTMLButtonElement>('button[aria-label="Bài tiếp theo"]')?.disabled).toBe(true);
    expect(playerBar.querySelector<HTMLButtonElement>('button[aria-label="Xáo trộn"]')?.disabled).toBe(true);
    expect(playerBar.querySelector<HTMLInputElement>('.scrub-slider')?.disabled).toBe(true);
    expect(playerBar.querySelector('.player-phase')?.textContent).toContain('Đồng bộ cùng Chủ phòng');
    expect(playerBar.querySelector<HTMLInputElement>('.volume-slider')?.disabled).toBe(false);

    // Emit SSE snapshot switching to Track B + immediate follow-up snapshot within 3000ms -> seekTo must NOT fire again!
    seekToSpy.mockClear();
    const es = MockEventSource.instances[MockEventSource.instances.length - 1]!;
    expect(es).toBeDefined();

    const switchedSnap: JamRoomSnapshot = {
      ...joinRoomSnap,
      track: hostTrackB,
      basePositionSec: 25,
      serverTimeMs: Date.now(),
    };
    await act(async () => {
      es.emit('snapshot', { room: switchedSnap });
    });
    await act(async () => {
      es.emit('snapshot', { room: { ...switchedSnap, basePositionSec: 26 } });
    });

    expect(container.querySelector('.player-meta strong')?.textContent).toContain('Hôm Nay Tôi Buồn');
    expect(seekToSpy).not.toHaveBeenCalled();
  }, 15000);

  it('opens ShareStudioModal, caps selection at 4 lyric lines, fetches /api/artwork-proxy for PNG export, and copies exact-second Deep-Link', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        fetchCalls.push(url);
        if (url.includes('/api/account/session')) {
          return { ok: true, status: 200, json: async () => ({ user: null, favorites: [] }) } as Response;
        }
        if (url.includes('/api/artwork-proxy')) {
          return new Response(samplePngBytes, {
            status: 200,
            headers: { 'content-type': 'image/png' },
          });
        }
        if (url.includes('lrclib.net')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              trackName: 'Anh Là Thằng Tồi',
              artistName: 'Phùng Khánh Linh',
              duration: 214,
              syncedLyrics: [
                '[00:05.00] Câu lời một trong đêm',
                '[00:15.00] Câu lời hai trên phố vắng',
                '[00:25.00] Câu lời ba dưới ánh đèn vàng',
                '[00:42.00] Câu lời bốn đang ngân vang',
                '[00:55.00] Câu lời năm cuối con đường',
                '[01:10.00] Câu lời sáu khép lại màn mưa',
              ].join('\n'),
            }),
          } as Response;
        }
        return { ok: true, status: 200, json: async () => ({}) } as Response;
      }),
    );

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/?play=yt-sxQCA_k_PcM']}>
          <App />
        </MemoryRouter>,
      );
    });
    await flushLazy(() => container.querySelector('.player-meta strong')?.textContent?.includes('Anh Là Thằng Tồi') ?? false);

    // Advance playback position to 42s
    mockYtCurrentTime = 42;
    act(() => {
      playbackProgressStore.setProgress({ position: 42, duration: 214 });
    });

    // Open Lyrics rail -> click "Tạo thẻ chia sẻ"
    const lyricsBtn = container.querySelector<HTMLButtonElement>('.player-lyrics-toggle')!;
    await act(async () => {
      lyricsBtn.click();
    });
    await flushLazy(() => Boolean(container.querySelector('[data-testid="lyrics-open-share-studio"]')));

    const openStudioBtn = container.querySelector<HTMLButtonElement>('[data-testid="lyrics-open-share-studio"]')!;
    await act(async () => {
      openStudioBtn.click();
    });
    await flushLazy(() => Boolean(document.body.querySelector('[data-testid="share-studio-modal"]')));

    const modal = document.body.querySelector<HTMLElement>('[data-testid="share-studio-modal"]')!;
    expect(modal).not.toBeNull();

    // Wait for 6 lyric options to populate
    await flushLazy(() => modal.querySelectorAll('[data-testid="studio-lyric-line"]').length === 6);
    const lineBtns = [...modal.querySelectorAll<HTMLButtonElement>('[data-testid="studio-lyric-line"]')];
    expect(lineBtns).toHaveLength(6);

    // Default pre-selects 2 lines (active line at 42s + next line)
    expect(modal.querySelectorAll('.studio-lyric-option.is-selected')).toHaveLength(2);

    // Select 2 more lines -> reaches 4 selected lines; clicking a 5th unselected line stays capped at 4!
    for (const btn of lineBtns) {
      if (!btn.classList.contains('is-selected')) {
        await act(async () => {
          btn.click();
        });
      }
    }
    expect(modal.querySelectorAll('.studio-lyric-option.is-selected')).toHaveLength(4);

    // Verify /api/artwork-proxy was requested for the YouTube thumbnail & export PNG succeeds cleanly
    expect(fetchCalls.some((u) => u.includes('/api/artwork-proxy?url='))).toBe(true);

    let downloadedAttr = '';
    const onDocClick = (ev: MouseEvent) => {
      const target = ev.target instanceof Element ? ev.target.closest('a[download]') : null;
      if (target) {
        ev.preventDefault();
        downloadedAttr = target.getAttribute('download') ?? '';
      }
    };
    document.addEventListener('click', onDocClick);

    const downloadBtn = modal.querySelector<HTMLButtonElement>('[data-testid="studio-download-png-btn"]')!;
    await act(async () => {
      downloadBtn.click();
    });
    await flushLazy(() => Boolean(downloadedAttr));
    document.removeEventListener('click', onDocClick);
    expect(downloadedAttr).toMatch(/^sw-music-.*\.png$/);

    // Verify timestamp switch & raw URL input are removed, and footer copy button copies clean track link without &t=
    expect(modal.querySelector('[data-testid="studio-timestamp-switch"]')).toBeNull();
    expect(modal.querySelector('[data-testid="studio-deeplink-input"]')).toBeNull();

    const footer = modal.querySelector('footer.studio-footer')!;
    expect(footer).not.toBeNull();
    const copyLinkBtn = modal.querySelector<HTMLButtonElement>('[data-testid="studio-copy-link-btn"]')!;
    expect(copyLinkBtn).not.toBeNull();
    expect(footer.contains(copyLinkBtn)).toBe(true);

    await act(async () => {
      copyLinkBtn.click();
    });
    const lastCopied = String(clipboardWriteSpy.mock.calls[clipboardWriteSpy.mock.calls.length - 1]?.[0] ?? '');
    expect(lastCopied).toContain('/?play=yt-sxQCA_k_PcM');
    expect(lastCopied).not.toContain('&t=');
  }, 15000);

  it('Batch 7E-D: Listener unlocking paused Host calls explicit pause(), Host uses ••• queue menu (move next / remove / play now), and Listener withdraws pending requests', async () => {
    const pauseVideoSpy = vi.fn();
    const playVideoSpy = vi.fn();
    const mockPausedYtPlayer = {
      playVideo: playVideoSpy,
      pauseVideo: pauseVideoSpy,
      destroy: vi.fn(),
      seekTo: seekToSpy,
      loadVideoById: vi.fn(),
      cuePlaylist: vi.fn(),
      playVideoAt: vi.fn(),
      getPlaylist: () => [],
      getPlaylistIndex: () => 0,
      getPlayerState: () => 1,
      getDuration: () => 214,
      getCurrentTime: () => 10,
      getVolume: () => 100,
      isMuted: () => false,
      mute: vi.fn(),
      unMute: vi.fn(),
      setVolume: vi.fn(),
    };
    vi.stubGlobal('YT', {
      Player: class {
        constructor(_f: HTMLIFrameElement, opts: { events?: { onReady?: (e: { target: unknown }) => void } }) {
          queueMicrotask(() => opts.events?.onReady?.({ target: mockPausedYtPlayer }));
          return mockPausedYtPlayer;
        }
      },
    });

    const now = Date.now();
    const pausedRoomSnap: JamRoomSnapshot = {
      code: '482-916',
      hostParticipantId: 'host-1',
      hostName: 'Minh Host',
      track: hostTrackA,
      playing: false,
      basePositionSec: 32,
      serverTimeMs: now,
      upcoming: [hostTrackB],
      pendingRequests: [
        {
          requestId: 'req-self-1',
          participantId: 'guest-2',
          displayName: 'Minh Khách',
          memberTag: '#8C2D',
          track: hostTrackB,
          createdAtMs: now,
        },
      ],
      members: [
        {
          id: 'host-1',
          displayName: 'Minh Host',
          memberTag: '#4F8A',
          avatarHue: 195,
          isHost: true,
          joinedAtMs: now,
          connected: true,
        },
        {
          id: 'guest-2',
          displayName: 'Minh Khách',
          memberTag: '#8C2D',
          avatarHue: 332,
          isHost: false,
          joinedAtMs: now,
          connected: true,
        },
      ],
      createdAtMs: now,
      updatedAtMs: now,
    };

    const withdrawBodies: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/api/account/session')) {
          return { ok: true, status: 200, json: async () => ({ user: null, favorites: [] }) } as Response;
        }
        if (url.includes('/api/jam/482-916/join')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              room: pausedRoomSnap,
              participantId: 'guest-2',
              participantToken: 'guest-paused-token-2',
            }),
          } as Response;
        }
        if (url.includes('/api/jam/482-916/request')) {
          const bodyStr = String(init?.body ?? '');
          withdrawBodies.push(bodyStr);
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              withdrawnRequestId: 'req-self-1',
              room: { ...pausedRoomSnap, pendingRequests: [] },
            }),
          } as Response;
        }
        return { ok: true, status: 200, json: async () => ({ room: pausedRoomSnap }) } as Response;
      }),
    );

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/jam/482916']}>
          <App />
        </MemoryRouter>,
      );
    });
    await flushLazy(() => Boolean(container.querySelector('[data-testid="jam-display-name-input"]')));

    const nameInput = container.querySelector<HTMLInputElement>('[data-testid="jam-display-name-input"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    await act(async () => {
      setter?.call(nameInput, 'Minh Khách');
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="jam-join-btn"]')!.click();
    });
    await flushLazy(() => Boolean(container.querySelector('[data-testid="jam-unlock-btn"]')));

    // Withdraw own pending request via Thu hồi button
    const withdrawBtn = container.querySelector<HTMLButtonElement>('[data-testid="jam-withdraw-request-btn"]')!;
    expect(withdrawBtn).not.toBeNull();
    await act(async () => {
      withdrawBtn.click();
    });
    expect(
      withdrawBodies.some(
        (b) => b.includes('queue_withdraw') && b.includes('req-self-1') && b.includes('guest-paused-token-2'),
      ),
    ).toBe(true);
    expect(container.querySelector('[data-testid="jam-my-pending"]')).toBeNull();

    // Unlock audio while Host is paused -> explicitly invokes pauseVideo() and does not start playing alone
    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="jam-unlock-btn"]')!.click();
    });
    await flushLazy(() => pauseVideoSpy.mock.calls.length > 0);
    expect(pauseVideoSpy).toHaveBeenCalled();

    // Host JamPanel unit check: ••• menu in Sắp phát moves track next, removes track, and plays now
    const { JamPanel } = await import('./JamPanel');
    const onPlayNow = vi.fn();
    const onMoveNext = vi.fn();
    const onRemoveQueue = vi.fn();
    const hostUnitRoom: JamRoomSnapshot = {
      ...pausedRoomSnap,
      playing: true,
      pendingRequests: [],
      upcoming: [hostTrackA, hostTrackB],
    };

    act(() => {
      root.render(
        <JamPanel
          room={hostUnitRoom}
          participantId="host-1"
          isHost={true}
          audioUnlocked={true}
          hasLocalTrackWarning={false}
          defaultDisplayName="Minh Host"
          curatedTracks={[hostTrackA, hostTrackB]}
          incomingReactions={[]}
          onCreateRoom={vi.fn()}
          onJoinRoom={vi.fn()}
          onLeaveRoom={vi.fn()}
          onUnlockAudio={vi.fn()}
          onResyncNow={vi.fn()}
          onContributeTrack={vi.fn()}
          onPlayUpcomingAt={onPlayNow}
          onMoveUpcomingToNext={onMoveNext}
          onRemoveUpcomingAt={onRemoveQueue}
          onToggleFavorite={vi.fn()}
          onNavigate={vi.fn()}
          onSendReaction={vi.fn()}
          onClose={vi.fn()}
        />,
      );
    });

    const moreBtns = [...container.querySelectorAll<HTMLButtonElement>('[data-testid="jam-upcoming-more-btn"]')];
    expect(moreBtns).toHaveLength(2);

    // Open menu on 2nd upcoming item (index 1) -> "Đưa lên phát tiếp theo"
    await act(async () => {
      moreBtns[1]!.click();
    });
    const moveNextItem = [...document.body.querySelectorAll<HTMLButtonElement>('[data-testid="jam-more-popover"] [role="menuitem"]')].find(
      (b) => b.textContent?.includes('Đưa lên phát tiếp theo'),
    )!;
    expect(moveNextItem).toBeTruthy();
    await act(async () => {
      moveNextItem.click();
    });
    expect(onMoveNext).toHaveBeenCalledWith(1, expect.objectContaining({ id: hostTrackB.id }));

    // Reopen menu -> "Xóa khỏi hàng đợi phòng"
    await act(async () => {
      moreBtns[1]!.click();
    });
    const removeItem = [...document.body.querySelectorAll<HTMLButtonElement>('[data-testid="jam-more-popover"] [role="menuitem"]')].find(
      (b) => b.textContent?.includes('Xóa khỏi hàng đợi phòng'),
    )!;
    expect(removeItem).toBeTruthy();
    await act(async () => {
      removeItem.click();
    });
    expect(onRemoveQueue).toHaveBeenCalledWith(1, expect.objectContaining({ id: hostTrackB.id }));

    // Reopen menu -> "Phát ngay cho cả phòng"
    await act(async () => {
      moreBtns[0]!.click();
    });
    const playNowItem = [...document.body.querySelectorAll<HTMLButtonElement>('[data-testid="jam-more-popover"] [role="menuitem"]')].find(
      (b) => b.textContent?.includes('Phát ngay cho cả phòng'),
    )!;
    expect(playNowItem).toBeTruthy();
    await act(async () => {
      playNowItem.click();
    });
    expect(onPlayNow).toHaveBeenCalledWith(0, expect.objectContaining({ id: hostTrackA.id }));
  }, 15000);
});
