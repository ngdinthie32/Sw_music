// @vitest-environment happy-dom
import {act, createElement} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import type {Track} from '@swmusic/contracts';

vi.mock('../apps/web/src/analytics/client', () => ({configureTracking: vi.fn()}));
import {useAccountState} from '../apps/web/src/account/useAccountState';
import {
  createInstantPersonalPlaylist,
  deletePersonalPlaylist,
  readPersonalPlaylists,
  restorePersonalPlaylist,
  savePersonalPlaylists,
} from '../apps/web/src/player/personalPlaylists';

const first = {id: '10000000-0000-4000-8000-000000000001', email: 'first@example.test', displayName: 'First'};
const second = {id: '10000000-0000-4000-8000-000000000002', email: 'second@example.test', displayName: 'Second'};
const favorite = {id: 'jamendo:42', provider: 'jamendo', title: 'Example', artist: 'Test artist',
  duration_ms: 120000, source_url: 'https://www.jamendo.com/track/42/example', artwork_url: null, streamable: true} satisfies Track;

let root: Root;
let container: HTMLDivElement;
let account: ReturnType<typeof useAccountState>;

function Probe() {
  account = useAccountState();
  return null;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it('sends the tab account with favorites and reloads after a stale scope response', async () => {
  let currentUser = first;
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/auth/session') return Response.json({user: currentUser});
    const headers = new Headers(init?.headers);
    if (headers.get('X-SWMusic-Account') !== currentUser.id) {
      return Response.json({error: 'account_scope_changed'}, {status: 409});
    }
    return Response.json({tracks: currentUser === first ? [favorite] : []});
  });
  vi.stubGlobal('fetch', fetchMock);
  await act(async () => root.render(createElement(Probe)));
  expect(account.user).toEqual(first);
  expect(account.favorites).toEqual([favorite]);

  currentUser = second;
  await act(async () => {
    await expect(account.toggleFavorite(favorite)).rejects.toMatchObject({code: 'account_scope_changed'});
  });
  expect(account.user).toEqual(second);
  expect(account.favorites).toEqual([]);
  const scopedCalls = fetchMock.mock.calls.filter(([path]) => path.startsWith('/api/auth/favorites'));
  expect(scopedCalls.map(([, init]) => new Headers(init?.headers).get('X-SWMusic-Account')))
    .toEqual([first.id, first.id, second.id]);
});

it('preserves the active account when the favorites quota rejects a scoped JSON write', async () => {
  const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
    if (path === '/api/auth/session') return Response.json({user: first});
    if (init?.method === 'PUT') {
      expect(new Headers(init.headers).get('X-SWMusic-Account')).toBe(first.id);
      expect(new Headers(init.headers).get('Content-Type')).toBe('application/json');
      expect(JSON.parse(String(init.body))).toEqual({track: favorite});
      return Response.json({error: 'favorites_limit'}, {status: 409});
    }
    return Response.json({tracks: []});
  });
  vi.stubGlobal('fetch', fetchMock);
  await act(async () => root.render(createElement(Probe)));
  await act(async () => {
    await expect(account.toggleFavorite(favorite)).rejects.toMatchObject({code: 'favorites_limit'});
  });
  expect(account.user).toEqual(first);
  expect(account.favoritesReady).toBe(true);
  expect(fetchMock.mock.calls.filter(([path]) => path === '/api/auth/session')).toHaveLength(1);
});

it('deletes and restores a user playlist at its original index with full metadata and tracks', () => {
  window.localStorage.clear();
  savePersonalPlaylists(first.id, [
    {
      id: 'pl_a',
      name: 'Danh sách đầu',
      description: 'Mô tả gốc',
      videos: [
        {id: 'zepHPnUDROE', title: 'Từng Quen', artist: 'Wren Evans', duration_ms: 200000, added_at: 111},
        {id: 'I-Y4kN5LXy8', title: 'Đêm', artist: 'Sơn Tùng', duration_ms: 190000, added_at: 222},
      ],
    },
    {id: 'pl_b', name: 'Danh sách hai', videos: []},
  ]);

  const created = createInstantPersonalPlaylist(first.id)!;
  expect(created.name).toBe('Danh sách phát của tôi #1');
  const [removed] = readPersonalPlaylists(first.id);
  expect(deletePersonalPlaylist(first.id, 'pl_a')).toBe(true);
  expect(readPersonalPlaylists(first.id).map((p) => p.id)).toEqual(['pl_b', created.id]);

  const restored = restorePersonalPlaylist(first.id, removed, 0);
  expect(restored).not.toBeNull();
  const afterRestore = readPersonalPlaylists(first.id);
  expect(afterRestore.map((p) => p.id)).toEqual(['pl_a', 'pl_b', created.id]);
  expect(afterRestore[0].description).toBe('Mô tả gốc');
  expect(afterRestore[0].videos).toHaveLength(2);
  expect(afterRestore[0].videos[0].added_at).toBe(111);
  // Restoring does not leak into another account
  expect(readPersonalPlaylists(second.id)).toEqual([]);
});
