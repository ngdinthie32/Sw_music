// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { CURATED_ALBUMS, getCuratedAlbumById } from '../data/curatedAlbums';
import { AlbumDetailView } from './AlbumDetailView';
import { QueuePanel } from './QueuePanel';
import type { Track } from '@swmusic/contracts';

describe('Catalog and Queue Synchronization', () => {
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

  it('validates that all 24 curated albums have 100% complete tracklists with valid 11-char YouTube IDs', () => {
    expect(CURATED_ALBUMS.length).toBe(24);
    const ytPattern = /^[A-Za-z0-9_-]{11}$/;

    for (const album of CURATED_ALBUMS) {
      expect(album.tracks.length).toBe(album.total_tracks);
      expect(album.swmusic_tracks_count).toBe(album.total_tracks);

      for (const trk of album.tracks) {
        expect(trk.provider_track_id).toBeTruthy();
        expect(trk.provider_track_id).toMatch(ytPattern);
        expect(trk.provider).toBe('youtube');
        expect(trk.source_page_url).toBe(`https://www.youtube.com/watch?v=${trk.provider_track_id}`);
      }
    }
  });

  it('renders CITOPIA with 10 tracks and zero "Chưa có nguồn phát" notices', () => {
    const citopia = getCuratedAlbumById('album_citopia');
    expect(citopia).toBeTruthy();

    act(() => {
      root.render(
        createElement(MemoryRouter, null,
          createElement(AlbumDetailView, { initialData: citopia! })
        )
      );
    });

    const text = host.textContent ?? '';
    expect(text).toContain('CITOPIA');
    expect(text).toContain('10 bài hát');
    expect(text).not.toContain('Chưa có nguồn phát');

    // Verify all 10 tracks are rendered
    expect(text).toContain('căn gác mùa hè (sweet summer)');
    expect(text).toContain('quý cô say xỉn (secret sunday)');
    expect(text).toContain('nói lời có giữ lời (words of wind)');
    expect(text).toContain('ngưu tầm ngưu mã tầm mã (bye bye)');
    expect(text).toContain('1 2 3 4 tí tách (cry cry)');
    expect(text).toContain('năm ngoái giờ này (after all)');
    expect(text).toContain('mùa hè 1994 (summer 1994)');
    expect(text).toContain('đằng sau sân khấu (mystic moonlight)');
    expect(text).toContain('sài gòn ôm lấy em (sentimental saigon)');
    expect(text).toContain('em tạm dị vắng khi anh thức giấc (day dreamer)');

    // Verify all 10 have valid external links
    const links = host.querySelectorAll<HTMLAnchorElement>('.album-track-info > a');
    expect(links.length).toBe(10);
    expect(links[0].href).toBe('https://www.youtube.com/watch?v=lGutm8BT84Q'); // căn gác mùa hè
    expect(links[1].href).toBe('https://www.youtube.com/watch?v=9RqYTF5M72c'); // quý cô say xỉn
    expect(links[2].href).toBe('https://www.youtube.com/watch?v=2HKq70AdeKA'); // nói lời có giữ lời
    expect(links[3].href).toBe('https://www.youtube.com/watch?v=bH9xkG_r6N4'); // ngưu tầm ngưu mã tầm mã
  });

  it('updates QueuePanel to display the clicked track under "Đang phát"', () => {
    const onPlaySpy = vi.fn();
    const currentTrack: Track = {
      id: 'yt-die-with-a-smile',
      title: 'Die With A Smile',
      artist: 'Lady Gaga & Bruno Mars',
      duration_ms: 251000,
      source_url: 'https://www.youtube.com/watch?v=die-with-a-smile',
      artwork_url: null,
      streamable: true
    };

    const espressoTrack: Track = {
      id: 'yt-espresso',
      youtube_id: 'eVli-tstM5E',
      title: 'Espresso',
      artist: 'Sabrina Carpenter',
      duration_ms: 175000,
      source_url: 'https://www.youtube.com/watch?v=eVli-tstM5E',
      artwork_url: null,
      streamable: true
    };

    const upcoming = [
      {
        id: 'queue-entry-espresso',
        track: espressoTrack,
        context: { context_type: 'queue' as const, context_id: 'youtube' },
        manual: false
      }
    ];

    // Initial render with Die With A Smile playing
    act(() => {
      root.render(
        createElement(QueuePanel, {
          current: currentTrack,
          upcoming,
          playing: true,
          continuous: true,
          onToggleContinuous: vi.fn(),
          onClose: vi.fn(),
          onPlay: onPlaySpy,
          onMove: vi.fn(),
          onRemove: vi.fn(),
          onClear: vi.fn(),
          onPlayRecent: vi.fn(),
          recentPlayed: []
        })
      );
    });

    expect(host.querySelector('.is-now-playing')?.textContent).toContain('Die With A Smile');
    expect(host.querySelector('.is-now-playing')?.textContent).toContain('Lady Gaga & Bruno Mars');

    // Click Espresso in upcoming queue
    const espressoRow = host.querySelector('button[aria-label="Phát Espresso"]') as HTMLButtonElement;
    expect(espressoRow).toBeTruthy();

    act(() => {
      espressoRow.click();
    });

    expect(onPlaySpy).toHaveBeenCalledWith('queue-entry-espresso');

    // Re-render as what App.tsx does when onPlay updates state to Espresso
    act(() => {
      root.render(
        createElement(QueuePanel, {
          current: espressoTrack,
          upcoming: [],
          playing: true,
          continuous: true,
          onToggleContinuous: vi.fn(),
          onClose: vi.fn(),
          onPlay: onPlaySpy,
          onMove: vi.fn(),
          onRemove: vi.fn(),
          onClear: vi.fn(),
          onPlayRecent: vi.fn(),
          recentPlayed: [currentTrack]
        })
      );
    });

    // Now "Đang phát" must display Espresso immediately!
    expect(host.querySelector('.is-now-playing')?.textContent).toContain('Espresso');
    expect(host.querySelector('.is-now-playing')?.textContent).toContain('Sabrina Carpenter');
    expect(host.querySelector('.is-now-playing')?.textContent).not.toContain('Die With A Smile');
  });
});
