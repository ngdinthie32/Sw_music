// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@swmusic/contracts';
import App from '../App';
import { CommandPaletteSearch } from './CommandPaletteSearch';
import { TopbarSearch } from './TopbarSearch';
import { SearchResultsPage } from './SearchResultsPage';
import { clearOnlineSearchCache, filterOnlineSearchResults, readRichRecentSearches, scoreField } from './useUnifiedSearch';
import { normalizeMusicQuery } from '../data/openCatalog';
import type { AlbumDetailData } from './AlbumDetailView';

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

const sampleAlbum: AlbumDetailData = {
  release_id: 'album_citopia',
  release_title: 'CITOPIA',
  artist_name: 'Phùng Khánh Linh',
  release_type: 'album',
  release_date: '2022-11-11',
  cover_url: 'https://upload.wikimedia.org/wikipedia/vi/5/59/Citopia.webp',
  dominant_color_hex: '#ec4899',
  category: 'vpop',
  total_tracks: 1,
  swmusic_tracks_count: 1,
  total_duration_ms: 191000,
  total_album_plays: 1000,
  max_track_plays: 1000,
  top_track_title: 'căn gác mùa hè',
  hit_concentration_ratio_pct: null,
  concentration_tier: 'Phân bổ đều',
  tracks: [
    {
      release_track_id: 'citopia_1',
      disc_number: 1,
      track_number: 1,
      recording_id: 'rec_1',
      title: 'căn gác mùa hè',
      artist: 'Phùng Khánh Linh',
      duration_ms: 191000,
      play_count: 1000,
      provider: 'youtube',
      provider_track_id: 'lGutm8BT84Q',
      source_page_url: 'https://www.youtube.com/watch?v=lGutm8BT84Q',
    },
  ],
};

const sampleCuratedTrack: Track = {
  id: 'yt-lGutm8BT84Q',
  youtube_id: 'lGutm8BT84Q',
  provider: 'youtube',
  title: 'căn gác mùa hè',
  artist: 'Phùng Khánh Linh',
  album: 'CITOPIA',
  duration_ms: 191000,
  source_url: 'https://www.youtube.com/watch?v=lGutm8BT84Q',
  artwork_url: 'https://i.ytimg.com/vi/lGutm8BT84Q/hqdefault.jpg',
  streamable: true,
};

const sampleDuplicateOnlineTrack: Track = {
  id: 'online-lGutm8BT84Q',
  youtube_id: 'lGutm8BT84Q',
  provider: 'youtube',
  title: 'căn gác mùa hè (Official MV)',
  artist: 'Phùng Khánh Linh',
  duration_ms: 191000,
  source_url: 'https://www.youtube.com/watch?v=lGutm8BT84Q',
  artwork_url: 'https://i.ytimg.com/vi/lGutm8BT84Q/hqdefault.jpg',
  streamable: true,
};

const longTitleTrack: Track = {
  id: 'yt-long120chars',
  youtube_id: 'long120char',
  provider: 'youtube',
  title: `Bài Hát ${'Tiêu Đề Rất Dài '.repeat(10)}Bản Mở Rộng Đặc Biệt`,
  artist: 'Phùng Khánh Linh',
  album: 'CITOPIA',
  duration_ms: 215000,
  source_url: 'https://www.youtube.com/watch?v=long120char',
  artwork_url: 'https://i.ytimg.com/vi/long120char/hqdefault.jpg',
  streamable: true,
};

describe('CommandPaletteSearch, TopbarSearch & SearchResultsPage', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    localStorage.clear();
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    localStorage.clear();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('uses distinct Topbar dropdown (2-col hints, no .cp-badge, footer link) and keeps Ctrl+K isolated & history-free', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ user: null, albums: [] }),
    }));

    await act(async () => {
      root.render(
        <MemoryRouter>
          <App />
        </MemoryRouter>
      );
    });

    expect(container.querySelector('.topbar-queue-btn')).toBeNull();
    expect(container.querySelector('.topbar-queue-badge')).toBeNull();
    expect(container.querySelector('.topbar-search-kbd')).toBeNull();
    expect(container.querySelector('.player-queue-toggle')).not.toBeNull();
    expect(container.querySelector('dialog.cmd-palette')).toBeNull();

    const topbarInput = container.querySelector<HTMLInputElement>('#music-search')!;
    expect(topbarInput).not.toBeNull();

    // Typing into Topbar opens Spotify-style dropdown with NO .cp-badge and NO Shift+Enter hint
    act(() => {
      topbarInput.focus();
      setInputValue(topbarInput, 'CITOPIA');
    });

    const dropdown = container.querySelector('#topbar-search-dropdown')!;
    expect(dropdown).not.toBeNull();
    expect(container.querySelector('dialog.cmd-palette')).toBeNull();
    expect(dropdown.querySelectorAll('.cp-badge')).toHaveLength(0);
    const hintsText = dropdown.querySelector('.cp-hints')?.textContent ?? '';
    expect(hintsText).toContain('Enter');
    expect(hintsText).toContain('Tìm kiếm');
    expect(hintsText).not.toContain('Shift');
    expect(hintsText).not.toContain('Phát ngay');
    expect(dropdown.querySelector('.cp-footer-link')?.textContent).toContain('Xem tất cả kết quả cho “CITOPIA”');

    // No row is highlighted by default (activeIndex = -1)
    expect(dropdown.querySelectorAll('.cmd-palette-row.is-active')).toHaveLength(0);

    const recentBeforeCtrlK = localStorage.getItem('swmusic.recent-searches');

    // Open Ctrl+K -> starts empty (''), preserves .cp-badge and 3-column hints, never writes history
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
    });

    const dialog = container.querySelector<HTMLDialogElement>('dialog.cmd-palette')!;
    expect(dialog).not.toBeNull();
    expect(container.querySelector('#topbar-search-dropdown')).toBeNull();
    expect(dialog.querySelector('.cp-hints')?.textContent).toContain('Shift');

    const paletteInput = dialog.querySelector<HTMLInputElement>('#cmd-palette-search')!;
    expect(paletteInput.value).toBe('');

    act(() => {
      setInputValue(paletteInput, 'CITOPIA');
    });
    expect(dialog.querySelectorAll('.cp-badge').length).toBeGreaterThan(0);

    // Click row in Ctrl+K -> still does NOT persist to swmusic.recent-searches or change #music-search
    act(() => {
      dialog.querySelector<HTMLButtonElement>('.cmd-palette-row .cp-row-btn')?.click();
    });
    expect(container.querySelector('dialog.cmd-palette')).toBeNull();
    expect(topbarInput.value).toBe('CITOPIA');
    expect(localStorage.getItem('swmusic.recent-searches')).toBe(recentBeforeCtrlK);

    // Reopen Ctrl+K -> input is wiped back to ''
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    expect(container.querySelector<HTMLInputElement>('dialog.cmd-palette #cmd-palette-search')?.value).toBe('');
  }, 15_000);

  it('navigates to /search?q=... with Top Result card when pressing Enter directly in Topbar search', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ user: null, albums: [] }),
    }));

    await act(async () => {
      root.render(
        <MemoryRouter>
          <App />
        </MemoryRouter>
      );
    });

    const topbarInput = container.querySelector<HTMLInputElement>('#music-search')!;
    act(() => {
      topbarInput.focus();
      setInputValue(topbarInput, 'CITOPIA');
    });

    // Press Enter without ArrowDown -> navigates to /search?q=CITOPIA and shows SearchResultsPage
    await act(async () => {
      topbarInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await vi.dynamicImportSettled();
      await Promise.resolve();
    });

    expect(container.querySelector('#topbar-search-dropdown')).toBeNull();
    expect(container.querySelector('.sr-page')).not.toBeNull();
    expect(container.querySelector('#sr-top-heading')?.textContent).toBe('Kết quả hàng đầu');
    expect(container.querySelector('.sr-top-card')?.textContent).toContain('CITOPIA');
    expect([...container.querySelectorAll('.filter-tab')].map((el) => el.textContent)).toEqual([
      'Tất cả',
      'Bài hát',
      'Album',
      'Thư viện',
    ]);
    expect(readRichRecentSearches()[0]).toMatchObject({ kind: 'query', query: 'CITOPIA' });
  }, 15_000);

  it('saves rich metadata into swmusic.recent-searches when clicking an item from Topbar and supports empty /search BrowseGenres', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ user: null, albums: [] }),
    }));

    // Empty /search shows BrowseGenres
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/search']}>
          <App />
        </MemoryRouter>
      );
    });
    expect(container.querySelector('.sr-page .genre-browse')).not.toBeNull();

    const topbarInput = container.querySelector<HTMLInputElement>('#music-search')!;
    act(() => {
      topbarInput.focus();
      setInputValue(topbarInput, 'CITOPIA');
    });

    // Click first match in Topbar dropdown (Album CITOPIA)
    act(() => {
      container.querySelector<HTMLButtonElement>('#topbar-search-dropdown .cmd-palette-row .cp-row-btn')?.click();
    });

    expect(container.querySelector('#topbar-search-dropdown')).toBeNull();
    const stored = readRichRecentSearches();
    expect(stored[0]).toMatchObject({
      kind: 'album',
      title: 'CITOPIA',
    });
    expect(stored[0].subtitle).toContain('Album ·');
    expect(stored[0].artwork).toBeTruthy();

    // Clear input with × button -> displays rich recent item with artwork & remove button
    act(() => {
      container.querySelector<HTMLButtonElement>('.topbar-search-clear')?.click();
    });

    const recentDropdown = container.querySelector('#topbar-search-dropdown')!;
    expect(recentDropdown.querySelector('.cmd-palette-row.is-recent .cp-thumb img')).not.toBeNull();
    expect(recentDropdown.querySelector('.cp-clear-all')?.textContent).toBe('Xóa tất cả');

    // Outside click dismisses dropdown
    act(() => {
      document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    });
    expect(container.querySelector('#topbar-search-dropdown')).toBeNull();
  }, 15_000);

  it('maintains CommandPaletteSearch keyboard wrapping, Shift+Enter, youtube_id deduplication, and long title structure', () => {
    const onPlayTrack = vi.fn();
    const onPlayYouTube = vi.fn();
    const onPlayAlbum = vi.fn();
    const onAddToQueue = vi.fn();
    const onOpenAlbum = vi.fn();
    const onClose = vi.fn();

    act(() => {
      root.render(
        <CommandPaletteSearch
          isOpen={true}
          initialQuery="CITOPIA"
          onClose={onClose}
          albums={[sampleAlbum]}
          curatedTracks={[sampleCuratedTrack, longTitleTrack]}
          libraryTracks={[]}
          onlineTracks={[sampleDuplicateOnlineTrack]}
          isSearchingOnline={false}
          onPlayTrack={onPlayTrack}
          onPlayYouTube={onPlayYouTube}
          onPlayAlbum={onPlayAlbum}
          onAddToQueue={onAddToQueue}
          onOpenAlbum={onOpenAlbum}
        />
      );
    });

    const rows = container.querySelectorAll('.cmd-palette-row');
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows[0].classList.contains('is-active')).toBe(true);
    expect(rows[0].textContent).toContain('CITOPIA');
    expect(rows[0].textContent).toContain('Album');

    const songTitles = [...container.querySelectorAll('.cmd-palette-title')].map((el) => el.textContent);
    expect(songTitles.filter((t) => t?.includes('căn gác mùa hè'))).toHaveLength(1);

    const longRow = [...rows].find((row) => (row.querySelector('.cmd-palette-title')?.textContent?.length ?? 0) > 100);
    expect(longRow).not.toBeUndefined();
    expect(longRow!.querySelector('.cp-row-btn .cp-meta .cmd-palette-title')).not.toBeNull();
    expect(longRow!.querySelector('.cp-end .cp-add')).not.toBeNull();
    expect(longRow!.querySelector('.cp-end .cp-badge')?.textContent).toBe('Bài hát');

    const input = container.querySelector<HTMLInputElement>('#cmd-palette-search')!;

    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    });
    expect(container.querySelectorAll('.cmd-palette-row')[1].classList.contains('is-active')).toBe(true);

    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    });
    expect(container.querySelectorAll('.cmd-palette-row')[0].classList.contains('is-active')).toBe(true);

    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    expect(onOpenAlbum).toHaveBeenCalledExactlyOnceWith('album_citopia');
    expect(onClose).toHaveBeenCalledTimes(1);

    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true }));
    });
    expect(onPlayAlbum).toHaveBeenCalledTimes(1);

    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    });
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
    expect(onPlayYouTube).toHaveBeenCalledTimes(1);
    expect(onPlayYouTube.mock.calls[0][0].id).toBe('lGutm8BT84Q');
  });

  it('renders shimmer skeleton rows while searching online and keeps online junk filter working', () => {
    act(() => {
      root.render(
        <CommandPaletteSearch
          isOpen={true}
          initialQuery="new unknown song"
          onClose={vi.fn()}
          albums={[]}
          curatedTracks={[]}
          libraryTracks={[]}
          onlineTracks={[]}
          isSearchingOnline={true}
          onPlayTrack={vi.fn()}
          onPlayYouTube={vi.fn()}
          onAddToQueue={vi.fn()}
          onOpenAlbum={vi.fn()}
        />
      );
    });

    expect(container.querySelectorAll('.cmd-palette-skeleton-row').length).toBeGreaterThanOrEqual(3);

    const makeTrack = (id: string, title: string): Track => ({
      id,
      youtube_id: id,
      provider: 'youtube',
      title,
      artist: 'Phùng Khánh Linh',
      artwork_url: null,
      duration_ms: 200000,
      source_url: `https://www.youtube.com/watch?v=${id}`,
      streamable: true,
    });

    const items = [
      makeTrack('yt1', 'căn gác mùa hè (Official MV)'),
      makeTrack('yt2', 'căn gác mùa hè (Remix Vinahouse)'),
      makeTrack('yt3', 'căn gác mùa hè (Acoustic Cover)'),
      makeTrack('yt4', 'căn gác mùa hè - Karaoke Tone Nữ'),
      makeTrack('yt5', 'căn gác mùa hè Hot TikTok Version'),
      makeTrack('yt6', 'căn gác mùa hè 8D Audio'),
      makeTrack('yt7', 'căn gác mùa hè (Speed Up)'),
    ];

    expect(filterOnlineSearchResults(items, 'căn gác mùa hè').map((t) => t.id)).toEqual(['yt1', 'yt2', 'yt3']);
    expect(filterOnlineSearchResults(items, 'căn gác mùa hè remix').map((t) => t.id)).toEqual(['yt1', 'yt2', 'yt3']);
    expect(readRichRecentSearches()).toEqual([]);

    // Legacy string array migration check
    localStorage.setItem('swmusic.recent-searches', JSON.stringify(['Legacy Query']));
    expect(readRichRecentSearches()).toMatchObject([
      { kind: 'query', title: 'Legacy Query', subtitle: 'Tìm kiếm gần đây', query: 'Legacy Query' },
    ]);
  });

  it('matches compact/spaced Vietnamese & English apostrophe queries bidirectionally and matches albums by track title', () => {
    expect(normalizeMusicQuery("Don't Start Now")).toBe('dont start now');
    expect(normalizeMusicQuery("Taylor’s Version")).toBe('taylors version');

    const qDaDoi = normalizeMusicQuery('đã đời');
    expect(scoreField(qDaDoi.split(' '), qDaDoi, 'DADOI')).toBeGreaterThan(0);

    const qCompactDaDoi = normalizeMusicQuery('DADOI');
    expect(scoreField([qCompactDaDoi], qCompactDaDoi, 'Đã Đời')).toBeGreaterThan(0);

    const qDontStart = normalizeMusicQuery('dont start now');
    expect(scoreField(qDontStart.split(' '), qDontStart, "Don't Start Now")).toBe(120);

    const qTungQuen = normalizeMusicQuery('tungquen');
    expect(scoreField([qTungQuen], qTungQuen, 'Từng Quen')).toBeGreaterThan(0);

    const qNangTho = normalizeMusicQuery('nangtho');
    expect(scoreField([qNangTho], qNangTho, 'Nàng Thơ')).toBeGreaterThan(0);

    // Clicking an album's track title ("căn gác mùa hè") also surfaces CITOPIA in TopbarSearch
    act(() => {
      root.render(
        <TopbarSearch
          query="căn gác mùa hè"
          onQueryChange={vi.fn()}
          pathname="/"
          isPaletteOpen={false}
          recentSearches={[]}
          onSaveRecent={vi.fn()}
          onRemoveRecent={vi.fn()}
          onClearRecentAll={vi.fn()}
          onNavigateSearch={vi.fn()}
          albums={[sampleAlbum]}
          curatedTracks={[sampleCuratedTrack]}
          libraryTracks={[]}
          onPlayTrack={vi.fn()}
          onPlayYouTube={vi.fn()}
          onPlayAlbum={vi.fn()}
          onAddToQueue={vi.fn()}
          onOpenAlbum={vi.fn()}
        />
      );
    });
    act(() => {
      container.querySelector<HTMLInputElement>('#music-search')?.focus();
    });
    expect(container.querySelector('#topbar-search-dropdown')?.textContent).toContain('CITOPIA');
  });

  it('navigates to /search?q=<Artist> instead of playing YouTube when clicking an Artist in TopbarSearch', () => {
    const onNavigateSearch = vi.fn();
    const onPlayYouTube = vi.fn();
    const onPlayTrack = vi.fn();
    const onSaveRecent = vi.fn();

    act(() => {
      root.render(
        <TopbarSearch
          query="Phùng Khánh Linh"
          onQueryChange={vi.fn()}
          pathname="/"
          isPaletteOpen={false}
          recentSearches={[]}
          onSaveRecent={onSaveRecent}
          onRemoveRecent={vi.fn()}
          onClearRecentAll={vi.fn()}
          onNavigateSearch={onNavigateSearch}
          albums={[sampleAlbum]}
          curatedTracks={[sampleCuratedTrack]}
          libraryTracks={[]}
          onPlayTrack={onPlayTrack}
          onPlayYouTube={onPlayYouTube}
          onPlayAlbum={vi.fn()}
          onAddToQueue={vi.fn()}
          onOpenAlbum={vi.fn()}
        />
      );
    });

    act(() => {
      container.querySelector<HTMLInputElement>('#music-search')?.focus();
    });

    const artistBtn = Array.from(container.querySelectorAll<HTMLButtonElement>('#topbar-search-dropdown .cmd-palette-row .cp-row-btn')).find((btn) =>
      btn.querySelector('.cp-thumb.is-artist') !== null
    );
    expect(artistBtn).toBeTruthy();

    act(() => {
      artistBtn!.click();
    });

    expect(onNavigateSearch).toHaveBeenCalledExactlyOnceWith('Phùng Khánh Linh');
    expect(onPlayYouTube).not.toHaveBeenCalled();
    expect(onPlayTrack).not.toHaveBeenCalled();
    expect(onSaveRecent).toHaveBeenCalledTimes(1);
    expect(onSaveRecent.mock.calls[0][0].kind).toBe('artist');
  });

  it('displays API albums and synthesized ALBUM tags under Album tab in SearchResultsPage', async () => {
    clearOnlineSearchCache();
    const onPlayYouTube = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        ok: true,
        items: [
          {
            id: 'yt-dad11111111',
            youtube_id: 'dad11111111',
            provider: 'youtube',
            title: 'Đã Đời - Artist | ALBUM "DADOI"',
            artist: 'Artist Test',
            artwork_url: 'https://i.ytimg.com/vi/dad11111111/hqdefault.jpg',
            duration_ms: 210000,
            source_url: 'https://www.youtube.com/watch?v=dad11111111',
            streamable: false,
            analytics_allowed: false,
          }
        ],
        albums: [
          {
            id: 'OLAK5uy_LivePlaylist99',
            title: 'Live Playlist Album',
            artist: 'Artist Test',
            artwork_url: 'https://i.ytimg.com/vi/dad11111111/hqdefault.jpg',
            track_count: 8,
            source_url: 'https://www.youtube.com/playlist?list=OLAK5uy_LivePlaylist99',
          }
        ],
        providerStatus: 'ready',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    vi.useFakeTimers();

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={['/search?q=dadoi']}>
          <SearchResultsPage
            albums={[]}
            curatedTracks={[]}
            libraryTracks={[]}
            favorites={[]}
            onToggleFavorite={vi.fn()}
            onPlayTrack={vi.fn()}
            onPlayYouTube={onPlayYouTube}
            onPlayAlbum={vi.fn()}
            onAddToQueue={vi.fn()}
            onOpenAlbum={vi.fn()}
          />
        </MemoryRouter>
      );
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });

    const albumTab = Array.from(container.querySelectorAll<HTMLButtonElement>('.filter-tab')).find((btn) =>
      btn.textContent?.trim() === 'Album'
    )!;
    expect(albumTab).toBeTruthy();

    act(() => {
      albumTab.click();
    });

    const tabContent = container.querySelector('.sr-page')?.textContent ?? '';
    expect(tabContent).toContain('Live Playlist Album');
    expect(tabContent).toContain('DADOI');
  });
});
