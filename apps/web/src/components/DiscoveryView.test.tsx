// @vitest-environment happy-dom
import type { Track } from '@swmusic/contracts';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import { DiscoveryView } from './DiscoveryView';
import { SPOTIFY_VPOP_HITS } from '../data/curatedTracks';

const licensedTrack: Track = {
  id: 'incompetech:USUAN2300003',
  provider: 'incompetech',
  title: 'Morning',
  artist: 'Kevin MacLeod',
  duration_ms: 153_000,
  streamable: true,
  stream_url: '/music/incompetech/USUAN2300003.mp3',
  source_url: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN2300003',
  artwork_url: null,
};

it('routes play actions to native audio and links to the personal library', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  const root = createRoot(host);
  const onPlayAudio = vi.fn();
  const onPlayRadio = vi.fn();

  try {
    act(() => root.render(<MemoryRouter>
      <DiscoveryView tracks={[licensedTrack]} onPlayAudio={onPlayAudio} onPlayRadio={onPlayRadio} />
    </MemoryRouter>));

    expect(host.querySelector('a[href="/library"]')?.textContent).toContain('Nhập tệp nhạc');
    expect(host.querySelector('iframe, a[href*="youtube.com"]')).toBeNull();

    const playTrack = host.querySelector<HTMLButtonElement>('button[aria-label="Phát Morning của Kevin MacLeod"]');
    const playRadio = host.querySelector<HTMLButtonElement>('.discovery-radio-play');
    expect(playTrack).not.toBeNull();
    expect(playRadio).not.toBeNull();

    act(() => playTrack?.click());
    expect(onPlayAudio).toHaveBeenCalledExactlyOnceWith(licensedTrack);
    expect(onPlayRadio).not.toHaveBeenCalled();

    act(() => playRadio?.click());
    expect(onPlayRadio).toHaveBeenCalledOnce();
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('renders filter pills and shows teaser banner for guest accounts', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  const root = createRoot(host);
  const onPlayYouTube = vi.fn();

  try {
    act(() => root.render(<MemoryRouter>
      <DiscoveryView onPlayYouTube={onPlayYouTube} />
    </MemoryRouter>));

    // Single filter bar only (no redundant Daily Mix mood bar)
    expect(host.querySelectorAll('.daily-mix-mood-bar')).toHaveLength(0);
    expect(host.querySelectorAll('.discovery-filter-bar')).toHaveLength(1);

    // Daily Mix cards show at most 2 compact text lines (title + subtitle)
    expect(host.querySelectorAll('.daily-mix-reason')).toHaveLength(0);
    expect(host.querySelectorAll('.daily-mix-preview')).toHaveLength(0);
    expect(host.querySelectorAll('.daily-mix-card').length).toBe(4);

    // Filter pills rendered
    const pills = host.querySelectorAll('.discovery-filter-pill');
    expect(pills.length).toBeGreaterThanOrEqual(5);
    expect(host.textContent).toContain('Tất cả');
    expect(host.textContent).toContain('V-Pop');

    // Guest teaser banner is shown
    expect(host.querySelector('.discovery-auth-teaser')).not.toBeNull();
    expect(host.querySelector('.discovery-auth-teaser-btn')?.textContent).toContain('Đăng nhập ngay');

    // Clicking K-Pop filter pill
    const kpopBtn = Array.from(pills).find((p) => p.textContent?.includes('K-Pop')) as HTMLButtonElement | undefined;
    expect(kpopBtn).toBeDefined();
    act(() => kpopBtn?.click());

    // Active pill changes
    expect(kpopBtn?.classList.contains('active')).toBe(true);
    // K-Pop shelf should be displayed
    expect(host.textContent).toContain('K-Pop & Asian Wave');
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('renders personalized recommendations when user is logged in', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  const root = createRoot(host);
  const onPlayYouTube = vi.fn();
  const testUser = { id: 'usr_1', email: 'user@example.com', displayName: 'Huy' };
  const favTrack = SPOTIFY_VPOP_HITS.tracks[0]; // Hoàng Dũng

  try {
    act(() => root.render(<MemoryRouter>
      <DiscoveryView
        user={testUser}
        favorites={[favTrack]}
        onPlayYouTube={onPlayYouTube}
      />
    </MemoryRouter>));

    // Personalized greeting
    expect(host.querySelector('header h1')?.textContent).toContain('Huy');

    // Guest teaser banner is NOT shown
    expect(host.querySelector('.discovery-auth-teaser')).toBeNull();

    // Personalized shelf "Dành riêng cho Huy" is displayed
    expect(host.textContent).toContain('Dành riêng cho Huy');
    expect(host.querySelector('.discovery-personalized-badge')?.textContent).toContain('Cá nhân hóa');
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
