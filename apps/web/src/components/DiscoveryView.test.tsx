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

    expect(host.querySelector('.discovery-greeting-subtitle')?.textContent).toBe('Tuyển chọn theo nhịp nghe hôm nay');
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

    // Daily Mix Editorial Poster cards: 4 cards with 01-04 numbers, counts, and dynamic artist copy
    expect(host.querySelectorAll('.daily-mix-reason')).toHaveLength(0);
    expect(host.querySelectorAll('.daily-mix-preview')).toHaveLength(0);
    const mixCards = host.querySelectorAll('.daily-mix-card');
    expect(mixCards.length).toBe(4);
    expect([...host.querySelectorAll('.daily-mix-poster-num')].map((el) => el.textContent)).toEqual([
      '01',
      '02',
      '03',
      '04',
    ]);
    expect(host.querySelectorAll('.daily-mix-count')).toHaveLength(4);
    const mixThemes = [...host.querySelectorAll('.daily-mix-theme')];
    expect(mixThemes).toHaveLength(4);
    for (const themeEl of mixThemes) {
      expect((themeEl.textContent ?? '').trim().length).toBeGreaterThan(0);
    }
    const firstMixDesc = mixThemes[0]?.textContent ?? '';
    expect(firstMixDesc).toContain(',');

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

it('keeps artist shelves isolated on reroll, avoids A-B loops on personalized reroll, hides reroll on recently played, and persists Daily Mix', () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.localStorage.clear();
  const host = document.createElement('div');
  const root = createRoot(host);
  const testUser = { id: 'usr_reroll', email: 'reroll@example.com', displayName: 'Khánh' };
  const onPlayYouTube = vi.fn();
  const recentA: Track = SPOTIFY_VPOP_HITS.tracks[0];
  const recentB: Track = {
    id: 'kpop_recent',
    youtube_id: 'Y8JFxS1HlDo',
    title: 'LOVE DIVE',
    artist: 'IVE',
    duration_ms: 177000,
    provider: 'youtube',
    source_url: 'https://www.youtube.com/watch?v=Y8JFxS1HlDo',
    streamable: false,
    artwork_url: null,
  };

  try {
    act(() => root.render(<MemoryRouter>
      <DiscoveryView
        user={testUser}
        favorites={[recentA]}
        recentPlayed={[recentA]}
        onPlayYouTube={onPlayYouTube}
      />
    </MemoryRouter>));

    // Switch to 'Quốc tế' pill or inspect doja_cat_hits if present on 'all'
    const getTitlesAndArtists = (carouselId: string) => {
      const el = host.querySelector(carouselId);
      const titles = [...(el?.querySelectorAll('.discovery-track-info strong') ?? [])].map((n) => n.textContent?.trim() ?? '');
      const artists = [...(el?.querySelectorAll('.discovery-track-info small') ?? [])].map((n) => n.textContent?.trim() ?? '');
      return { titles, artists };
    };

    // Assert artist shelf isolation across 5 rerolls on doja_cat_hits
    const allDojaRerollBtn = host.querySelector('#shelf-doja_cat_hits')?.closest('section')?.querySelector<HTMLButtonElement>('.discovery-shelf-btn');
    if (allDojaRerollBtn) {
      for (let i = 0; i < 5; i++) {
        act(() => allDojaRerollBtn.click());
        const { artists } = getTitlesAndArtists('#carousel-doja_cat_hits');
        expect(artists.length).toBeGreaterThan(0);
        for (const artist of artists) {
          expect(artist.toLowerCase()).toContain('doja cat');
        }
      }
    }

    // Check anti A<->B loop on user_personalized_mix across 3 consecutive rerolls
    const personalizedReroll = host.querySelector('#shelf-user_personalized_mix')?.closest('section')?.querySelector<HTMLButtonElement>('.discovery-shelf-btn')!;
    expect(personalizedReroll).not.toBeNull();
    const b0 = getTitlesAndArtists('#carousel-user_personalized_mix').titles;
    act(() => personalizedReroll.click());
    const b1 = getTitlesAndArtists('#carousel-user_personalized_mix').titles;
    act(() => personalizedReroll.click());
    const b2 = getTitlesAndArtists('#carousel-user_personalized_mix').titles;
    expect(b1).not.toEqual(b0);
    expect(b2).not.toEqual(b1);
    expect(b2).not.toEqual(b0);

    // Daily Mix reroll changes mix tracks & persists variant cleanly in swmusic.daily-mix.v3 across reload
    const readMix1Queue = () => {
      const card = host.querySelector<HTMLButtonElement>('.daily-mix-card')!;
      onPlayYouTube.mockClear();
      act(() => card.click());
      return (onPlayYouTube.mock.calls[0]?.[0]?.queue ?? []).map((v: { id: string }) => v.id);
    };
    const mixBefore = readMix1Queue();
    const mixReroll = host.querySelector<HTMLButtonElement>('.daily-mixes-refresh')!;
    act(() => mixReroll.click());
    const mixAfter = readMix1Queue();
    expect(mixAfter).not.toEqual(mixBefore);
    const storedMix = JSON.parse(window.localStorage.getItem('swmusic.daily-mix.v3') ?? '{}');
    expect(storedMix.variant).toBe(1);

    // Switch to 'Dành cho bạn' tab -> recently_played_shelf must NOT show "Đổi gợi ý"
    const forYouTab = [...host.querySelectorAll<HTMLButtonElement>('.discovery-filter-pill')].find((b) =>
      b.textContent?.includes('Dành cho bạn'),
    )!;
    act(() => forYouTab.click());
    const recentShelfSection = host.querySelector('#shelf-recently_played_shelf')?.closest('section');
    expect(recentShelfSection).not.toBeNull();
    expect(recentShelfSection?.querySelector('.discovery-shelf-btn')).toBeNull();

    // Switch account -> profileSnapshot updates cleanly for new user
    const user2 = { id: 'usr_other', email: 'other@example.com', displayName: 'Ngọc' };
    act(() => root.render(<MemoryRouter>
      <DiscoveryView
        user={user2}
        favorites={[]}
        recentPlayed={[recentB]}
        onPlayYouTube={onPlayYouTube}
      />
    </MemoryRouter>));
    expect(host.querySelector('header h1')?.textContent).toContain('Ngọc');
    const remountMix = readMix1Queue();
    expect(remountMix).toEqual(mixAfter);

    // Active Mix playing state shows Pause icon and toggles playback on click
    const onTogglePlayback = vi.fn();
    act(() => root.render(<MemoryRouter>
      <DiscoveryView
        user={user2}
        favorites={[]}
        recentPlayed={[recentB]}
        onPlayYouTube={onPlayYouTube}
        activeQueueName="Daily Mix 1"
        activeTrackId={mixAfter[0]}
        activePlaying={true}
        onTogglePlayback={onTogglePlayback}
      />
    </MemoryRouter>));
    const playingCard = host.querySelector<HTMLButtonElement>('.daily-mix-card.is-playing')!;
    expect(playingCard).not.toBeNull();
    expect(playingCard.dataset.playing).toBe('true');
    expect(playingCard.querySelector('.daily-mix-pause-icon')).not.toBeNull();
    onPlayYouTube.mockClear();
    act(() => playingCard.click());
    expect(onTogglePlayback).toHaveBeenCalledOnce();
    expect(onPlayYouTube).not.toHaveBeenCalled();

    // Editorial Home (Spotlight Hero + Quick-Resume Strip + 16:10 Feature Cards + 2-Column Tracklist)
    expect(host.querySelectorAll('.quick-pick-card')).toHaveLength(0);
    expect(host.querySelector('.editorial-hero')).not.toBeNull();
    expect(host.querySelector('.editorial-hero-play')?.textContent).toContain('Nghe ngay');
    expect(host.querySelectorAll('.editorial-feature-card')).toHaveLength(3);
    expect(host.querySelector('.editorial-tracklist-grid')).not.toBeNull();
    expect(host.querySelector('.editorial-track-num')?.textContent).toContain('01');
    const getEditorialTableTitles = () =>
      [...host.querySelectorAll('#carousel-editorial_picks .editorial-track-info strong')].map((el) => el.textContent?.trim() ?? '');
    const tableBefore = getEditorialTableTitles();
    expect(tableBefore).toHaveLength(8);
    const tableRerollBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Làm mới kệ Bản thu chọn lọc hôm nay"]')!;
    expect(tableRerollBtn).not.toBeNull();
    act(() => tableRerollBtn.click());
    expect(getEditorialTableTitles()).not.toEqual(tableBefore);

    // Clicking an active .editorial-track-row toggles playback even when activeQueueName came from another album/mix
    const firstEditorialRow = host.querySelector<HTMLButtonElement>('#carousel-editorial_picks .editorial-track-row')!;
    onPlayYouTube.mockClear();
    act(() => firstEditorialRow.click());
    const clickedRowYtId = onPlayYouTube.mock.calls[0]?.[0]?.id as string;
    expect(clickedRowYtId).toBeTruthy();

    onTogglePlayback.mockClear();
    onPlayYouTube.mockClear();
    act(() => root.render(<MemoryRouter>
      <DiscoveryView
        user={user2}
        favorites={[]}
        recentPlayed={[recentB]}
        onPlayYouTube={onPlayYouTube}
        activeQueueName="CITOPIA"
        activeTrackId={clickedRowYtId}
        activePlaying={true}
        onTogglePlayback={onTogglePlayback}
      />
    </MemoryRouter>));
    const activeEditorialRow = host.querySelector<HTMLButtonElement>('#carousel-editorial_picks .editorial-track-row.is-active')!;
    expect(activeEditorialRow).not.toBeNull();
    act(() => activeEditorialRow.click());
    expect(onTogglePlayback).toHaveBeenCalledOnce();
    expect(onPlayYouTube).not.toHaveBeenCalled();

    // Restore Daily Mix 1 active state for quick-chip assertion below
    act(() => root.render(<MemoryRouter>
      <DiscoveryView
        user={user2}
        favorites={[]}
        recentPlayed={[recentB]}
        onPlayYouTube={onPlayYouTube}
        activeQueueName="Daily Mix 1"
        activeTrackId={mixAfter[0]}
        activePlaying={true}
        onTogglePlayback={onTogglePlayback}
      />
    </MemoryRouter>));

    const quickChips = host.querySelectorAll('.editorial-quick-chip');
    expect(quickChips).toHaveLength(4);
    expect(quickChips[0].textContent).toContain('Bài hát yêu thích');
    const activeQuickEq = host.querySelector('.editorial-quick-chip.is-active .sw-eq-bars');
    expect(activeQuickEq?.getAttribute('data-playing')).toBe('true');

    const washEl = host.querySelector<HTMLElement>('.discovery-top-wash')!;
    expect(washEl).not.toBeNull();
    act(() => {
      quickChips[0].dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });
    expect(washEl.style.getPropertyValue('--home-wash-rgb')).toBe('79, 70, 229');
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});

it('renders artist_release_radar + artistSpotlightShelf for users with history, merges online artist-radar tracks, and rotates on reroll without calling network for guests', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.localStorage.clear();
  const host = document.createElement('div');
  const root = createRoot(host);
  const onPlayYouTube = vi.fn();

  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('/api/recommendations/artist-radar')) {
      const isVariant1 = url.includes('variant=1');
      return new Response(
        JSON.stringify({
          ok: true,
          items: [
            {
              id: isVariant1 ? 'yt-radarVar111' : 'yt-radarVar000',
              provider: 'youtube',
              youtube_id: isVariant1 ? 'radarVar111' : 'radarVar000',
              title: isVariant1 ? 'Bài Mới Vòng 2' : 'Bài Mới Phát Hành',
              artist: 'Hoàng Dũng',
              album: 'Mới phát hành',
              duration_ms: 215000,
              source_url: 'https://www.youtube.com/watch?v=radarVar000',
              artwork_url: 'https://i.ytimg.com/vi/radarVar000/hqdefault.jpg',
              streamable: false,
              analytics_allowed: false,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response(JSON.stringify({ ok: false }), { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);

  try {
    // 1. Guest with no history: no artist_release_radar shelf and ZERO fetch calls
    await act(async () => root.render(<MemoryRouter>
      <DiscoveryView onPlayYouTube={onPlayYouTube} />
    </MemoryRouter>));
    expect(host.querySelector('#shelf-artist_release_radar')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    // 2. User with Hoàng Dũng listening history: shows Release Radar + Tâm điểm: Hoàng Dũng and merges online tracks
    const testUser = { id: 'usr_radar', email: 'radar@example.com', displayName: 'Linh' };
    const favTrack = SPOTIFY_VPOP_HITS.tracks[0]; // Hoàng Dũng

    await act(async () => root.render(<MemoryRouter>
      <DiscoveryView
        user={testUser}
        favorites={[favTrack]}
        recentPlayed={[favTrack]}
        onPlayYouTube={onPlayYouTube}
      />
    </MemoryRouter>));

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const radarHeading = host.querySelector('#shelf-artist_release_radar');
    expect(radarHeading?.textContent).toBe('Mới phát hành từ nghệ sĩ bạn nghe');
    expect(host.textContent).toContain(`Tâm điểm: ${favTrack.artist}`);
    expect(fetchMock).toHaveBeenCalled();
    expect(String(fetchMock.mock.calls[0][0])).toContain('/api/recommendations/artist-radar?');
    expect(String(fetchMock.mock.calls[0][0])).toContain('variant=0');

    const radarCarousel = host.querySelector('#carousel-artist_release_radar');
    expect(radarCarousel?.textContent).toContain('Bài Mới Phát Hành');

    // 3. Clicking "Đổi gợi ý" on artist_release_radar increments variant to 1 and rotates tracks
    const radarRerollBtn = radarHeading?.closest('section')?.querySelector<HTMLButtonElement>('.discovery-shelf-btn');
    expect(radarRerollBtn).not.toBeNull();
    await act(async () => {
      radarRerollBtn?.click();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    const variant1Call = fetchMock.mock.calls.find((call) => String(call[0]).includes('variant=1'));
    expect(variant1Call).toBeDefined();
    expect(host.querySelector('#carousel-artist_release_radar')?.textContent).toContain('Bài Mới Vòng 2');
  } finally {
    act(() => root.unmount());
    vi.unstubAllGlobals();
  }
});
