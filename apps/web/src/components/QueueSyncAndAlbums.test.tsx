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

  it('validates that all 26 curated albums have complete tracklists, exact sums, max plays, and unique IDs', () => {
    expect(CURATED_ALBUMS.length).toBe(26);
    const ytPattern = /^[A-Za-z0-9_-]{11}$/;

    for (const album of CURATED_ALBUMS) {
      expect(album.tracks.length).toBe(album.total_tracks);
      expect(album.swmusic_tracks_count).toBe(album.total_tracks);
      const expectedDuration = album.tracks.reduce((sum, t) => sum + t.duration_ms, 0);
      expect(album.total_duration_ms).toBe(expectedDuration);
      const expectedMaxPlays = Math.max(...album.tracks.map((t) => t.play_count));
      expect(album.max_track_plays).toBe(expectedMaxPlays);

      const seenYtIds = new Set<string>();
      for (const trk of album.tracks) {
        expect(trk.provider_track_id).toBeTruthy();
        expect(trk.provider_track_id).toMatch(ytPattern);
        expect(seenYtIds.has(trk.provider_track_id!)).toBe(false);
        seenYtIds.add(trk.provider_track_id!);
        expect(trk.provider).toBe('youtube');
        expect(trk.source_page_url).toBe(`https://www.youtube.com/watch?v=${trk.provider_track_id}`);
      }
    }

    const mono22 = getCuratedAlbumById('album_22_mono');
    expect(mono22?.tracks[10]?.title).toBe('L.I.E');
    expect(mono22?.tracks[10]?.provider_track_id).toBe('KLZgIuTQDA4');

    const gmvg = getCuratedAlbumById('album_giua_mot_van_nguoi');
    expect(gmvg?.artist_name).toBe('Phùng Khánh Linh');
    expect(gmvg?.release_title).toBe('Giữa Một Vạn Người (Mở Rộng)');
    expect(gmvg?.release_date.startsWith('2026-')).toBe(true);
    expect(gmvg?.tracks).toHaveLength(17);

    const tanMui = getCuratedAlbumById('album_tan_mui');
    expect(tanMui?.artist_name).toBe('Trúc Nhân');
    expect(tanMui?.tracks).toHaveLength(15);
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
    expect(text).toContain('em tạm đi vắng khi anh thức giấc (day dreamer)');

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

  it('displays both "Tiếp theo từ: <Tên Album>" and "Tiếp theo tự động" groups when collection and radio tracks coexist', () => {
    const albumTrack: Track = {
      id: 'yt-alb-1',
      youtube_id: 'lGutm8BT84Q',
      title: 'căn gác mùa hè',
      artist: 'Phùng Khánh Linh',
      duration_ms: 215000,
      source_url: 'https://www.youtube.com/watch?v=lGutm8BT84Q',
      artwork_url: null,
      streamable: false,
    };
    const radioTrack: Track = {
      id: 'yt-rad-1',
      youtube_id: 'eVli-tstM5E',
      title: 'Espresso',
      artist: 'Sabrina Carpenter',
      duration_ms: 175000,
      source_url: 'https://www.youtube.com/watch?v=eVli-tstM5E',
      artwork_url: null,
      streamable: false,
    };

    act(() => {
      root.render(
        createElement(QueuePanel, {
          current: null,
          collectionName: 'CITOPIA',
          upcoming: [
            { id: 'q-alb', track: albumTrack, context: { context_type: 'queue', context_id: 'CITOPIA' }, manual: false, fromCollection: true },
            { id: 'q-rad', track: radioTrack, context: { context_type: 'queue', context_id: 'CITOPIA' }, manual: false, fromCollection: false },
          ],
          playing: false,
          onClose: vi.fn(),
          onPlay: vi.fn(),
          onRemove: vi.fn(),
          onPlayRecent: vi.fn(),
          recentPlayed: [],
        }),
      );
    });

    const labels = [...host.querySelectorAll('.sp-subsection-label')].map((el) => el.textContent?.trim());
    expect(labels).toEqual(['Tiếp theo từ: CITOPIA', 'Tiếp theo tự động']);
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

  it('triggers onRequireAuth when an unauthenticated user clicks "Thêm vào danh sách phát" in QueuePanel', () => {
    const onRequireAuth = vi.fn();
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

    act(() => {
      root.render(
        createElement(QueuePanel, {
          current: ytTrack,
          upcoming: [],
          playing: true,
          userId: null,
          onRequireAuth,
          onClose: vi.fn(),
          onPlay: vi.fn(),
          onRemove: vi.fn(),
          onPlayRecent: vi.fn(),
          recentPlayed: [],
        }),
      );
    });

    const moreBtn = host.querySelector<HTMLButtonElement>('button[aria-label="Tùy chọn cho Từng Quen"]')!;
    act(() => moreBtn.click());
    const addPlBtn = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-menu button')].find((b) =>
      b.textContent?.includes('Thêm vào danh sách phát'),
    )!;
    expect(addPlBtn).toBeDefined();
    act(() => addPlBtn.click());

    expect(onRequireAuth).toHaveBeenCalledOnce();
    expect(host.querySelector('dialog.pl-dialog')).toBeNull();
  });

  it('opens ••• menu with Flyout Submenu (no modal) for logged-in users, syncing per userId to /playlists', () => {
    const USER_ID = 'usr_queue_1';
    createPersonalPlaylist(USER_ID, 'Tối Chill');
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
          userId: USER_ID,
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
        }),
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

    // Hover/click "Thêm vào danh sách phát" opens Flyout Submenu (NO modal)
    const addPlBtn = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-menu button')].find((b) =>
      b.textContent?.includes('Thêm vào danh sách phát'),
    )!;
    expect(addPlBtn.querySelector('.sp-ctx-chevron')).not.toBeNull();
    act(() => addPlBtn.click());

    expect(host.querySelector('dialog.pl-dialog')).toBeNull();
    const submenu = host.querySelector<HTMLDivElement>('.sp-ctx-submenu')!;
    expect(submenu).not.toBeNull();

    const plChoice = [...submenu.querySelectorAll<HTMLButtonElement>('.sp-sub-item')].find((b) =>
      b.textContent?.includes('Tối Chill'),
    )!;
    expect(plChoice).toBeDefined();
    act(() => plChoice.click());

    const savedPlaylists = readPersonalPlaylists(USER_ID);
    expect(savedPlaylists[0].videos.map((v) => v.id)).toEqual(['zepHPnUDROE']);
    expect(readPersonalPlaylists('usr_queue_other')).toEqual([]);
    expect(onNotify).toHaveBeenCalledWith('Đã thêm “Từng Quen” vào danh sách “Tối Chill”.');

    // Reopening Flyout Submenu shows Check mark and blocks duplicate
    act(() => tqMore.click());
    const addPlBtn2 = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-menu button')].find((b) =>
      b.textContent?.includes('Thêm vào danh sách phát'),
    )!;
    act(() => addPlBtn2.click());
    const submenu2 = host.querySelector<HTMLDivElement>('.sp-ctx-submenu')!;
    const plChoice2 = [...submenu2.querySelectorAll<HTMLButtonElement>('.sp-sub-item')].find((b) =>
      b.textContent?.includes('Tối Chill'),
    )!;
    expect(plChoice2.querySelector('.sp-sub-check')).not.toBeNull();
    expect(plChoice2.getAttribute('aria-checked')).toBe('true');
    act(() => plChoice2.click());
    expect(readPersonalPlaylists(USER_ID)[0].videos).toHaveLength(1);
    expect(onNotify).toHaveBeenLastCalledWith('Bài hát “Từng Quen” đã có trong danh sách “Tối Chill”.');

    // ArrowLeft closes only Flyout Submenu, keeping parent context menu open
    act(() => {
      submenu2.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    });
    expect(host.querySelector('.sp-ctx-submenu')).toBeNull();
    expect(host.querySelector('.sp-ctx-menu')).not.toBeNull();

    // Toggle favorite
    const favBtn = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-menu button')].find((b) =>
      b.textContent?.includes('Thêm vào Yêu thích'),
    )!;
    act(() => favBtn.click());
    expect(onToggleFavorite).toHaveBeenCalledWith(tungQuen);

    // Go to album for Từng Quen -> /album/album_loichoi
    act(() => tqMore.click());
    const albumBtn = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-menu button')].find((b) =>
      b.textContent?.includes('Đi tới album'),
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
    expect(nowMenuText).not.toContain('Xem nghệ sĩ');
    expect(nowMenuText).not.toContain('Xóa khỏi hàng đợi');
    const artistBtn = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-menu button')].find((b) =>
      b.textContent?.includes('Đi tới nghệ sĩ'),
    )!;
    act(() => artistBtn.click());
    expect(onNavigate).toHaveBeenCalledWith('/artist/den');

    // Verify /playlists page immediately sees the added track for USER_ID only
    act(() => {
      root.render(
        createElement(MemoryRouter, null, createElement(YouTubePlaylistsPage, {
          user: { id: USER_ID, email: 'q@example.com', displayName: 'Q' },
        })),
      );
    });
    expect(host.textContent).toContain('Tối Chill');
    expect(host.textContent).toContain('Từng Quen');
  });

  it('supports instant "+ Danh sách phát mới" (no modal) and quick filter in Flyout Submenu, plus Esc menu dismissal', () => {
    const USER_ID = 'usr_queue_2';
    for (let i = 1; i <= 5; i++) {
      createPersonalPlaylist(USER_ID, `List ${i}`);
    }
    const onClose = vi.fn();
    const onNotify = vi.fn();
    const onToggleFavorite = vi.fn();
    const ytTrack: Track = {
      id: 'zepHPnUDROE',
      youtube_id: 'zepHPnUDROE',
      title: 'Từng Quen (Official MV)',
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
          userId: USER_ID,
          onClose,
          onPlay: vi.fn(),
          onRemove: vi.fn(),
          onPlayRecent: vi.fn(),
          recentPlayed: [],
          onToggleFavorite,
          onNotify,
        }),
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

    // Open menu for ytTrack -> ArrowRight opens Flyout Submenu -> filter & instant "+ Danh sách phát mới"
    const ytMore = host.querySelector<HTMLButtonElement>('button[aria-label="Tùy chọn cho Từng Quen"]')!;
    act(() => ytMore.click());
    const addPlBtn = [...host.querySelectorAll<HTMLButtonElement>('.sp-ctx-menu button')].find((b) =>
      b.textContent?.includes('Thêm vào danh sách phát'),
    )!;
    act(() => {
      addPlBtn.focus();
      addPlBtn.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });

    const submenu = host.querySelector<HTMLDivElement>('.sp-ctx-submenu')!;
    expect(submenu).not.toBeNull();
    const filterInput = submenu.querySelector<HTMLInputElement>('input[type="search"]')!;
    expect(filterInput).not.toBeNull();
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(filterInput, 'List 4');
      filterInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const visibleItems = [...submenu.querySelectorAll<HTMLButtonElement>('.sp-sub-item')];
    expect(visibleItems.map((el) => el.textContent)).toEqual(['List 4']);

    const createBtn = submenu.querySelector<HTMLButtonElement>('.sp-sub-create')!;
    expect(createBtn.textContent).toContain('Danh sách phát mới');
    act(() => createBtn.click());

    expect(host.querySelector('dialog.pl-dialog')).toBeNull();
    expect(host.querySelector('.sp-ctx-menu')).toBeNull();
    const lists = readPersonalPlaylists(USER_ID);
    expect(lists.some((pl) => pl.name === 'Từng Quen' && pl.videos.some((v) => v.id === 'zepHPnUDROE'))).toBe(true);
    expect(onNotify).toHaveBeenCalledWith('Đã thêm vào “Từng Quen”');
  });

  it('renders QueuePanel as docked aside inside right-panel-shell when embedded=true even on narrow viewports', async () => {
    const origMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(
        createElement(QueuePanel, {
          embedded: true,
          current: null,
          upcoming: [],
          playing: false,
          onClose: vi.fn(),
          onPlay: vi.fn(),
          onRemove: vi.fn(),
          onPlayRecent: vi.fn(),
        }),
      );
    });

    expect(host.querySelector('aside.queue-panel.queue-docked')).not.toBeNull();
    expect(host.querySelector('dialog.queue-sheet')).toBeNull();

    act(() => root.unmount());
    host.remove();
    window.matchMedia = origMatchMedia;
  });
});
