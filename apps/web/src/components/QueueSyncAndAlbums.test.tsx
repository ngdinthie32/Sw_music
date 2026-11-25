// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { CURATED_ALBUMS, getCuratedAlbumById } from '../data/curatedAlbums';
import { AlbumDetailView } from './AlbumDetailView';
import { QueuePanel } from './QueuePanel';
import { YouTubePlaylistsPage } from './YouTubePlaylistsPage';
import { createPersonalPlaylist, readPersonalPlaylists } from '../player/personalPlaylists';
import type { Track } from '@swmusic/contracts';

describe('Catalog and Queue Synchronization', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    window.localStorage.clear();
    window.sessionStorage.clear();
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
    expect(text).toContain('em tạm di vắng khi anh thức giấc (day dreamer)');

    // Verify all 10 tracks render as directly playable in-app buttons with YouTube track IDs
    const buttons = host.querySelectorAll<HTMLButtonElement>('.album-track-info > button');
    expect(buttons.length).toBe(10);
    expect(buttons[0].dataset.trackId).toBe('yt-lGutm8BT84Q'); // căn gác mùa hè
    expect(buttons[1].dataset.trackId).toBe('yt-9RqYTF5M72c'); // quý cô say xỉn
    expect(buttons[2].dataset.trackId).toBe('yt-2HKq70AdeKA'); // nói lời có giữ lời
    expect(buttons[3].dataset.trackId).toBe('yt-bH9xkG_r6N4'); // ngưu tầm ngưu mã tầm mã
    expect(host.querySelector('.btn-hero-play')?.textContent).toContain('Phát Album');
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
          onClose: vi.fn(),
          onPlay: onPlaySpy,
          onRemove: vi.fn(),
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
          onClose: vi.fn(),
          onPlay: onPlaySpy,
          onRemove: vi.fn(),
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

  it('pins manual tracks in a separate "Phát tiếp" header above the automatic sliding window in QueuePanel', () => {
    const manualTrack: Track = {
      id: 'yt-manual',
      youtube_id: 'Zzn9-ATB9aU',
      title: 'Nàng Thơ',
      artist: 'Hoàng Dũng',
      duration_ms: 254000,
      source_url: 'https://www.youtube.com/watch?v=Zzn9-ATB9aU',
      artwork_url: null,
      streamable: false
    };
    const autoTrack: Track = {
      id: 'yt-auto',
      youtube_id: 'eVli-tstM5E',
      title: 'Espresso',
      artist: 'Sabrina Carpenter',
      duration_ms: 175000,
      source_url: 'https://www.youtube.com/watch?v=eVli-tstM5E',
      artwork_url: null,
      streamable: false
    };

    act(() => {
      root.render(
        createElement(QueuePanel, {
          current: null,
          upcoming: [
            { id: 'u1', track: manualTrack, context: { context_type: 'queue' }, manual: true },
            { id: 'u2', track: autoTrack, context: { context_type: 'queue' }, manual: false }
          ],
          playing: false,
          onClose: vi.fn(),
          onPlay: vi.fn(),
          onRemove: vi.fn(),
          onPlayRecent: vi.fn(),
          recentPlayed: []
        })
      );
    });

    const labels = [...host.querySelectorAll('.sp-subsection-label')].map((el) => el.textContent);
    expect(labels[0]).toContain('Phát tiếp');
    expect(labels[1]).toContain('Tiếp theo tự động');
    const rowTitles = [...host.querySelectorAll('.sp-list .sp-title')].map((el) => el.textContent);
    expect(rowTitles).toEqual(['Nàng Thơ', 'Espresso']);
    expect(host.querySelector('.sp-continuous-row')).toBeNull();
    expect(host.querySelector('.sp-clear-text-btn')).toBeNull();
  });

  it('supports drag-and-drop reordering and replaces inline ↑↓× controls with a single ••• context menu trigger', () => {
    const onReorder = vi.fn();
    const onRemove = vi.fn();
    const makeTrack = (id: string, title: string): Track => ({
      id,
      youtube_id: id,
      title,
      artist: 'Artist',
      duration_ms: 180000,
      source_url: `https://www.youtube.com/watch?v=${id}`,
      artwork_url: null,
      streamable: false
    });

    act(() => {
      root.render(
        createElement(QueuePanel, {
          current: null,
          upcoming: [
            { id: 'q1', track: makeTrack('t1', 'First Song'), context: { context_type: 'queue' }, manual: false },
            { id: 'q2', track: makeTrack('t2', 'Second Song'), context: { context_type: 'queue' }, manual: false },
            { id: 'q3', track: makeTrack('t3', 'Third Song'), context: { context_type: 'queue' }, manual: false },
          ],
          playing: false,
          onClose: vi.fn(),
          onPlay: vi.fn(),
          onReorder,
          onRemove,
          onPlayRecent: vi.fn(),
          recentPlayed: []
        })
      );
    });

    const rows = host.querySelectorAll<HTMLDivElement>('.sp-list .sp-row');
    expect(rows).toHaveLength(3);
    expect(rows[0].getAttribute('draggable')).toBe('true');
    expect(host.querySelectorAll('.sp-drag-handle')).toHaveLength(3);
    expect(host.querySelector('button[aria-label="Đưa Second Song lên"]')).toBeNull();
    expect(host.querySelector('button[aria-label="Đưa Second Song xuống"]')).toBeNull();
    expect(host.querySelector('button[aria-label="Bỏ Second Song khỏi hàng đợi"]')).toBeNull();

    const moreBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Tùy chọn cho Second Song"]');
    expect(moreBtn).not.toBeNull();
    act(() => {
      moreBtn!.click();
    });
    const removeItem = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-menu button')].find((b) =>
      b.textContent?.includes('Xóa khỏi hàng đợi')
    );
    expect(removeItem).toBeDefined();
    act(() => {
      removeItem!.click();
    });
    expect(onRemove).toHaveBeenCalledWith('q2');

    const dragStartEvent = new Event('dragstart', { bubbles: true, cancelable: true });
    Object.defineProperty(dragStartEvent, 'dataTransfer', {
      value: { effectAllowed: '', setData: vi.fn(), getData: () => 'q1' }
    });
    const dragOverEvent = new Event('dragover', { bubbles: true, cancelable: true });
    Object.defineProperty(dragOverEvent, 'dataTransfer', {
      value: { dropEffect: '' }
    });
    const dropEvent = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(dropEvent, 'dataTransfer', {
      value: { getData: () => 'q1' }
    });

    act(() => {
      rows[0].dispatchEvent(dragStartEvent);
      rows[2].dispatchEvent(dragOverEvent);
      rows[2].dispatchEvent(dropEvent);
    });

    expect(onReorder).toHaveBeenCalledWith(0, 2);
  });

  it('opens ••• menu with playlist, favorite, play next, remove, artist, and album actions, syncing directly to /playlists', () => {
    createPersonalPlaylist('Tối Chill');
    const tungQuen: Track = {
      id: 'zepHPnUDROE',
      youtube_id: 'zepHPnUDROE',
      title: 'Từng Quen',
      artist: 'Wren Evans',
      provider: 'youtube',
      duration_ms: 176000,
      source_url: 'https://www.youtube.com/watch?v=zepHPnUDROE',
      artwork_url: null,
      streamable: false,
    };
    const nauAn: Track = {
      id: 'ukHK1GVyr0I',
      youtube_id: 'ukHK1GVyr0I',
      title: 'Nấu Ăn Cho Em',
      artist: 'Đen ft. PiaLinh',
      provider: 'youtube',
      duration_ms: 270000,
      source_url: 'https://www.youtube.com/watch?v=ukHK1GVyr0I',
      artwork_url: null,
      streamable: false,
    };
    const onToggleFavorite = vi.fn();
    const onPlayNext = vi.fn();
    const onRemove = vi.fn();
    const onNavigate = vi.fn();
    const onNotify = vi.fn();

    act(() => {
      root.render(
        createElement(QueuePanel, {
          current: nauAn,
          upcoming: [
            { id: 'q-tq', track: tungQuen, context: { context_type: 'queue' }, manual: false },
          ],
          playing: true,
          onClose: vi.fn(),
          onPlay: vi.fn(),
          onRemove,
          onPlayRecent: vi.fn(),
          recentPlayed: [],
          favorites: [],
          onToggleFavorite,
          onPlayNext,
          onNavigate,
          onNotify,
        })
      );
    });

    const tqMore = host.querySelector<HTMLButtonElement>('button[aria-label="Tùy chọn cho Từng Quen"]')!;
    expect(tqMore).toBeTruthy();
    act(() => tqMore.click());

    const menuText = host.querySelector('.sp-ctx-menu')?.textContent ?? '';
    expect(menuText).toContain('Thêm vào danh sách phát');
    expect(menuText).toContain('Thêm vào Yêu thích');
    expect(menuText).toContain('Phát tiếp theo');
    expect(menuText).toContain('Xóa khỏi hàng đợi');
    expect(menuText).toContain('Đi tới nghệ sĩ');
    expect(menuText).toContain('Đi tới album');

    // Add to existing playlist -> writes to shared personal playlists & prevents duplicate
    const addPlBtn = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-menu button')].find((b) =>
      b.textContent?.includes('Thêm vào danh sách phát')
    )!;
    act(() => addPlBtn.click());

    const plChoice = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-submenu button')].find((b) =>
      b.textContent?.includes('Tối Chill')
    )!;
    expect(plChoice).toBeDefined();
    act(() => plChoice.click());

    const savedPlaylists = readPersonalPlaylists();
    expect(savedPlaylists[0].videos.map((v) => v.id)).toEqual(['zepHPnUDROE']);
    expect(onNotify).toHaveBeenCalledWith('Đã thêm “Từng Quen” vào danh sách “Tối Chill”.');

    // Adding the same song again checks duplicate and does not duplicate entry
    act(() => tqMore.click());
    const addPlBtn2 = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-menu button')].find((b) =>
      b.textContent?.includes('Thêm vào danh sách phát')
    )!;
    act(() => addPlBtn2.click());
    const plChoice2 = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-submenu button')].find((b) =>
      b.textContent?.includes('Tối Chill')
    )!;
    act(() => plChoice2.click());
    expect(readPersonalPlaylists()[0].videos).toHaveLength(1);
    expect(onNotify).toHaveBeenLastCalledWith('Bài hát “Từng Quen” đã có trong danh sách “Tối Chill”.');

    // Toggle favorite
    act(() => tqMore.click());
    const favBtn = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-menu button')].find((b) =>
      b.textContent?.includes('Thêm vào Yêu thích')
    )!;
    act(() => favBtn.click());
    expect(onToggleFavorite).toHaveBeenCalledWith(tungQuen);

    // Go to album for Từng Quen -> /album/album_loichoi
    act(() => tqMore.click());
    const albumBtn = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-menu button')].find((b) =>
      b.textContent?.includes('Đi tới album')
    )!;
    act(() => albumBtn.click());
    expect(onNavigate).toHaveBeenCalledWith('/album/album_loichoi');

    // Right-click on Now Playing ("Nấu Ăn Cho Em") -> primary artist is "Đen"
    const nowRow = host.querySelector<HTMLDivElement>('.sp-row.is-now-playing')!;
    act(() => {
      nowRow.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 120, clientY: 80 }));
    });
    const nowMenuText = host.querySelector('.sp-ctx-menu')?.textContent ?? '';
    expect(nowMenuText).toContain('Phát tiếp theo');
    expect(nowMenuText).toContain('Đi tới nghệ sĩ');
    expect(nowMenuText).not.toContain('Xóa khỏi hàng đợi');
    const artistBtn = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-menu button')].find((b) =>
      b.textContent?.includes('Đi tới nghệ sĩ')
    )!;
    act(() => artistBtn.click());
    expect(onNavigate).toHaveBeenCalledWith('/search?q=%C4%90en');

    // Verify /playlists page immediately sees the added track
    act(() => {
      root.render(
        createElement(MemoryRouter, null, createElement(YouTubePlaylistsPage))
      );
    });
    expect(host.textContent).toContain('Tối Chill');
    expect(host.textContent).toContain('Từng Quen');
  });

  it('supports + Tạo danh sách mới inline, Esc/outside dismiss without closing QueuePanel, and hides favorite for local: tracks', () => {
    const onClose = vi.fn();
    const onToggleFavorite = vi.fn();
    const ytTrack: Track = {
      id: 'zepHPnUDROE',
      youtube_id: 'zepHPnUDROE',
      title: 'Từng Quen',
      artist: 'Wren Evans',
      provider: 'youtube',
      duration_ms: 176000,
      source_url: 'https://www.youtube.com/watch?v=zepHPnUDROE',
      artwork_url: null,
      streamable: false,
    };
    const localTrack: Track = {
      id: 'local:demo.mp3',
      title: 'Local Track',
      artist: 'Local Artist',
      duration_ms: 120000,
      source_url: '',
      artwork_url: null,
      streamable: true,
    };

    act(() => {
      root.render(
        createElement(QueuePanel, {
          current: localTrack,
          upcoming: [{ id: 'q-yt', track: ytTrack, context: { context_type: 'queue' }, manual: false }],
          playing: true,
          onClose,
          onPlay: vi.fn(),
          onRemove: vi.fn(),
          onPlayRecent: vi.fn(),
          recentPlayed: [],
          onToggleFavorite,
        })
      );
    });

    // Local track hides "Thêm vào Yêu thích" and "Thêm vào danh sách phát"
    const localMore = host.querySelector<HTMLButtonElement>('button[aria-label="Tùy chọn cho Local Track"]')!;
    act(() => localMore.click());
    const localMenu = host.querySelector('.sp-ctx-menu')!;
    expect(localMenu.textContent).not.toContain('Yêu thích');
    expect(localMenu.textContent).not.toContain('Thêm vào danh sách phát');

    // Escape closes only the floating menu, NOT QueuePanel
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(host.querySelector('.sp-ctx-menu')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();

    // Open menu for ytTrack and create a brand new playlist inline
    const ytMore = host.querySelector<HTMLButtonElement>('button[aria-label="Tùy chọn cho Từng Quen"]')!;
    act(() => ytMore.click());
    const addPlBtn = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-menu button')].find((b) =>
      b.textContent?.includes('Thêm vào danh sách phát')
    )!;
    act(() => addPlBtn.click());
    const createBtn = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-submenu button')].find((b) =>
      b.textContent?.includes('Tạo danh sách mới')
    )!;
    act(() => createBtn.click());
    const input = host.querySelector<HTMLInputElement>('.sp-ctx-create-form input')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, 'Đêm Khuya');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      input.form?.requestSubmit();
    });

    const lists = readPersonalPlaylists();
    expect(lists.some((pl) => pl.name === 'Đêm Khuya' && pl.videos.some((v) => v.id === 'zepHPnUDROE'))).toBe(true);
    expect(host.querySelector('.sp-ctx-menu')).toBeNull();
  });
});
