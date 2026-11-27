// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { AlbumsPage } from './AlbumsPage';
import type {AlbumDetailData} from './AlbumDetailView';
import { CURATED_ALBUMS } from '../data/curatedAlbums';
import { resolveOfficialYouTubeId } from '@swmusic/contracts';

describe('AlbumsPage', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT: true});
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ albums: [] })
    }));
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
  });

  it('renders curated albums correctly', async () => {
    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          null,
          createElement(AlbumsPage)
        )
      );
    });

    expect(container.textContent).toContain('Album');
    expect(container.textContent).toContain('CITOPIA');
    expect(container.textContent).toContain('After Hours');
    expect(container.textContent).toContain('Planet Her');
    expect(container.textContent).toContain('LoiChoi: The Cassette');
    expect(container.textContent).toContain('Yên');
  });

  it('filters albums when category tabs are clicked', async () => {
    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          null,
          createElement(AlbumsPage)
        )
      );
    });

    const tabs = container.querySelectorAll<HTMLButtonElement>('.filter-tab');
    const vpopTab = Array.from(tabs).find((t) => t.textContent?.includes('V-Pop'));
    expect(vpopTab).toBeTruthy();

    await act(async () => {
      vpopTab!.click();
    });

    expect(container.textContent).toContain('CITOPIA');
    expect(container.textContent).toContain('LoiChoi: The Cassette');
    expect(container.textContent).not.toContain('After Hours');
  });

  it('enables in-app quick play on curated YouTube albums and links to their track lists', async () => {
    const onPlayAlbum = vi.fn();

    await act(async () => {
      root.render(
        createElement(
          MemoryRouter,
          null,
          createElement(AlbumsPage, { onPlayAlbum })
        )
      );
    });

    const quickPlay = container.querySelector<HTMLButtonElement>('.album-quick-play');
    expect(quickPlay).not.toBeNull();
    expect(container.querySelector('a[href="/album/album_citopia"]')).toBeTruthy();

    await act(async () => {
      quickPlay!.click();
    });
    expect(onPlayAlbum).toHaveBeenCalledTimes(1);
    expect(onPlayAlbum.mock.calls[0][1].length).toBeGreaterThan(0);
    expect(onPlayAlbum.mock.calls[0][1][0].provider).toBe('youtube');
  });

  it('plays native album tracks through the provided queue callback', async () => {
    const onPlayAlbum = vi.fn();
    const nativeAlbum = {
      release_id: 'native-album', release_title: 'Native sample', artist_name: 'Fixture artist', release_type: 'album',
      release_date: '2026-01-01', cover_url: '', dominant_color_hex: '#000000', total_tracks: 1, total_duration_ms: 180000,
      total_album_plays: 0, max_track_plays: 0, top_track_title: 'Fixture', hit_concentration_ratio_pct: null, concentration_tier: '',
      tracks: [{release_track_id: 'native-track', disc_number: 1, track_number: 1, recording_id: 'recording',
        title: 'Fixture', artist: 'Fixture artist', duration_ms: 180000, play_count: 0, provider: 'audius', provider_track_id: 'native',
        source_page_url: 'https://audius.co/artist/native', stream_url: 'https://api.audius.co/v1/tracks/native/stream',
        license_type: 'Fixture', license_url: 'https://example.test/license'}]
    } satisfies AlbumDetailData;
    vi.mocked(fetch).mockResolvedValue({ok: true, json: async () => ({albums: [nativeAlbum]})} as Response);
    await act(async () => {
      root.render(createElement(MemoryRouter, null, createElement(AlbumsPage, {onPlayAlbum})));
    });
    const playBtn = container.querySelector<HTMLButtonElement>('[data-album-id="native-album"] .album-quick-play');
    expect(playBtn).toBeTruthy();
    await act(async () => {playBtn!.click();});

    expect(onPlayAlbum).toHaveBeenCalled();
    const [album, tracks] = onPlayAlbum.mock.calls[0];
    expect(album.release_title).toBe('Native sample');
    expect(tracks).toHaveLength(1);
    expect(tracks[0].provider).toBe('audius');
  });

  it('correctly uses total_tracks when tracks array is empty and renders fallback artwork', async () => {
    const emptyTracksAlbum = {
      release_id: 'empty-tracks-album',
      release_title: 'Empty Tracks Test',
      artist_name: 'Test Artist',
      release_type: 'album',
      release_date: '2026-01-01',
      cover_url: '',
      dominant_color_hex: '#000000',
      total_tracks: 7,
      total_duration_ms: 180000,
      total_album_plays: 0,
      max_track_plays: 0,
      top_track_title: '',
      hit_concentration_ratio_pct: null,
      concentration_tier: '',
      tracks: []
    } satisfies AlbumDetailData;
    vi.mocked(fetch).mockResolvedValue({ok: true, json: async () => ({albums: [emptyTracksAlbum]})} as Response);
    await act(async () => {
      root.render(createElement(MemoryRouter, null, createElement(AlbumsPage)));
    });
    const loadMoreBtn = container.querySelector<HTMLButtonElement>('.btn-load-more-albums');
    if (loadMoreBtn) {
      await act(async () => {
        loadMoreBtn.click();
        loadMoreBtn.click();
      });
    }
    expect(container.textContent).toContain('7 bài');
    expect(container.querySelector('.album-artwork-fallback')).toBeTruthy();
  });

  it('keeps "Tất cả (N)" chip synchronized with total public albums even when synthetic_fixture albums are returned', async () => {
    const syntheticAlbums: AlbumDetailData[] = [
      {
        release_id: 'e8b5a001-7b02-4c22-b06f-123456789001',
        release_title: 'Night Owl Sessions',
        artist_name: 'Luna Horizon',
        release_type: 'album',
        release_date: '2024-05-15',
        cover_url: '',
        dominant_color_hex: '#7E57C2',
        total_tracks: 5,
        total_duration_ms: 922000,
        total_album_plays: 1145,
        max_track_plays: 520,
        top_track_title: 'Stale Cookies',
        hit_concentration_ratio_pct: 45.4,
        concentration_tier: 'Tập trung trung bình',
        tracks: [],
        data_origin: 'synthetic_fixture',
      } as AlbumDetailData & { data_origin: string },
      {
        release_id: 'e8b5a002-7b02-4c22-b06f-123456789002',
        release_title: 'Synthetic Dreams',
        artist_name: 'Neon Mirage',
        release_type: 'album',
        release_date: '2024-08-20',
        cover_url: '',
        dominant_color_hex: '#1DB954',
        total_tracks: 4,
        total_duration_ms: 854000,
        total_album_plays: 1360,
        max_track_plays: 850,
        top_track_title: 'Elastic Illusions',
        hit_concentration_ratio_pct: 62.5,
        concentration_tier: 'Tập trung cao',
        tracks: [],
        data_origin: 'synthetic_fixture',
      } as AlbumDetailData & { data_origin: string },
    ];
    vi.mocked(fetch).mockResolvedValue({
      ok: true,
      json: async () => ({ data_origin: 'synthetic_fixture', albums: syntheticAlbums }),
    } as Response);

    await act(async () => {
      root.render(createElement(MemoryRouter, null, createElement(AlbumsPage)));
    });

    const allTab = container.querySelector<HTMLButtonElement>('.filter-tab.active');
    const countLabel = container.querySelector<HTMLSpanElement>('.albums-catalog-count');
    expect(allTab?.textContent?.trim()).toBe(`Tất cả (${CURATED_ALBUMS.length})`);
    expect(countLabel?.textContent?.trim()).toBe(`${CURATED_ALBUMS.length} album`);
  });

  it('enforces catalog data integrity: unique album IDs, no duplicate tracks, and no cross-song YouTube ID collisions', () => {
    const albumIds = new Set<string>();
    const ytIdToTrackTitle = new Map<string, string>();

    for (const album of CURATED_ALBUMS) {
      expect(albumIds.has(album.release_id)).toBe(false);
      albumIds.add(album.release_id);
      expect(album.tracks.length).toBeGreaterThan(0);
      expect(album.total_tracks).toBe(album.tracks.length);

      const seenTrackIds = new Set<string>();
      const seenTrackTitles = new Set<string>();
      for (const track of album.tracks) {
        expect(track.title.trim().length).toBeGreaterThan(0);
        expect(seenTrackIds.has(track.release_track_id)).toBe(false);
        seenTrackIds.add(track.release_track_id);

        const normTitle = track.title.trim().toLowerCase();
        expect(seenTrackTitles.has(normTitle)).toBe(false);
        seenTrackTitles.add(normTitle);

        if (track.provider === 'youtube' && track.provider_track_id) {
          const resolvedId = resolveOfficialYouTubeId(track.provider_track_id);
          const existingTitle = ytIdToTrackTitle.get(resolvedId);
          if (existingTitle) {
            expect(existingTitle).toBe(normTitle);
          } else {
            ytIdToTrackTitle.set(resolvedId, normTitle);
          }
        }
      }
    }
  });
});
