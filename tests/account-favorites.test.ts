import {createHash} from 'node:crypto';
import Fastify from 'fastify';
import {expect, it} from 'vitest';
import type {Track} from '@swmusic/contracts';
import {registerFavoriteRoutes} from '../apps/api/src/accountFavorites';

const origin = 'http://localhost:5173';
const path = '/api/auth/favorites';
const users = [
  {id: 'a6cc590f-f76a-402b-99bb-c209b8a83a73', email: 'first@example.test', displayName: 'First'},
  {id: 'b6cc590f-f76a-402b-99bb-c209b8a83a73', email: 'second@example.test', displayName: 'Second'}
];
const tokens = ['a'.repeat(43), 'b'.repeat(43)];
const sessionHeaders = (index: number) =>
  ({origin, cookie: `swmusic_session=${tokens[index]}`, 'x-swmusic-account': users[index].id});
const favorite = {
  id: 'incompetech:USUAN2400001', provider: 'incompetech', title: 'That Zen Moment', artist: 'Kevin MacLeod',
  duration_ms: 602_000, source_url: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN2400001',
  artwork_url: null, streamable: true
} satisfies Track;
const video = {
  id: 'yt_HsMFcQlxwKs', provider: 'youtube', title: 'Saved video', artist: 'Original artist',
  duration_ms: 180_000, source_url: 'https://www.youtube.com/watch?v=HsMFcQlxwKs',
  youtube_id: 'HsMFcQlxwKs', artwork_url: null, streamable: true
} satisfies Track;

function testFavorites(initialTracks: Track[] = []) {
  const app = Fastify();
  const byAccount = new Map(users.map(({id}) => [id, new Map<string, Track>()]));
  const accountsByTokenHash = new Map(tokens.map((token, index) => [createHash('sha256').update(token).digest('hex'), users[index]]));
  let writes = 0;
  for (const track of initialTracks) byAccount.get(users[0].id)?.set(track.id, track);

  registerFavoriteRoutes(app, async (query, params = []) => {
    if (query.includes('app.account_sessions')) {
      const user = accountsByTokenHash.get(String(params[0]));
      return {rows: user ? [user] : []};
    }
    const library = byAccount.get(String(params[0]));
    if (!library) throw new Error('Expected authenticated account id');
    if (query.includes('app.save_account_favorites')) {
      const tracks = JSON.parse(String(params[1])) as Track[];
      const next = new Map(library);
      for (const track of tracks) {
        if (!next.has(track.id)) next.set(track.id, track);
      }
      if (next.size > 1000) return {rows: [{saved: false}]};
      byAccount.set(String(params[0]), next);
      writes++;
      return {rows: [{saved: true}]};
    }
    expect(query).toContain('app.account_favorites');
    if (query.startsWith('SELECT')) {
      expect(query).toContain('WHERE account_id = $1');
      return {rows: [...library.values()].map((track) => ({track}))};
    }
    expect(query).toContain('WHERE account_id = $1 AND track_id = $2');
    library.delete(String(params[1]));
    writes++;
    return {rows: []};
  }, origin);

  return {app, writeCount: () => writes};
}

it('requires a current session and rejects cross-site mutations', async () => {
  const {app, writeCount} = testFavorites();
  try {
    const anonymous = await app.inject(path);
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.headers['cache-control']).toBe('no-store');
    expect((await app.inject({method: 'PUT', url: path, headers: {origin}, payload: {track: favorite}})).statusCode).toBe(401);

    const foreign = {cookie: sessionHeaders(0).cookie, origin: 'https://other.example.test', 'sec-fetch-site': 'cross-site'};
    expect((await app.inject({method: 'PUT', url: path, headers: foreign, payload: {track: favorite}})).statusCode).toBe(403);
    expect((await app.inject({method: 'DELETE', url: path, query: {trackId: favorite.id}, headers: foreign})).statusCode).toBe(403);
    expect((await app.inject({method: 'POST', url: `${path}/import`, headers: foreign, payload: {tracks: [favorite]}})).statusCode).toBe(403);
    expect(writeCount()).toBe(0);
  } finally {await app.close();}
});

it('distinguishes an anonymous visitor and a storage outage without exposing cookie data', async () => {
  const app = Fastify();
  registerFavoriteRoutes(app, undefined, origin);
  try {
    expect((await app.inject(path)).statusCode).toBe(401);
    const response = await app.inject({url: path, headers: sessionHeaders(0)});
    expect(response.statusCode).toBe(503);
    expect(response.json().error).toBe('favorites_unavailable');
    expect(response.body).not.toContain(tokens[0]);
  } finally {await app.close();}
});

it('isolates favorites by the session owner on reads and mutations', async () => {
  const {app} = testFavorites();
  try {
    const first = sessionHeaders(0);
    const second = sessionHeaders(1);
    const read = async (headers: typeof first) => (await app.inject({url: path, headers})).json().tracks;
    expect((await app.inject({method: 'PUT', url: path, headers: first, payload: {track: favorite}})).statusCode).toBe(204);
    expect(await read(first)).toMatchObject([{id: favorite.id, title: favorite.title}]);
    expect(await read(second)).toEqual([]);
    expect((await app.inject({method: 'DELETE', url: path, query: {trackId: favorite.id}, headers: second})).statusCode).toBe(204);
    expect(await read(first)).toHaveLength(1);
    expect((await app.inject({method: 'DELETE', url: path, query: {trackId: favorite.id}, headers: first})).statusCode).toBe(204);
    expect(await read(first)).toEqual([]);
  } finally {await app.close();}
});

it('rejects reading or changing favorites from a tab displaying a previous account', async () => {
  const {app, writeCount} = testFavorites([favorite]);
  const headers = {...sessionHeaders(1), 'x-swmusic-account': users[0].id};
  try {
    const responses = await Promise.all([
      app.inject({url: path, headers}),
      app.inject({method: 'PUT', url: path, headers, payload: {track: favorite}}),
      app.inject({method: 'DELETE', url: path, query: {trackId: favorite.id}, headers}),
      app.inject({method: 'POST', url: `${path}/import`, headers, payload: {tracks: [favorite]}})
    ]);
    for (const response of responses) {
      expect(response.statusCode).toBe(409);
      expect(response.json()).toMatchObject({error: 'account_scope_changed'});
      expect(response.json()).not.toHaveProperty('tracks');
    }
    expect(writeCount()).toBe(0);
  } finally {await app.close();}
});

it('imports an entire valid batch idempotently and stores only safe display metadata', async () => {
  const {app, writeCount} = testFavorites();
  const headers = sessionHeaders(0);
  try {
    const submit = (tracks: unknown[]) => app.inject({method: 'POST', url: `${path}/import`, headers, payload: {tracks}});
    const unknownSource = {...favorite, id: 'song', provider: 'audius', source_url: 'https://example.test/song'};
    expect((await submit([favorite, unknownSource])).statusCode).toBe(400);
    expect((await submit(Array.from({length: 51}, () => favorite))).statusCode).toBe(400);
    expect(writeCount()).toBe(0);
    const metadata = {...favorite, artwork_url: 'https://example.test/cover', stream_url: 'https://example.test/audio', analytics_allowed: true};
    expect((await submit([metadata, video, metadata])).statusCode).toBe(204);
    expect((await submit([metadata])).statusCode).toBe(204);
    const response = await app.inject({url: path, headers});
    expect(response.json().tracks).toMatchObject([
      {id: favorite.id, streamable: true, artwork_url: null, analytics_allowed: false},
      {id: video.id, streamable: false, source_url: video.source_url}
    ]);
    expect(response.json().tracks[0]).not.toHaveProperty('stream_url');
  } finally {await app.close();}
});

it('rejects additions over the limit and still accepts existing favorites', async () => {
  const existing = Array.from({length: 1000}, (_, index) => ({...favorite, id: `incompetech:USUAN${String(index).padStart(7, '0')}`}));
  const {app} = testFavorites(existing);
  const headers = sessionHeaders(0);
  try {
    const add = (track: Track) => app.inject({method: 'PUT', url: path, headers, payload: {track}});
    const response = await add(favorite);
    expect(response.statusCode).toBe(409);
    expect(response.json().error).toBe('favorites_limit');
    expect((await add(existing[0])).statusCode).toBe(204);
    expect((await app.inject({url: path, headers})).json().tracks).toHaveLength(1000);
    expect((await app.inject({method: 'DELETE', url: path, query: {trackId: existing[0].id}, headers})).statusCode).toBe(204);
    expect((await add(favorite)).statusCode).toBe(204);
  } finally {await app.close();}
});
