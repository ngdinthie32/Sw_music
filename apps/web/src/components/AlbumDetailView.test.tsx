// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AlbumDetailView, type AlbumDetailData } from './AlbumDetailView';
import { getCuratedAlbumById } from '../data/curatedAlbums';

const mockAlbumData: AlbumDetailData = {
  release_id: 'e8b5a001-7b02-4c22-b06f-123456789001',
  release_title: 'Night Owl Sessions',
  artist_name: 'Luna Horizon',
  release_type: 'album',
  release_date: '2024-05-15',
  cover_url: 'https://example.com/cover.jpg',
  dominant_color_hex: '#7E57C2',
  total_tracks: 3,
  total_duration_ms: 552000,
  total_album_plays: 940,
  max_track_plays: 520,
  top_track_title: 'Stale Cookies Still Taste Pretty Good',
  hit_concentration_ratio_pct: 55.32,
  concentration_tier: 'Hit-Driven Album (Phụ thuộc bài Hit)',
  tracks: [
    {
      release_track_id: 'rt-1',
      disc_number: 1,
      track_number: 1,
      recording_id: 'rec-1',
      title: 'Stale Cookies Still Taste Pretty Good',
      artist: 'Luna Horizon',
      duration_ms: 186000,
      play_count: 520,
      provider: 'audius',
      provider_track_id: 'rbJ25aY',
      source_page_url: 'https://audius.co/tracks/rbJ25aY',
      stream_url: 'https://api.audius.co/v1/tracks/rbJ25aY/stream',
      license_type: 'Fixture license',
      license_url: 'https://example.com/test-license'
    },
    {
      release_track_id: 'rt-2',
      disc_number: 1,
      track_number: 2,
      recording_id: 'rec-2',
      title: 'Cold Coffee & Warm Blanket',
      artist: 'Luna Horizon',
      duration_ms: 172000,
      play_count: 240,
      provider: 'audius',
      provider_track_id: 'cold_coffee',
      source_page_url: 'https://audius.co/tracks/cold_coffee',
      stream_url: 'https://audius.co/stream/cold_coffee'
    },
    {
      release_track_id: 'rt-3',
      disc_number: 1,
      track_number: 3,
      recording_id: 'rec-3',
      title: 'Midnight Stroll',
      artist: 'Luna Horizon',
      duration_ms: 194000,
      play_count: 180,
      provider: 'audius',
      provider_track_id: 'midnight_stroll',
      source_page_url: 'https://audius.co/tracks/midnight_stroll',
      stream_url: 'https://audius.co/stream/midnight_stroll'
    }
  ]
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});

describe('AlbumDetailView', () => {
  it('plays YouTube album tracks directly in-app instead of forcing external links', () => {
    const onPlayQueue = vi.fn();
    const onAddToQueue = vi.fn();
    const externalAlbum = {
      ...mockAlbumData,
      tracks: [
        {...mockAlbumData.tracks[0], provider: 'youtube' as const, provider_track_id: 'zoEtcR5EW08'},
        {...mockAlbumData.tracks[1], provider: 'youtube' as const, provider_track_id: 'X5KvHXWPYm4'}
      ]
    };
    act(() => {
      root.render(createElement(MemoryRouter, null, createElement(AlbumDetailView, {
        initialData: externalAlbum, onPlayQueue, onAddToQueue
      })));
    });
    const heroPlay = host.querySelector<HTMLButtonElement>('.btn-hero-play');
    expect(heroPlay).not.toBeNull();
    expect(host.querySelectorAll('.track-action-btn')).toHaveLength(2);
    expect(host.querySelectorAll('.album-track-info > a')).toHaveLength(0);
    const trackButtons = host.querySelectorAll<HTMLButtonElement>('.album-track-info > button');
    expect(trackButtons).toHaveLength(2);
    expect(trackButtons[0].dataset.trackId).toBe('yt-zoEtcR5EW08');
    expect(trackButtons[1].dataset.trackId).toBe('yt-X5KvHXWPYm4');

    act(() => {
      heroPlay!.click();
    });
    expect(onPlayQueue).toHaveBeenCalledTimes(1);
    expect(onPlayQueue.mock.calls[0][3]).toBe(true);

    act(() => {
      trackButtons[1].click();
    });
    expect(onPlayQueue).toHaveBeenCalledTimes(2);
    expect(onPlayQueue.mock.calls[1][0].id).toBe('yt-X5KvHXWPYm4');
    expect(onPlayQueue.mock.calls[1][3]).toBe(false);
  });

  it('renders album and tracks while omitting unverified seeded popularity metrics', () => {
    act(() => {
      root.render(
        createElement(
          MemoryRouter,
          null,
          createElement(AlbumDetailView, { initialData: mockAlbumData })
        )
      );
    });

    const text = host.textContent ?? '';
    expect(text).toContain('Night Owl Sessions');
    expect(text).toContain('Luna Horizon');
    expect(text).toContain('3 bài hát');
    expect(text).not.toContain('Hit Concentration');
    expect(text).not.toContain('55.3%');
    expect(text).toContain('Stale Cookies Still Taste Pretty Good');
    expect(text).toContain('Cold Coffee & Warm Blanket');
    expect(text).toContain('Midnight Stroll');
  });

  it('triggers onPlayTrack with context album_detail when clicking Play Album', () => {
    const playTrackSpy = vi.fn();

    act(() => {
      root.render(
        createElement(
          MemoryRouter,
          null,
          createElement(AlbumDetailView, {
            initialData: mockAlbumData,
            onPlayTrack: playTrackSpy
          })
        )
      );
    });

    const playBtn = Array.from(host.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Phát các bài có audio')
    );
    expect(playBtn).toBeDefined();

    act(() => {
      playBtn!.click();
    });

    expect(playTrackSpy).toHaveBeenCalledTimes(1);
    expect(playTrackSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'rbJ25aY',
        title: 'Stale Cookies Still Taste Pretty Good'
      }),
      {
        context_type: 'album_detail',
        context_id: 'e8b5a001-7b02-4c22-b06f-123456789001',
        rank: 1
      }
    );
  });

  it('fetches album detail on mount when initialData is not provided', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({ album: mockAlbumData })
    } as Response);

    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          { initialEntries: ['/album/e8b5a001-7b02-4c22-b06f-123456789001'] },
          createElement(
            Routes,
            null,
            createElement(Route, {
              path: '/album/:id',
              element: createElement(AlbumDetailView, {
                apiBaseUrl: 'http://localhost:3000',
                initialData: undefined
              })
            })
          )
        )
      );
    });

    expect(fetchSpy).toHaveBeenCalled();
    expect(host.textContent).toContain('Night Owl Sessions');
  });

  it('reports an unavailable album without offering playback', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({ok: false, status: 404} as Response);
    await act(async () => {
      root.render(<MemoryRouter initialEntries={['/album/archived-audius-album']}>
        <Routes><Route path="/album/:id" element={<AlbumDetailView />} /></Routes>
      </MemoryRouter>);
    });

    expect(fetchSpy).toHaveBeenCalledWith('/api/albums/archived-audius-album');
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Không tìm thấy thông tin Album');
    expect(host.querySelector('.btn-hero-play')).toBeNull();
  });

  it('renders representative V-Pop and International curated albums with matching Hero counts and official tracklists', async () => {
    const cases = [
      {
        id: 'album_loichoi',
        title: 'LoiChoi: The Cassette',
        artist: 'Wren Evans',
        expectedCount: 11,
        expectedFirst: 'Phóng Đổ Tim Em',
        expectedFourth: 'Từng Quen',
        expectedSeventh: 'Tình Yêu Vĩ Mô',
      },
      {
        id: 'album_rosie',
        title: 'rosie',
        artist: 'ROSÉ',
        expectedCount: 12,
        expectedFirst: 'number one girl',
        expectedFourth: 'toxic till the end',
        expectedSeventh: 'gameboy',
      },
      {
        id: 'album_giua_mot_van_nguoi',
        title: 'Giữa Một Vạn Người (Mở Rộng)',
        artist: 'Phùng Khánh Linh',
        expectedCount: 17,
        expectedFirst: 'GRIEF IS THE PRICE YOU PAY FOR LOVE',
        expectedFourth: 'ANH LÀ THẰNG TỒI',
        expectedSeventh: 'ƯỚC ANH TAN NÁT CON TIM',
      },
    ];

    for (const c of cases) {
      expect(getCuratedAlbumById(c.id)?.tracks.length).toBe(c.expectedCount);
      await act(async () => {
        root.render(
          <MemoryRouter key={c.id} initialEntries={[`/album/${c.id}`]}>
            <Routes><Route path="/album/:id" element={<AlbumDetailView />} /></Routes>
          </MemoryRouter>
        );
      });

      expect(host.querySelector('h1')?.textContent).toBe(c.title);
      const summaryText = host.querySelector('.album-summary')?.textContent ?? '';
      expect(summaryText).toContain(c.artist);
      expect(summaryText).toContain(`${c.expectedCount} bài hát`);

      const trackTitles = [...host.querySelectorAll('.album-track-info strong')].map((el) => el.textContent);
      expect(trackTitles).toHaveLength(c.expectedCount);
      expect(trackTitles[0]).toBe(c.expectedFirst);
      expect(trackTitles[3]).toBe(c.expectedFourth);
      expect(trackTitles[6]).toBe(c.expectedSeventh);
    }
  });
});
