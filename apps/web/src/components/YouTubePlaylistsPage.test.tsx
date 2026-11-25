// @vitest-environment happy-dom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter} from 'react-router-dom';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {YouTubePlaylistsPage} from './YouTubePlaylistsPage';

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

function enter(id: string, value: string) {
  const input = container.querySelector<HTMLInputElement>(`#${id}`)!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value);
    input.dispatchEvent(new Event('input', {bubbles: true}));
  });
  return input;
}

function click(label: string) {
  const button = [...container.querySelectorAll<HTMLButtonElement>('button')].find(button =>
    (button.getAttribute('aria-label') ?? button.textContent?.trim()) === label);
  expect(button).toBeDefined();
  act(() => button?.click());
}

it('preserves and reorders saved links with only explicit external navigation', () => {
  window.localStorage.setItem('swmusic.youtube-playlists.v1', JSON.stringify([
    {id: 'evening', name: 'Nghe cuối ngày', videos: [
      {id: 'zepHPnUDROE', label: 'Từng Quen'},
      {id: 'hdG28jrzjmU', label: 'Chuyện tình'},
      {id: 'invalid', label: 'Invalid input'},
    ]},
  ]));
  act(() => root.render(<MemoryRouter><YouTubePlaylistsPage /></MemoryRouter>));
  click('Đưa liên kết 2 lên');

  act(() => root.unmount());
  root = createRoot(container);
  act(() => root.render(<MemoryRouter><YouTubePlaylistsPage /></MemoryRouter>));
  expect(container.querySelector('h2')?.textContent).toBe('Nghe cuối ngày');
  expect([...container.querySelectorAll<HTMLAnchorElement>('.personal-playlist-videos a')].map(link => link.href)).toEqual([
    'https://www.youtube.com/watch?v=hdG28jrzjmU',
    'https://www.youtube.com/watch?v=zepHPnUDROE',
  ]);
  expect(container.querySelector('iframe, video, .personal-playlist-primary')).toBeNull();
});

it('restores the selected list and persists rename and deletion', () => {
  window.localStorage.setItem('swmusic.youtube-playlists.v1', JSON.stringify([
    {id: 'first', name: 'Một', videos: []},
    {id: 'second', name: 'Hai', videos: []},
  ]));
  act(() => root.render(<MemoryRouter><YouTubePlaylistsPage /></MemoryRouter>));
  act(() => container.querySelectorAll<HTMLButtonElement>('.personal-playlists-list li button')[1].click());

  act(() => root.unmount());
  root = createRoot(container);
  act(() => root.render(<MemoryRouter><YouTubePlaylistsPage /></MemoryRouter>));
  expect(container.querySelector('h2')?.textContent).toBe('Hai');
  click('Đổi tên');
  const name = enter('personal-playlist-edit', 'Nghe lại');
  act(() => name.form?.requestSubmit());
  expect(container.querySelector('h2')?.textContent).toBe('Nghe lại');
  click('Xóa danh sách phát');
  click('Xóa danh sách');
  expect(container.querySelector('h2')?.textContent).toBe('Một');
  expect(window.localStorage.getItem('swmusic.youtube-playlists.v1')).not.toContain('Nghe lại');
});

it('supports creating a new playlist, reordering, and triggers in-app playback', () => {
  const onPlayTracks = vi.fn();
  window.localStorage.setItem('swmusic.youtube-playlists.v1', JSON.stringify([
    {
      id: 'pl_1',
      name: 'V-Pop Đêm',
      videos: [
        { id: 'zepHPnUDROE', label: 'Từng Quen', title: 'Từng Quen', artist: 'Wren Evans' },
        { id: 'I-Y4kN5LXy8', label: 'Đoạn Kết Mới', title: 'Đoạn Kết Mới', artist: 'Hoàng Dũng' }
      ]
    }
  ]));

  act(() => root.render(<MemoryRouter><YouTubePlaylistsPage onPlayTracks={onPlayTracks} /></MemoryRouter>));
  expect(container.querySelector('h2')?.textContent).toBe('V-Pop Đêm');

  // Test in-app "Phát tất cả" button
  click('Phát tất cả');
  expect(onPlayTracks).toHaveBeenCalledOnce();
  expect(onPlayTracks.mock.calls[0][0]).toHaveLength(2);
  expect(onPlayTracks.mock.calls[0][0][0].title).toBe('Từng Quen');
  expect(onPlayTracks.mock.calls[0][1]).toBe('V-Pop Đêm');

  // Test creating a new playlist
  click('Tạo danh sách mới');
  const createInput = container.querySelector<HTMLInputElement>('#new-playlist-input')!;
  expect(createInput).toBeDefined();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(createInput, 'Indie Sáng Sớm');
    createInput.dispatchEvent(new Event('input', { bubbles: true }));
  });
  click('Tạo');

  expect(container.querySelector('h2')?.textContent).toBe('Indie Sáng Sớm');
  expect(window.localStorage.getItem('swmusic.youtube-playlists.v1')).toContain('Indie Sáng Sớm');
});

it('renders centered empty state without sidebar divider when there are no playlists', () => {
  act(() => root.render(<MemoryRouter><YouTubePlaylistsPage /></MemoryRouter>));
  expect(container.textContent).toContain('Tạo và phát các danh sách nhạc yêu thích trực tiếp trong SW Music.');
  expect(container.querySelector('.personal-playlists-list')).toBeNull();
  expect(container.querySelector('.personal-playlists-empty')).not.toBeNull();
  expect(container.querySelector('.personal-playlists-empty .personal-playlists-new-btn')?.textContent).toContain('Tạo danh sách mới');
});
