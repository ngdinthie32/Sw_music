// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { Track } from '@swmusic/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { YouTubePlaylistsPage } from './YouTubePlaylistsPage';

function SearchProbe() {
  const { search } = useLocation();
  return <output data-testid="pl-search">{search}</output>;
}

const USER_A = { id: 'usr_playlist_a', email: 'a@example.com', displayName: 'Lan' };
const USER_B = { id: 'usr_playlist_b', email: 'b@example.com', displayName: 'Minh' };

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.localStorage.clear();
  window.sessionStorage.clear();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function setControlValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function clickButton(labelOrText: string) {
  const button = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
    (btn) => (btn.getAttribute('aria-label') ?? btn.textContent?.trim()) === labelOrText || btn.textContent?.trim() === labelOrText,
  );
  expect(button).toBeDefined();
  act(() => button?.click());
}

describe('YouTubePlaylistsPage', () => {
  it('renders Obsidian Glass auth invite when logged out and never leaks another user playlist', () => {
    window.localStorage.setItem('swmusic.youtube-playlists.v1.usr_playlist_a', JSON.stringify([
      { id: 'secret_a', name: 'Danh sách riêng của Lan', videos: [{ id: 'zepHPnUDROE', label: 'Từng Quen' }] },
    ]));
    const onOpenAuth = vi.fn();

    act(() => root.render(
      <MemoryRouter>
        <YouTubePlaylistsPage user={null} onOpenAuth={onOpenAuth} />
      </MemoryRouter>,
    ));

    expect(container.querySelector('.pl-guest-page.sw-adaptive-page')).not.toBeNull();
    expect(container.querySelector('.sw-hero-wash')).not.toBeNull();
    expect(container.querySelector('.pl-hero .pl-hero-cover.pl-guest-cover')).not.toBeNull();
    expect(container.querySelector('.favorites-hero')).toBeNull();
    expect(container.querySelector('h1')?.textContent).toBe('Danh sách đã lưu');
    expect(container.textContent).toContain('Đăng nhập để tạo và quản lý danh sách phát cá nhân của bạn');
    expect(container.textContent).not.toContain('Danh sách riêng của Lan');

    const loginBtn = container.querySelector<HTMLButtonElement>('.pl-guest-login-btn');
    expect(loginBtn).not.toBeNull();
    act(() => loginBtn?.click());
    expect(onOpenAuth).toHaveBeenCalledOnce();
  });

  it('isolates playlists strictly per user account across switches', () => {
    window.localStorage.setItem('swmusic.youtube-playlists.v1.usr_playlist_a', JSON.stringify([
      { id: 'pl_a', name: 'Nhạc của Lan', description: 'List riêng A', videos: [] },
    ]));
    window.localStorage.setItem('swmusic.youtube-playlists.v1.usr_playlist_b', JSON.stringify([
      { id: 'pl_b', name: 'Nhạc của Minh', videos: [] },
    ]));

    act(() => root.render(
      <MemoryRouter>
        <YouTubePlaylistsPage user={USER_A} />
      </MemoryRouter>,
    ));
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('Nhạc của Lan');
    expect(container.textContent).toContain('List riêng A');
    expect(container.textContent).not.toContain('Nhạc của Minh');

    act(() => root.render(
      <MemoryRouter>
        <YouTubePlaylistsPage user={USER_B} />
      </MemoryRouter>,
    ));
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('Nhạc của Minh');
    expect(container.textContent).not.toContain('Nhạc của Lan');

    act(() => root.render(
      <MemoryRouter>
        <YouTubePlaylistsPage user={null} />
      </MemoryRouter>,
    ));
    expect(container.querySelector('.pl-guest-page')).not.toBeNull();
  });

  it('renders Spotify Hero with 2x2 mosaic, CreatePlaylistDialog, drag-and-drop reorder, and single ••• menu', () => {
    window.localStorage.setItem('swmusic.youtube-playlists.v1.usr_playlist_a', JSON.stringify([
      {
        id: 'pl_4',
        name: 'V-Pop Tuyển Chọn',
        description: '4 bản hit nghe lại',
        videos: [
          { id: 'zepHPnUDROE', title: 'Từng Quen', artist: 'Wren Evans', duration_ms: 176000 },
          { id: 'I-Y4kN5LXy8', title: 'Đoạn Kết Mới', artist: 'Hoàng Dũng', duration_ms: 254000 },
          { id: '9RqYTF5M72c', title: 'quý cô say xỉn', artist: 'Phùng Khánh Linh', duration_ms: 202000 },
          { id: 'ukHK1GVyr0I', title: 'Nấu Ăn Cho Em', artist: 'Đen ft. PiaLinh', duration_ms: 270000 },
        ],
      },
    ]));

    const onPlayTracks = vi.fn();
    const onPlayNext = vi.fn();
    const onToggleFavorite = vi.fn();
    const onNotify = vi.fn();

    act(() => root.render(
      <MemoryRouter>
        <YouTubePlaylistsPage
          user={USER_A}
          favorites={[] as Track[]}
          onPlayTracks={onPlayTracks}
          onPlayNext={onPlayNext}
          onToggleFavorite={onToggleFavorite}
          onNotify={onNotify}
        />
      </MemoryRouter>,
    ));

    // Hero & 2x2 mosaic artwork
    expect(container.querySelector('.pl-hero-label')?.textContent).toBe('DANH SÁCH PHÁT');
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('V-Pop Tuyển Chọn');
    expect(container.querySelector('.pl-hero-desc')?.textContent).toBe('4 bản hit nghe lại');
    expect(container.querySelector('.pl-hero-meta')?.textContent).toContain('4 bài hát');
    expect(container.querySelector('.pl-hero-meta')?.textContent).toContain('15 phút');
    expect(container.querySelectorAll('.pl-cover-mosaic-cell')).toHaveLength(4);
    expect(container.querySelectorAll('.pl-hero-cover img.is-yt-crop')).toHaveLength(4);
    expect(container.querySelector('.personal-playlists-notice')).toBeNull();

    // No 5 raw exposed buttons per row; single ••• menu button instead
    expect(container.querySelector('button[aria-label="Đưa liên kết 2 lên"]')).toBeNull();
    const firstRowMore = container.querySelector<HTMLButtonElement>('button[aria-label="Tùy chọn cho Từng Quen"]')!;
    expect(firstRowMore).toBeTruthy();

    // Open ••• row menu -> Phát tiếp theo & Thêm vào Yêu thích & Mở trên YouTube & Xóa khỏi danh sách
    act(() => firstRowMore.click());
    const menu = container.querySelector('.sp-ctx-menu')!;
    expect(menu).not.toBeNull();
    expect(menu.textContent).toContain('Phát tiếp theo');
    expect(menu.textContent).toContain('Thêm vào Yêu thích');
    expect(menu.querySelector<HTMLAnchorElement>('a[href="https://www.youtube.com/watch?v=zepHPnUDROE"]')).not.toBeNull();
    expect(menu.textContent).toContain('Xóa khỏi danh sách');

    const playNextBtn = [...menu.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('Phát tiếp theo'))!;
    act(() => playNextBtn.click());
    expect(onPlayNext).toHaveBeenCalledOnce();
    expect(onNotify).toHaveBeenCalledWith(expect.stringContaining('Sẽ phát tiếp theo'));

    act(() => firstRowMore.click());
    const favBtn = [...container.querySelectorAll<HTMLButtonElement>('.sp-ctx-menu button')].find((b) => b.textContent?.includes('Thêm vào Yêu thích'))!;
    act(() => favBtn.click());
    expect(onToggleFavorite).toHaveBeenCalledOnce();

    // Drag and drop reorder: drag row 1 (index 1) onto row 0 top half -> moves index 1 to 0
    const rows = container.querySelectorAll<HTMLLIElement>('.pl-track-row');
    Object.defineProperty(rows[0], 'getBoundingClientRect', {
      value: () => ({ top: 100, bottom: 160, height: 60, left: 0, right: 500, width: 500 }),
    });
    const dragStart = new Event('dragstart', { bubbles: true }) as Event & { dataTransfer: unknown };
    dragStart.dataTransfer = { effectAllowed: 'move', setData: vi.fn() };
    const dragOver = Object.assign(new Event('dragover', { bubbles: true, cancelable: true }), {
      clientY: 110,
      dataTransfer: { dropEffect: 'move' },
    });
    const dropEv = Object.assign(new Event('drop', { bubbles: true, cancelable: true }), {
      clientY: 110,
    });
    act(() => {
      rows[1].dispatchEvent(dragStart);
      rows[0].dispatchEvent(dragOver);
      rows[0].dispatchEvent(dropEv);
    });
    const afterReorder = JSON.parse(window.localStorage.getItem('swmusic.youtube-playlists.v1.usr_playlist_a')!);
    expect(afterReorder[0].videos[0].id).toBe('I-Y4kN5LXy8');

    // No duplicate left saved-lists column and no red inline confirm banner
    expect(container.querySelector('.personal-playlists-list')).toBeNull();
    expect(container.querySelector('.pl-confirm-bar')).toBeNull();

    // Redundant "Tên & chi tiết" hero action pill is removed; ••• button remains
    expect(container.querySelector('.pl-edit-details-btn')).toBeNull();
    expect(container.querySelector('.pl-hero-more-btn')).not.toBeNull();

    // Edit playlist details via Spotify-style PlaylistEditDialog (.pl-edit-card) portaled to document.body from ••• menu
    clickButton('Tùy chọn danh sách phát');
    clickButton('Sửa thông tin chi tiết');
    expect(container.querySelector('dialog.pl-dialog')).toBeNull();
    expect(container.querySelector('.pl-edit-backdrop')).toBeNull();
    expect(document.body.querySelector(':scope > .pl-edit-backdrop')).not.toBeNull();
    const editCard = document.body.querySelector<HTMLElement>('.pl-edit-card')!;
    expect(editCard).not.toBeNull();
    expect(editCard.querySelector('.pl-edit-save-btn')?.textContent).toBe('Lưu');
    const renameName = editCard.querySelector<HTMLInputElement>('input.pl-edit-input')!;
    const renameDesc = editCard.querySelector<HTMLTextAreaElement>('textarea.pl-edit-textarea')!;
    expect(document.activeElement).toBe(renameName);
    act(() => {
      setControlValue(renameName, 'V-Pop Đêm Khuya');
      setControlValue(renameDesc, 'Nghe lúc thư giãn');
      renameName.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(document.body.querySelector('.pl-edit-card')).toBeNull();
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('V-Pop Đêm Khuya');
    expect(container.querySelector('.pl-hero-desc')?.textContent).toBe('Nghe lúc thư giãn');
    expect(container.querySelector('dialog.pl-dialog')).toBeNull();
    expect(container.querySelector('.personal-playlists-notice')).toBeNull();
    expect(onNotify).toHaveBeenCalledWith('Đã cập nhật danh sách phát “V-Pop Đêm Khuya”.');

    // Clicking Hero Header title opens PlaylistEditDialog on document.body, and Escape cancels without saving
    onNotify.mockClear();
    const heroTitleBtn = container.querySelector<HTMLButtonElement>('.pl-hero-title-btn')!;
    expect(heroTitleBtn).not.toBeNull();
    act(() => heroTitleBtn.click());
    const openedCard = document.body.querySelector<HTMLElement>('.pl-edit-card')!;
    expect(openedCard).not.toBeNull();
    act(() => {
      setControlValue(openedCard.querySelector<HTMLInputElement>('.pl-edit-input')!, 'Tên Nháp Bị Hủy');
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.body.querySelector('.pl-edit-card')).toBeNull();
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('V-Pop Đêm Khuya');
    expect(onNotify).not.toHaveBeenCalled();

    // Clicking Hero cover artwork button also opens PlaylistEditDialog and close button "×" closes it
    const heroCoverBtn = container.querySelector<HTMLButtonElement>('.pl-hero-cover-btn')!;
    expect(heroCoverBtn).not.toBeNull();
    act(() => heroCoverBtn.click());
    expect(document.body.querySelector('.pl-edit-card')).not.toBeNull();
    act(() => document.body.querySelector<HTMLButtonElement>('.pl-edit-close-btn')!.click());
    expect(document.body.querySelector('.pl-edit-card')).toBeNull();

    const heroDescBtn = container.querySelector<HTMLButtonElement>('.pl-hero-desc-btn')!;
    act(() => heroDescBtn.click());
    expect(document.body.querySelector('.pl-edit-card')).not.toBeNull();
    act(() => document.body.querySelector<HTMLButtonElement>('.pl-edit-close-btn')!.click());
    expect(document.body.querySelector('.pl-edit-card')).toBeNull();
    expect(container.querySelector('dialog.pl-dialog')).toBeNull();

    // View mode toggle: Danh sách -> Thu gọn -> Danh sách (with data-mode pill indicator)
    expect(container.querySelector('.pl-view-switch')?.getAttribute('data-mode')).toBe('list');
    expect(container.querySelectorAll('.pl-track-thumb')).toHaveLength(4);
    expect(container.querySelector('.pl-tracks-header.is-compact')).toBeNull();
    expect(container.querySelector('.pl-tracks-header .pl-header-artist')).toBeNull();
    clickButton('Thu gọn');
    expect(container.querySelector('.pl-view-switch')?.getAttribute('data-mode')).toBe('compact');
    expect(container.querySelectorAll('.pl-track-row.is-compact')).toHaveLength(4);
    expect(container.querySelectorAll('.pl-track-thumb')).toHaveLength(0);
    const compactHeader = container.querySelector('.pl-tracks-header.is-compact');
    expect(compactHeader).not.toBeNull();
    expect(compactHeader?.querySelector('.pl-track-index')?.textContent).toBe('#');
    expect(compactHeader?.querySelector('.pl-header-title')?.textContent).toBe('Tiêu đề');
    expect(compactHeader?.querySelector('.pl-header-artist')?.textContent).toBe('Nghệ sĩ');
    expect(compactHeader?.querySelector('.pl-track-duration')?.textContent).toBe('Thời lượng');
    const compactRows = [...container.querySelectorAll('.pl-track-row.is-compact')];
    expect(compactRows).toHaveLength(4);
    for (const row of compactRows) {
      expect(row.querySelector('.pl-track-info.is-compact strong')?.textContent).toBeTruthy();
      expect(row.querySelector('.pl-track-info.is-compact small')?.textContent).toBeTruthy();
      expect(row.querySelector('.pl-track-duration')?.textContent).toMatch(/^\d+:\d{2}$/);
    }
    clickButton('Danh sách');
    expect(container.querySelectorAll('.pl-track-thumb')).toHaveLength(4);
    expect(container.querySelector('.pl-tracks-header.is-compact')).toBeNull();

    // Sort tracks by Tiêu đề & Nghệ sĩ, then filter
    const beforeTitles = [...container.querySelectorAll('.pl-track-info strong')].map((el) => el.textContent ?? '');
    clickButton('Sắp xếp theo');
    clickButton('Tiêu đề');
    const byTitle = [...container.querySelectorAll('.pl-track-info strong')].map((el) => el.textContent ?? '');
    expect(byTitle).toEqual([...beforeTitles].sort((a, b) => a.localeCompare(b, 'vi')));

    clickButton('Sắp xếp theo');
    clickButton('Nghệ sĩ');
    const byArtist = [...container.querySelectorAll('.pl-track-info small')].map((el) => el.textContent ?? '');
    expect(byArtist).toEqual([...byArtist].sort((a, b) => a.localeCompare(b, 'vi')));

    const filterInput = container.querySelector<HTMLInputElement>('input[aria-label="Tìm trong danh sách"]')!;
    act(() => setControlValue(filterInput, beforeTitles[0]));
    expect(container.querySelectorAll('.pl-track-row').length).toBeGreaterThanOrEqual(1);
    expect(container.querySelectorAll('.pl-track-row').length).toBeLessThan(4);
    clickButton('Xóa lọc trong danh sách');
    expect(container.querySelectorAll('.pl-track-row')).toHaveLength(4);

    // Play all
    clickButton('Phát tất cả');
    expect(onPlayTracks).toHaveBeenCalledOnce();
    expect(onPlayTracks.mock.calls[0][1]).toBe('V-Pop Đêm Khuya');

    // Instant create new playlist ("+") via mobile switcher -> creates "Danh sách phát của tôi #1" with NO modal popup
    clickButton('Tạo danh sách mới');
    expect(container.querySelector('dialog.pl-dialog')).toBeNull();
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('Danh sách phát của tôi #1');
    expect(container.querySelector('.pl-empty-playlist')).not.toBeNull();
    expect(container.querySelectorAll('.pl-toggle-add-btn')).toHaveLength(1);
    expect(container.querySelector('.pl-add-panel')).not.toBeNull();
    expect(container.querySelector('.personal-playlist-play-btn')).toBeNull();

    // Switch back to "V-Pop Đêm Khuya" and delete via ••• menu -> instant delete + Hoàn tác Undo callback
    const mobileSelect = container.querySelector<HTMLSelectElement>('.pl-mobile-switcher select')!;
    const vpopOpt = [...mobileSelect.options].find((o) => o.text.includes('V-Pop Đêm Khuya'))!;
    act(() => {
      mobileSelect.value = vpopOpt.value;
      mobileSelect.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('V-Pop Đêm Khuya');

    onNotify.mockClear();
    clickButton('Tùy chọn danh sách phát');
    clickButton('Xóa danh sách phát');
    expect(container.querySelector('.pl-confirm-bar')).toBeNull();
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('Danh sách phát của tôi #1');
    expect(onNotify).toHaveBeenCalledWith(expect.objectContaining({
      actionLabel: 'Hoàn tác',
      durationMs: 6000,
      onAction: expect.any(Function),
    }));

    // Undo restores playlist and all 4 tracks
    const undoNotice = onNotify.mock.calls[0][0] as { onAction?: () => void };
    act(() => undoNotice.onAction?.());
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('V-Pop Đêm Khuya');
    expect(container.querySelectorAll('.pl-track-row')).toHaveLength(4);

    // Delete "V-Pop Đêm Khuya" again to finish with fallback to "Danh sách phát của tôi #1"
    clickButton('Tùy chọn danh sách phát');
    clickButton('Xóa danh sách phát');
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('Danh sách phát của tôi #1');
  });

  it('supports URL ?id= selection, inline search "Tìm bài hát cho danh sách của bạn", and "Đề xuất" shelf 1-tap Thêm', () => {
    window.localStorage.setItem('swmusic.youtube-playlists.v1.usr_playlist_a', JSON.stringify([
      { id: 'pl_1', name: 'Danh sách 1', videos: [{ id: 'Zzn9-ATB9aU', title: 'Nàng Thơ', artist: 'Hoàng Dũng' }] },
      { id: 'pl_2', name: 'Danh sách 2', videos: [] },
    ]));
    const onNotify = vi.fn();

    act(() => root.render(
      <MemoryRouter initialEntries={['/playlists?id=pl_2']}>
        <YouTubePlaylistsPage user={USER_A} onNotify={onNotify} />
      </MemoryRouter>,
    ));

    // Selected pl_2 via ?id=pl_2
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('Danh sách 2');

    // Empty playlist shows AddToPlaylistPanel search open + Đề xuất shelf (<= 6 curated tracks)
    const searchInput = container.querySelector<HTMLInputElement>('.rp-add-search input[type="search"]')!;
    expect(searchInput).not.toBeNull();
    const recSection = container.querySelector('.pl-recommend-section')!;
    expect(recSection).not.toBeNull();
    const initialRecRows = [...recSection.querySelectorAll('.pl-inline-row')];
    expect(initialRecRows.length).toBeGreaterThanOrEqual(5);
    expect(initialRecRows.length).toBeLessThanOrEqual(6);

    // Refresh recommendations via "Làm mới"
    const refreshBtn = container.querySelector<HTMLButtonElement>('.pl-refresh-btn')!;
    act(() => refreshBtn.click());

    // Search "Từng Quen" in AddToPlaylistPanel and click 1-tap "+"
    act(() => setControlValue(searchInput, 'Từng Quen'));
    const searchList = container.querySelector('ul[aria-label="Kết quả tìm kiếm bài hát"]')!;
    expect(searchList).not.toBeNull();
    const addTqBtn = [...searchList.querySelectorAll<HTMLButtonElement>('.rp-add-circle-btn')].find((b) =>
      b.getAttribute('aria-label')?.includes('Từng Quen'),
    )!;
    expect(addTqBtn).toBeDefined();
    act(() => addTqBtn.click());

    const updated = JSON.parse(window.localStorage.getItem('swmusic.youtube-playlists.v1.usr_playlist_a')!);
    expect(updated[1].videos.some((v: { id: string }) => v.id === 'zepHPnUDROE')).toBe(true);
    expect(container.querySelector('.pl-tracks')?.textContent).toContain('Từng Quen');

    // Click 1-tap "Thêm" on a recommended track from "Đề xuất"
    const recAddBtn = container.querySelector<HTMLButtonElement>('.pl-recommend-section .pl-inline-add-btn:not(:disabled)')!;
    expect(recAddBtn).not.toBeNull();
    act(() => recAddBtn.click());
    const updatedAfterRec = JSON.parse(window.localStorage.getItem('swmusic.youtube-playlists.v1.usr_playlist_a')!);
    expect(updatedAfterRec[1].videos).toHaveLength(2);
  });

  it('auto-opens PlaylistEditDialog on ?edit=1 and strips edit query param without opening legacy dialog', () => {
    window.localStorage.setItem('swmusic.youtube-playlists.v1.usr_playlist_a', JSON.stringify([
      { id: 'pl_1', name: 'Danh sách 1', videos: [] },
      { id: 'pl_2', name: 'Cà Phê Sáng', description: 'Nhẹ nhàng', videos: [] },
    ]));

    act(() => root.render(
      <MemoryRouter initialEntries={['/playlists?id=pl_2&edit=1']}>
        <YouTubePlaylistsPage user={USER_A} />
        <SearchProbe />
      </MemoryRouter>,
    ));

    expect(container.querySelector('dialog.pl-dialog')).toBeNull();
    expect(document.body.querySelector(':scope > .pl-edit-backdrop')).not.toBeNull();
    const card = document.body.querySelector<HTMLElement>('.pl-edit-card');
    expect(card).not.toBeNull();
    expect(card?.querySelector<HTMLInputElement>('.pl-edit-input')?.value).toBe('Cà Phê Sáng');
    expect(card?.querySelector('.pl-edit-title-mobile')?.textContent).toBe('Tên và thông tin chi tiết');
    expect(card?.querySelector('.pl-edit-cancel-btn')?.textContent).toBe('Hủy');
    expect(card?.querySelector('.pl-edit-delete-btn')?.textContent).toContain('Xóa danh sách phát');
    expect(container.querySelector('[data-testid="pl-search"]')?.textContent).toBe('?id=pl_2');

    // Deleting from PlaylistEditDialog mobile action deletes immediately and shows Hoàn tác toast
    act(() => card?.querySelector<HTMLButtonElement>('.pl-edit-delete-btn')?.click());
    expect(document.body.querySelector('.pl-edit-card')).toBeNull();
    expect(container.querySelector('#personal-playlist-title')?.textContent).toBe('Danh sách 1');
    expect(container.querySelector('.toast-notice .toast-action-btn')?.textContent).toBe('Hoàn tác');
  });
});
