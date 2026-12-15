// @vitest-environment happy-dom
import {createHash} from 'node:crypto';
import Fastify from 'fastify';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {Track} from '@swmusic/contracts';
import {
  ACCOUNT_PLAYLISTS_PATH,
  registerAccountPlaylistRoutes,
  type StoredAccountPlaylist,
  type StoredPlaylistItem,
} from '../apps/api/src/accountPlaylists';
import {createApp} from '../apps/api/src/app';
import {
  addTrackToPersonalPlaylist,
  createPersonalPlaylist,
  deletePersonalPlaylist,
  flushPersonalPlaylistSync,
  getPersonalPlaylistsMigratedKey,
  getPersonalPlaylistsStorageKey,
  PERSONAL_PLAYLISTS_FOCUS_COOLDOWN_MS,
  PERSONAL_PLAYLISTS_SYNC_ERROR_EVENT,
  playlistItemToTrack,
  readPersonalPlaylists,
  renamePersonalPlaylist,
  reorderPersonalPlaylistTracks,
  restorePersonalPlaylist,
  subscribePersonalPlaylists,
  syncPersonalPlaylistsFromServer,
} from '../apps/web/src/player/personalPlaylists';

const origin = 'http://localhost:5173';
const users = [
  {id: 'a6cc590f-f76a-402b-99bb-c209b8a83a73', email: 'first@example.test', displayName: 'First'},
  {id: 'b6cc590f-f76a-402b-99bb-c209b8a83a73', email: 'second@example.test', displayName: 'Second'},
];
const tokens = ['a'.repeat(43), 'b'.repeat(43)];
const sessionHeaders = (index: number) => ({
  origin,
  cookie: `swmusic_session=${tokens[index]}`,
  'x-swmusic-account': users[index].id,
});

const ytTrack: Track = {
  id: 'yt-zepHPnUDROE',
  provider: 'youtube',
  youtube_id: 'zepHPnUDROE',
  title: 'Từng Quen',
  artist: 'Wren Evans',
  duration_ms: 176_000,
  source_url: 'https://www.youtube.com/watch?v=zepHPnUDROE',
  artwork_url: 'https://i.ytimg.com/vi/zepHPnUDROE/hqdefault.jpg',
  streamable: true,
  analytics_allowed: false,
};

const catalogTrack: Track = {
  id: 'incompetech:USUAN2500001',
  provider: 'incompetech',
  title: 'Bossa Antigua',
  artist: 'Kevin MacLeod',
  duration_ms: 245_064,
  source_url: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN2500001',
  stream_url: '/music/incompetech/USUAN2500001.mp3',
  artwork_url: null,
  streamable: true,
  analytics_allowed: true,
};

function createTestPlaylistServer() {
  const app = Fastify();
  const byAccount = new Map<string, StoredAccountPlaylist[]>(users.map(({id}) => [id, []]));
  const accountsByTokenHash = new Map(
    tokens.map((token, index) => [createHash('sha256').update(token).digest('hex'), users[index]]),
  );

  registerAccountPlaylistRoutes(
    app,
    async (sql, params = []) => {
      if (sql.includes('app.account_sessions')) {
        const user = accountsByTokenHash.get(String(params[0]));
        return {rows: user ? [user] : []};
      }

      const accountId = String(params[0]);
      const list = byAccount.get(accountId);
      if (!list) return {rows: [{status: 'account_not_found'}]};

      if (sql.includes('app.save_account_playlist')) {
        const [, rawId, mode, rawName, rawDesc, rawItemsJson, rawIndex] = params;
        const playlistId = String(rawId);
        const writeMode = String(mode);
        const incomingItems: StoredPlaylistItem[] | null =
          rawItemsJson !== null && rawItemsJson !== undefined
            ? (JSON.parse(String(rawItemsJson)) as StoredPlaylistItem[])
            : null;
        if (incomingItems && incomingItems.length > 500) {
          return {rows: [{status: 'items_limit'}]};
        }
        const existingIdx = list.findIndex((p) => p.id === playlistId);
        if (writeMode === 'update' && existingIdx === -1) {
          return {rows: [{status: 'not_found'}]};
        }
        if (existingIdx === -1) {
          if (list.length >= 100) {
            return {rows: [{status: 'playlists_limit'}]};
          }
          const created: StoredAccountPlaylist = {
            id: playlistId,
            name: String(rawName),
            ...(rawDesc ? {description: String(rawDesc)} : {}),
            videos: incomingItems ?? [],
          };
          if (typeof rawIndex === 'number' && rawIndex >= 0 && rawIndex <= list.length) {
            list.splice(rawIndex, 0, created);
          } else {
            list.push(created);
          }
        } else {
          const target = list[existingIdx];
          if (rawName !== null && rawName !== undefined) target.name = String(rawName);
          if (rawDesc !== null && rawDesc !== undefined) {
            const desc = String(rawDesc).trim();
            if (desc) target.description = desc;
            else delete target.description;
          }
          if (incomingItems !== null) target.videos = incomingItems;
        }
        return {rows: [{status: 'ok'}]};
      }

      if (sql.includes('app.import_account_playlists')) {
        const incoming = JSON.parse(String(params[1])) as Array<{
          id: string;
          name: string;
          description: string;
          videos: StoredPlaylistItem[];
        }>;
        const existingIds = new Set(list.map((p) => p.id));
        const newEntries = incoming.filter((p) => !existingIds.has(p.id));
        if (list.length + newEntries.length > 100) {
          return {rows: [{status: 'playlists_limit'}]};
        }
        for (const pl of incoming) {
          if (pl.videos.length > 500) return {rows: [{status: 'items_limit'}]};
        }
        for (const pl of newEntries) {
          list.push({
            id: pl.id,
            name: pl.name,
            ...(pl.description ? {description: pl.description} : {}),
            videos: pl.videos,
          });
        }
        return {rows: [{status: 'ok'}]};
      }

      if (sql.startsWith('DELETE FROM app.account_playlists')) {
        const playlistId = String(params[1]);
        const idx = list.findIndex((p) => p.id === playlistId);
        if (idx === -1) return {rows: []};
        list.splice(idx, 1);
        return {rows: [{playlist_id: playlistId}]};
      }

      if (sql.includes('WHERE p.account_id = $1 AND p.playlist_id = $2')) {
        const found = list.find((p) => p.id === String(params[1]));
        return {
          rows: found
            ? [{id: found.id, name: found.name, description: found.description ?? '', videos: found.videos}]
            : [],
        };
      }

      if (sql.includes('WHERE p.account_id = $1')) {
        return {
          rows: list.map((p) => ({
            id: p.id,
            name: p.name,
            description: p.description ?? '',
            videos: p.videos,
          })),
        };
      }

      throw new Error(`Unhandled SQL in playlist test: ${sql}`);
    },
    origin,
  );

  return {app, byAccount};
}

describe('Account Playlists API & Multi-Device Frontend Sync', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('enforces session authentication, CSRF Origin check, and X-SWMusic-Account scope header', async () => {
    const {app} = createTestPlaylistServer();
    try {
      const anonymous = await app.inject(ACCOUNT_PLAYLISTS_PATH);
      expect(anonymous.statusCode).toBe(401);
      expect(anonymous.headers['cache-control']).toBe('no-store');

      // Cross-site CSRF blocked on POST, PATCH, DELETE
      const foreign = {
        cookie: sessionHeaders(0).cookie,
        'x-swmusic-account': users[0].id,
        origin: 'https://evil.example.test',
        'sec-fetch-site': 'cross-site',
      };
      expect(
        (await app.inject({method: 'POST', url: ACCOUNT_PLAYLISTS_PATH, headers: foreign, payload: {name: 'Evil'}}))
          .statusCode,
      ).toBe(403);
      expect(
        (
          await app.inject({
            method: 'PATCH',
            url: `${ACCOUNT_PLAYLISTS_PATH}/pl_1`,
            headers: foreign,
            payload: {name: 'Evil'},
          })
        ).statusCode,
      ).toBe(403);
      expect(
        (await app.inject({method: 'DELETE', url: `${ACCOUNT_PLAYLISTS_PATH}/pl_1`, headers: foreign})).statusCode,
      ).toBe(403);

      // Mismatched X-SWMusic-Account rejected with 409 account_scope_changed
      const staleScope = {...sessionHeaders(1), 'x-swmusic-account': users[0].id};
      for (const res of [
        await app.inject({url: ACCOUNT_PLAYLISTS_PATH, headers: staleScope}),
        await app.inject({method: 'POST', url: ACCOUNT_PLAYLISTS_PATH, headers: staleScope, payload: {name: 'Stale'}}),
        await app.inject({
          method: 'PATCH',
          url: `${ACCOUNT_PLAYLISTS_PATH}/pl_1`,
          headers: staleScope,
          payload: {name: 'Stale'},
        }),
        await app.inject({method: 'DELETE', url: `${ACCOUNT_PLAYLISTS_PATH}/pl_1`, headers: staleScope}),
      ]) {
        expect(res.statusCode).toBe(409);
        expect(res.json().error).toBe('account_scope_changed');
      }
    } finally {
      await app.close();
    }
  });

  it('supports CRUD per user.id, prevents IDOR across accounts, and locks YouTube compliance flags', async () => {
    const {app} = createTestPlaylistServer();
    const userA = sessionHeaders(0);
    const userB = sessionHeaders(1);

    try {
      // Create playlist for User A with YouTube item trying to spoof streamable:true & analytics_allowed:true
      const createRes = await app.inject({
        method: 'POST',
        url: ACCOUNT_PLAYLISTS_PATH,
        headers: userA,
        payload: {
          id: 'pl_a1',
          name: 'Nhạc V-Pop Của A',
          description: 'Tuyển tập đêm khuya',
          videos: [
            {
              id: 'zepHPnUDROE',
              provider: 'youtube',
              youtube_id: 'zepHPnUDROE',
              title: 'Từng Quen',
              artist: 'Wren Evans',
              duration_ms: 176000,
              streamable: true,
              analytics_allowed: true,
            },
            catalogTrack,
          ],
        },
      });
      expect(createRes.statusCode).toBe(201);
      const created = createRes.json().playlist;
      expect(created.id).toBe('pl_a1');
      expect(created.videos).toHaveLength(2);
      // YouTube item strictly locked to streamable: false, analytics_allowed: false
      expect(created.videos[0]).toMatchObject({
        id: 'zepHPnUDROE',
        provider: 'youtube',
        streamable: false,
        analytics_allowed: false,
      });
      expect(created.videos[0]).not.toHaveProperty('stream_url');

      // IDOR check: User B sees 0 playlists and gets 404 when trying to PATCH or DELETE User A's playlist
      const listB = await app.inject({url: ACCOUNT_PLAYLISTS_PATH, headers: userB});
      expect(listB.statusCode).toBe(200);
      expect(listB.json().playlists).toEqual([]);

      const idorPatch = await app.inject({
        method: 'PATCH',
        url: `${ACCOUNT_PLAYLISTS_PATH}/pl_a1`,
        headers: userB,
        payload: {name: 'B chiếm quyền'},
      });
      expect(idorPatch.statusCode).toBe(404);

      const idorDelete = await app.inject({
        method: 'DELETE',
        url: `${ACCOUNT_PLAYLISTS_PATH}/pl_a1`,
        headers: userB,
      });
      expect(idorDelete.statusCode).toBe(404);

      // User A's playlist remains intact
      const listA = await app.inject({url: ACCOUNT_PLAYLISTS_PATH, headers: userA});
      expect(listA.json().playlists).toHaveLength(1);
      expect(listA.json().playlists[0].name).toBe('Nhạc V-Pop Của A');

      // Rejects non-allowlisted artwork_url and stream_url
      const badArtwork = await app.inject({
        method: 'PATCH',
        url: `${ACCOUNT_PLAYLISTS_PATH}/pl_a1`,
        headers: userA,
        payload: {
          videos: [
            {
              id: 'zepHPnUDROE',
              provider: 'youtube',
              title: 'Từng Quen',
              artist: 'Wren Evans',
              artwork_url: 'https://evil.example.test/cover.jpg',
            },
          ],
        },
      });
      expect(badArtwork.statusCode).toBe(400);

      const badStream = await app.inject({
        method: 'PATCH',
        url: `${ACCOUNT_PLAYLISTS_PATH}/pl_a1`,
        headers: userA,
        payload: {
          videos: [
            {
              id: 'jamendo:42',
              provider: 'jamendo',
              title: 'Jam Track',
              artist: 'Artist',
              duration_ms: 180000,
              stream_url: 'https://evil.example.test/stream.mp3',
            },
          ],
        },
      });
      expect(badStream.statusCode).toBe(400);

      // Valid PATCH by owner User A (rename + reorder)
      const patchRes = await app.inject({
        method: 'PATCH',
        url: `${ACCOUNT_PLAYLISTS_PATH}/pl_a1`,
        headers: userA,
        payload: {
          name: 'Nhạc Đã Sửa',
          description: '',
          videos: [created.videos[1], created.videos[0]],
        },
      });
      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json().playlist.name).toBe('Nhạc Đã Sửa');
      expect(patchRes.json().playlist.description).toBeUndefined();
      expect(patchRes.json().playlist.videos.map((v: {id: string}) => v.id)).toEqual([
        'incompetech:USUAN2500001',
        'zepHPnUDROE',
      ]);

      // Valid DELETE by owner User A
      const delRes = await app.inject({
        method: 'DELETE',
        url: `${ACCOUNT_PLAYLISTS_PATH}/pl_a1`,
        headers: userA,
      });
      expect(delRes.statusCode).toBe(204);
      expect((await app.inject({url: ACCOUNT_PLAYLISTS_PATH, headers: userA})).json().playlists).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it('enforces hard limits: max 100 playlists/account, max 500 items/playlist, name 1..120, desc <= 500, item <= 16 KB', async () => {
    const {app, byAccount} = createTestPlaylistServer();
    const userA = sessionHeaders(0);

    try {
      // Name > 120 chars & description > 500 chars rejected
      expect(
        (
          await app.inject({
            method: 'POST',
            url: ACCOUNT_PLAYLISTS_PATH,
            headers: userA,
            payload: {name: 'A'.repeat(121)},
          })
        ).statusCode,
      ).toBe(400);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: ACCOUNT_PLAYLISTS_PATH,
            headers: userA,
            payload: {name: 'Valid', description: 'D'.repeat(501)},
          })
        ).statusCode,
      ).toBe(400);

      // Item > 16 KB rejected
      const hugeItem = {
        id: 'zepHPnUDROE',
        provider: 'youtube',
        title: 'Từng Quen',
        artist: 'Wren Evans',
        extra_padding: 'X'.repeat(17_000),
      };
      const hugeRes = await app.inject({
        method: 'POST',
        url: ACCOUNT_PLAYLISTS_PATH,
        headers: userA,
        payload: {name: 'Huge Metadata', videos: [hugeItem]},
      });
      expect(hugeRes.statusCode).toBe(400);
      expect(hugeRes.json().error).toBe('playlist_item_too_large');

      // > 500 items in a playlist rejected with 409
      const over500 = Array.from({length: 501}, (_, idx) => ({
        id: `vid${String(idx).padStart(8, '0')}`,
        provider: 'youtube',
        title: `Track ${idx}`,
        artist: 'Artist',
      }));
      const itemsLimitRes = await app.inject({
        method: 'POST',
        url: ACCOUNT_PLAYLISTS_PATH,
        headers: userA,
        payload: {name: 'Over 500', videos: over500},
      });
      expect(itemsLimitRes.statusCode).toBe(409);
      expect(itemsLimitRes.json().error).toBe('playlist_items_limit');

      // Fill 100 playlists -> 101st playlist rejected with 409
      byAccount.set(
        users[0].id,
        Array.from({length: 100}, (_, idx) => ({
          id: `pl_${idx}`,
          name: `Playlist #${idx}`,
          videos: [],
        })),
      );
      const pl101Res = await app.inject({
        method: 'POST',
        url: ACCOUNT_PLAYLISTS_PATH,
        headers: userA,
        payload: {id: 'pl_101', name: 'Playlist #101'},
      });
      expect(pl101Res.statusCode).toBe(409);
      expect(pl101Res.json().error).toBe('playlists_limit');
    } finally {
      await app.close();
    }
  });

  it('migrates legacy localStorage playlists exactly once, syncs optimistic mutations, and rolls back on server 409', async () => {
    const {app, byAccount} = createTestPlaylistServer();
    const userId = users[0].id;
    const headers = sessionHeaders(0);

    // Bridge browser fetch('/api/account/playlists*') directly to Fastify app.inject
    const fetchBridge = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
      if (!url.startsWith(ACCOUNT_PLAYLISTS_PATH)) {
        return Response.json({});
      }
      const reqHeaders = new Headers(init?.headers);
      const injected = await app.inject({
        method: (init?.method ?? 'GET') as 'GET' | 'POST' | 'PATCH' | 'DELETE',
        url,
        headers: {
          origin: headers.origin,
          cookie: headers.cookie,
          ...(reqHeaders.get('X-SWMusic-Account')
            ? {'x-swmusic-account': reqHeaders.get('X-SWMusic-Account')!}
            : {}),
          ...(reqHeaders.get('Content-Type') ? {'content-type': reqHeaders.get('Content-Type')!} : {}),
        },
        payload: typeof init?.body === 'string' ? init.body : undefined,
      });
      return new Response(injected.statusCode === 204 ? null : injected.body, {
        status: injected.statusCode,
        headers: {'content-type': 'application/json'},
      });
    });
    vi.stubGlobal('fetch', fetchBridge);

    try {
      // Seed legacy localStorage playlist before server has any records
      const storageKey = getPersonalPlaylistsStorageKey(userId)!;
      const migratedKey = getPersonalPlaylistsMigratedKey(userId)!;
      window.localStorage.setItem(
        storageKey,
        JSON.stringify([
          {
            id: 'pl_legacy_1',
            name: 'Legacy Local Playlist',
            description: 'Từ thiết bị cũ',
            videos: [{id: 'zepHPnUDROE', title: 'Từng Quen', artist: 'Wren Evans'}],
          },
        ]),
      );
      expect(window.localStorage.getItem(migratedKey)).toBeNull();

      // 1. Initial subscribe/sync migrates legacy playlist once to PostgreSQL
      const updates: number[] = [];
      const unsub = subscribePersonalPlaylists(userId, (pls) => updates.push(pls.length));
      const synced = await syncPersonalPlaylistsFromServer(userId);
      expect(synced).toHaveLength(1);
      expect(byAccount.get(userId)).toHaveLength(1);
      expect(byAccount.get(userId)?.[0].id).toBe('pl_legacy_1');
      expect(window.localStorage.getItem(migratedKey)).toBe('1');

      // 2. Optimistic create -> add track -> rename -> reorder -> delete -> undo restore
      const created = createPersonalPlaylist(userId, 'Danh sách mới', 'Đồng bộ cloud')!;
      expect(created).not.toBeNull();
      expect(addTrackToPersonalPlaylist(userId, created.id, ytTrack).ok).toBe(true);
      expect(addTrackToPersonalPlaylist(userId, created.id, catalogTrack).ok).toBe(true);
      expect(renamePersonalPlaylist(userId, created.id, 'Danh sách Đã Đổi Tên', 'Mô tả mới')).toBe(true);
      expect(reorderPersonalPlaylistTracks(userId, created.id, 1, 0)).toBe(true);
      await flushPersonalPlaylistSync(userId);

      const serverListAfterEdit = byAccount.get(userId)!;
      expect(serverListAfterEdit).toHaveLength(2);
      const serverCreated = serverListAfterEdit.find((p) => p.id === created.id)!;
      expect(serverCreated.name).toBe('Danh sách Đã Đổi Tên');
      expect(serverCreated.videos.map((v) => v.id)).toEqual(['incompetech:USUAN2500001', 'zepHPnUDROE']);

      // Delete & Undo restore at index 0
      const snapshotToRestore = readPersonalPlaylists(userId).find((p) => p.id === created.id)!;
      expect(deletePersonalPlaylist(userId, created.id)).toBe(true);
      await flushPersonalPlaylistSync(userId);
      expect(byAccount.get(userId)?.map((p) => p.id)).toEqual(['pl_legacy_1']);

      expect(restorePersonalPlaylist(userId, snapshotToRestore, 0)).not.toBeNull();
      await flushPersonalPlaylistSync(userId);
      expect(byAccount.get(userId)?.map((p) => p.id)).toEqual([created.id, 'pl_legacy_1']);

      // Delete all playlists on server -> syncing again must NOT re-migrate because migratedKey === '1'
      expect(deletePersonalPlaylist(userId, created.id)).toBe(true);
      expect(deletePersonalPlaylist(userId, 'pl_legacy_1')).toBe(true);
      await flushPersonalPlaylistSync(userId);
      expect(byAccount.get(userId)).toEqual([]);
      await syncPersonalPlaylistsFromServer(userId);
      expect(byAccount.get(userId)).toEqual([]);

      // 3. Server quota rejection (100 playlists already on server from another device) rolls back optimistic local create
      byAccount.set(
        userId,
        Array.from({length: 100}, (_, idx) => ({id: `srv_${idx}`, name: `Server ${idx}`, videos: []})),
      );
      const syncErrors: Array<{status: number; error: string}> = [];
      const onErr = (ev: Event) => {
        const detail = (ev as CustomEvent<{status: number; error: string}>).detail;
        syncErrors.push({status: detail.status, error: detail.error});
      };
      window.addEventListener(PERSONAL_PLAYLISTS_SYNC_ERROR_EVENT, onErr);

      // Local cache currently has 0 items, so optimistic create succeeds locally first, then server rejects with 409 -> rollback to 0
      const optimisticOverQuota = createPersonalPlaylist(userId, 'Vượt trần trên server');
      expect(optimisticOverQuota).not.toBeNull();
      expect(readPersonalPlaylists(userId)).toHaveLength(1);
      await flushPersonalPlaylistSync(userId);

      expect(readPersonalPlaylists(userId)).toEqual([]);
      expect(syncErrors).toEqual([{status: 409, error: 'playlists_limit'}]);

      window.removeEventListener(PERSONAL_PLAYLISTS_SYNC_ERROR_EVENT, onErr);
      unsub();
      expect(updates.length).toBeGreaterThan(0);
    } finally {
      await app.close();
    }
  });

  it('enforces @fastify/rate-limit (60/min) on /api/account/playlists via createApp and blocks unauthenticated bodies pre-parse', async () => {
    const app = createApp({
      async ping() {},
      async insert() {
        return 0;
      },
      async query() {
        return {rows: []};
      },
    });

    try {
      let lastStatus = 0;
      for (let i = 0; i < 61; i++) {
        const res = await app.inject({
          method: 'POST',
          url: ACCOUNT_PLAYLISTS_PATH,
          remoteAddress: '127.0.0.77',
          headers: {origin, 'content-type': 'application/json'},
          payload: '{not_parsed_when_unauthenticated',
        });
        expect(res.headers['x-ratelimit-limit']).toBe('60');
        lastStatus = res.statusCode;
        if (i < 60) {
          expect(res.statusCode).toBe(401);
        }
      }
      expect(lastStatus).toBe(429);
    } finally {
      await app.close();
    }
  });

  it('keeps streamable:false for YouTube in playlistItemToTrack, reconciles overlapping failed mutations, and throttles window.focus syncs', async () => {
    // 1. YouTube playlistItemToTrack keeps streamable: false and analytics_allowed: false
    const convertedYt = playlistItemToTrack(
      {
        id: 'zepHPnUDROE',
        title: 'Từng Quen',
        artist: 'Wren Evans',
        provider: 'youtube',
        stream_url: 'https://example.test/should-not-make-youtube-streamable.mp3',
      },
      'V-Pop',
    );
    expect(convertedYt.provider).toBe('youtube');
    expect(convertedYt.streamable).toBe(false);
    expect(convertedYt.analytics_allowed).toBe(false);
    expect(PERSONAL_PLAYLISTS_FOCUS_COOLDOWN_MS).toBe(20_000);

    const convertedCatalog = playlistItemToTrack(
      {
        id: 'incompetech:USUAN2500001',
        title: 'Bossa Antigua',
        artist: 'Kevin MacLeod',
        provider: 'incompetech',
        stream_url: '/music/incompetech/USUAN2500001.mp3',
      },
      'Open Music',
    );
    expect(convertedCatalog.streamable).toBe(true);

    // 2. Overlapping mutations: rev 1 rejected by server (409) AFTER rev 2 was already queued -> reconciles local cache from server
    const {app, byAccount} = createTestPlaylistServer();
    const userId = users[1].id;
    const headers = sessionHeaders(1);

    let getCount = 0;
    let failFirstPost = true;
    const fetchBridge = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
      if (!url.startsWith(ACCOUNT_PLAYLISTS_PATH)) return Response.json({});
      const method = (init?.method ?? 'GET') as 'GET' | 'POST' | 'PATCH' | 'DELETE';
      if (method === 'GET') getCount += 1;
      if (method === 'POST' && failFirstPost) {
        failFirstPost = false;
        return new Response(JSON.stringify({error: 'playlists_limit', message: 'Quota hit'}), {
          status: 409,
          headers: {'content-type': 'application/json'},
        });
      }
      const reqHeaders = new Headers(init?.headers);
      const injected = await app.inject({
        method,
        url,
        headers: {
          origin: headers.origin,
          cookie: headers.cookie,
          ...(reqHeaders.get('X-SWMusic-Account')
            ? {'x-swmusic-account': reqHeaders.get('X-SWMusic-Account')!}
            : {}),
          ...(reqHeaders.get('Content-Type') ? {'content-type': reqHeaders.get('Content-Type')!} : {}),
        },
        payload: typeof init?.body === 'string' ? init.body : undefined,
      });
      return new Response(injected.statusCode === 204 ? null : injected.body, {
        status: injected.statusCode,
        headers: {'content-type': 'application/json'},
      });
    });
    vi.stubGlobal('fetch', fetchBridge);

    try {
      byAccount.set(userId, [{id: 'pl_existing', name: 'Server Authoritative', videos: []}]);
      await syncPersonalPlaylistsFromServer(userId);
      expect(readPersonalPlaylists(userId).map((p) => p.id)).toEqual(['pl_existing']);

      // Enqueue two mutations back-to-back before the first network response settles:
      // pl1 (rev 1) will fail with 409; pl2 (rev 2) will succeed on the server.
      const pl1 = createPersonalPlaylist(userId, 'Bị từ chối 409')!;
      const pl2 = createPersonalPlaylist(userId, 'Thành công hợp lệ')!;
      expect(readPersonalPlaylists(userId).map((p) => p.id)).toEqual(['pl_existing', pl1.id, pl2.id]);

      await flushPersonalPlaylistSync(userId);

      // Reconciled with server: pl1 is removed while pl_existing & pl2 remain intact!
      expect(readPersonalPlaylists(userId).map((p) => p.id)).toEqual(['pl_existing', pl2.id]);

      // 3. window.focus cooldown (20s) prevents spamming GET /api/account/playlists while { force: true } bypasses cooldown
      let fakeNow = 1_000_000;
      vi.spyOn(Date, 'now').mockImplementation(() => fakeNow);

      const unsub = subscribePersonalPlaylists(userId, () => {});
      await flushPersonalPlaylistSync(userId);
      const countAfterMount = getCount;

      // Rapid tab switches within 20s fire 0 extra GET calls
      fakeNow += 5_000;
      window.dispatchEvent(new Event('focus'));
      fakeNow += 10_000;
      window.dispatchEvent(new Event('focus'));
      await flushPersonalPlaylistSync(userId);
      expect(getCount).toBe(countAfterMount);

      // Direct { force: true } sync still bypasses the window.focus cooldown immediately
      await syncPersonalPlaylistsFromServer(userId, {force: true});
      expect(getCount).toBe(countAfterMount + 1);

      // Focus right after force sync is still throttled for another 20s
      fakeNow += 10_000;
      window.dispatchEvent(new Event('focus'));
      await flushPersonalPlaylistSync(userId);
      expect(getCount).toBe(countAfterMount + 1);

      // After cooldown window passes (>= 20_000 ms), focus refreshes once
      fakeNow += PERSONAL_PLAYLISTS_FOCUS_COOLDOWN_MS;
      window.dispatchEvent(new Event('focus'));
      await flushPersonalPlaylistSync(userId);
      expect(getCount).toBe(countAfterMount + 2);

      unsub();
    } finally {
      await app.close();
    }
  });
});
