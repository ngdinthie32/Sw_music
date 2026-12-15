import {it,expect,vi} from 'vitest';
import {createApp, type StampedEvent} from '../apps/api/src/app';
import {readFileSync} from 'node:fs';
import type {ListeningEvent} from '@swmusic/contracts';

const approvedAudius = {
  provider: 'audius', provider_track_id: 'one', title: 'Reviewed track', artist: 'Artist', duration_ms: 180000,
  source_page_url: 'https://audius.co/artist/track', stream_url: 'https://api.audius.co/v1/tracks/one/stream',
  artwork_url: null, license_type: 'Documented permission', license_url: 'https://example.test/music-license',
  attribution_text: 'Artist · Audius', license_checked_at: '2026-11-16T01:00:00Z', analytics_allowed: false,
  shelf_id: 'night_session'
};
it('accepts a valid batch once, deduplicates retries, rejects untrusted identity',async()=>{
  vi.stubEnv('TELEMETRY_DEV_ENABLED', 'true');
  const saved=new Map<string,ListeningEvent | StampedEvent>();
  const app=createApp({async ping(){},async insert(events){let n=0;for(const event of events)if(!saved.has(event.event_id)){saved.set(event.event_id,event);n++;}return n;}});
  try{
    const events=JSON.parse(readFileSync('tests/fixtures/F1.json','utf8')).events;
    const send=(body:Record<string,unknown>)=>app.inject({method:'POST',url:'/api/events',payload:body});
    expect((await send({events})).json().accepted).toBe(events.length);
    expect((await send({events})).json().accepted).toBe(0);
    expect((await send({events:[{...events[0],user_id:crypto.randomUUID()}]})).statusCode).toBe(400);
    expect((await app.inject('/api/ready')).statusCode).toBe(200);
  }finally{await app.close();vi.unstubAllEnvs();}
});
it('fails readiness and ingest honestly if database is unavailable',async()=>{
  const app=createApp({async ping(){throw Error('db');},async insert(){throw Error('db');}});
  try{expect((await app.inject('/api/health')).statusCode).toBe(200);expect((await app.inject('/api/ready')).statusCode).toBe(503);
    const events=JSON.parse(readFileSync('tests/fixtures/F1.json','utf8')).events;
    expect((await app.inject({method:'POST',url:'/api/events',payload:{events}})).statusCode).toBe(503);
  }finally{await app.close();}
});
it('reports a connected database with a missing schema as unready', async () => {
  const app = createApp({async ping() {return 'schema_incomplete';}, async insert() {return 0;}});
  try {
    expect((await app.inject('/api/health')).statusCode).toBe(200);
    const response = await app.inject('/api/ready');
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({database: 'unavailable', reason: 'schema_incomplete'});
  } finally {await app.close();}
});
it('applies configured API rate limits and preserves telemetry CORS', async () => {
  const origin = 'http://127.0.0.1:5173';
  const app = createApp({async ping() {}, async insert() {return 0;}});
  try {
    for (const path of ['/api/tracks/discover?feed=invalid', '/api/tracks/search?q=']) {
      const response = await app.inject(path);
      expect(response.statusCode).toBe(400);
      expect(response.headers['x-ratelimit-limit']).toBe('20');
    }
    for (const path of ['/api/tracks/curated', '/api/tracks/availability?provider=incompetech&id=incompetech%3AUSUAN1100084', '/api/albums']) {
      const response = await app.inject(path);
      expect(response.headers['x-ratelimit-limit']).toBe('60');
    }
    const telemetry = await app.inject({method: 'POST', url: '/api/events', headers: {origin}, payload: {}});
    expect(telemetry.headers['x-ratelimit-limit']).toBe('120');
    expect(telemetry.headers['access-control-allow-origin']).toBe(origin);
    expect((await app.inject('/api/health')).statusCode).toBe(200);
  } finally {await app.close();}
});
it('intersects streamable Audius results with reviewed sources for both search and discovery', async () => {
  const track = {title: 'Upstream title', duration: 180, permalink: '/artist/track', user: {name: 'Artist'}, is_streamable: true};
  const fetcher: typeof fetch = async (request) => new URL(String(request)).hostname === 'itunes.apple.com'
    ? Response.json({results: []})
    : Response.json({data: [
      {...track, id: 'one'}, {...track, id: 'two', is_streamable: false},
      {...track, id: 'three', is_stream_gated: true}, {...track, id: 'four'}
    ]});
  const app = createApp({
    async ping(){}, async insert(){return 0;},
    async query(sql, params) {
      if (sql.includes('SELECT DISTINCT provider')) return {rows: [{provider: 'audius'}]};
      expect(sql).toContain('FROM app.playable_tracks');
      expect(params).toEqual([['one', 'four'], []]);
      return {rows: [approvedAudius]};
    }
  }, fetcher);
  try {
    for (const path of ['/api/tracks/search?q=test', '/api/tracks/discover']) {
      const response = await app.inject(path);
      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.json().tracks).toMatchObject([{id: 'one', title: 'Reviewed track', duration_ms: 180000, license_type: 'Documented permission', analytics_allowed: false}]);
    }
    expect((await app.inject('/api/tracks/search?q=')).statusCode).toBe(400);
  } finally { await app.close(); }
});
it('revokes curated and playback access without waiting for a client cache', async () => {
  let rows = [{...approvedAudius, analytics_allowed: true}];
  const app = createApp({
    async ping(){}, async insert(){return 0;},
    async query(sql) {
      expect(sql).toContain('FROM app.playable_tracks');
      return {rows};
    }
  });
  try {
    const trackPath = '/api/tracks/availability?provider=audius&id=one';
    expect((await app.inject('/api/tracks/curated')).json().shelves).toMatchObject([{id: 'night_session', tracks: [{id: 'one'}]}]);
    const authorized = await app.inject(trackPath);
    expect(authorized.headers['cache-control']).toBe('no-store');
    expect(authorized.json()).toMatchObject({analytics_allowed: true, track: {id: 'one', license_url: approvedAudius.license_url}});

    rows = [];
    expect((await app.inject(trackPath)).statusCode).toBe(404);
    expect((await app.inject('/api/tracks/curated')).json().shelves).toEqual([]);
    expect((await app.inject('/api/tracks/availability?provider=unknown&id=one')).statusCode).toBe(400);
  } finally { await app.close(); }
});
it('rejects unexpected stream hosts in stored approvals', async () => {
  const app = createApp({
    async ping(){}, async insert(){return 0;},
    async query() { return {rows: [{...approvedAudius, stream_url: 'https://example.test/audius.mp3'}]}; }
  });
  try {
    expect((await app.inject('/api/tracks/availability?provider=audius&id=one')).statusCode).toBe(404);
    expect((await app.inject('/api/tracks/curated')).json().shelves).toEqual([]);
  } finally { await app.close(); }
});
it('shows reviewed tracks outside the editorial shelves under their provider', async () => {
  const app = createApp({
    async ping(){}, async insert(){return 0;},
    async query(sql) {
      expect(sql).toContain('FROM app.playable_tracks');
      return {rows: [
        approvedAudius,
        {...approvedAudius, shelf_id: null, provider_track_id: 'two', stream_url: 'https://api.audius.co/v1/tracks/two/stream'},
        {...approvedAudius, shelf_id: null, provider: 'jamendo', provider_track_id: '42',
          source_page_url: 'https://www.jamendo.com/track/42', stream_url: 'https://mp3l.jamendo.com/?trackid=42',
          license_url: 'https://creativecommons.org/licenses/by/4.0/'}
      ]};
    }
  });
  try {
    const response = await app.inject('/api/tracks/curated');
    expect(response.statusCode).toBe(200);
    expect(response.json().shelves.map(({id, tracks}: {id: string; tracks: Array<{id: string}>}) => [id, tracks.map((track) => track.id)])).toEqual([
      ['night_session', ['one']], ['reviewed_audius', ['two']], ['reviewed_jamendo', ['jamendo:42']]
    ]);
  } finally { await app.close(); }
});
it('refreshes Jamendo streams and excludes results if the upstream license changes after review', async () => {
  vi.stubEnv('JAMENDO_CLIENT_ID', 'fixture');
  const license = 'https://creativecommons.org/licenses/by/4.0/';
  const changedLicense = 'https://creativecommons.org/licenses/by-nc/4.0/';
  const source = 'https://www.jamendo.com/track/42';
  const storedStream = 'https://mp3l.jamendo.com/?trackid=42';
  const liveStream = 'https://prod-1.storage.jamendo.com/?trackid=42&format=mp32';
  let currentLicense = license;
  const fetcher: typeof fetch = async (request) => new URL(String(request)).hostname === 'itunes.apple.com'
    ? Response.json({results: []})
    : Response.json({headers: {status: 'success'}, results: [
      {id: '42', name: 'Track', artist_name: 'Artist', duration: 180, audio: liveStream, shareurl: source, license_ccurl: currentLicense}
    ]});
  const app = createApp({
    async ping(){}, async insert(){return 0;},
    async query(sql) {
      if (sql.includes('SELECT DISTINCT provider')) return {rows: [{provider: 'jamendo'}]};
      return {rows: [{...approvedAudius, provider: 'jamendo', provider_track_id: '42', source_page_url: source, stream_url: storedStream, license_url: license}]};
    }
  }, fetcher);
  try {
    expect((await app.inject('/api/tracks/search?q=jam')).json().tracks).toMatchObject([{id: 'jamendo:42', license_url: license}]);
    const playbackPath = '/api/tracks/availability?provider=jamendo&id=jamendo%3A42';
    expect((await app.inject(playbackPath)).json()).toMatchObject({stream_url: liveStream, track: {stream_url: liveStream}});
    currentLicense = changedLicense;
    expect((await app.inject('/api/tracks/search?q=jam')).json().tracks).toEqual([]);
    expect((await app.inject(playbackPath)).statusCode).toBe(404);
  } finally { await app.close(); vi.unstubAllEnvs(); }
});
it('limits default development CORS to known local development origins',async()=>{
  const app=createApp({async ping(){},async insert(){return 0;}});
  try{
    const checkOrigin = (origin: string) => app.inject({method:'GET',url:'/api/health',headers:{origin}});
    const local = await checkOrigin('http://127.0.0.1:5173');
    expect(local.statusCode).toBe(200);
    expect(local.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5173');
    const lan = await checkOrigin('http://192.168.1.15:5173');
    expect(lan.statusCode).toBe(200);
    expect(lan.headers['access-control-allow-origin']).toBe('http://192.168.1.15:5173');
    expect((await checkOrigin('http://192.168.1.15:5180')).headers['access-control-allow-origin']).toBeUndefined();
    expect((await checkOrigin('https://evil.example.test')).headers['access-control-allow-origin']).toBeUndefined();
  }finally{await app.close();}
});
it('keeps Apple catalog links when Audius fails and drops Apple preview and artwork fields', async () => {
  const fetcher: typeof fetch = async (request) => {
    const url = new URL(String(request));
    if (url.hostname !== 'itunes.apple.com') return new Response(null, {status: 503});
    expect(url.searchParams.get('country')).toBe('VN');
    return Response.json({results: [{
      trackId: 1, trackName: 'Một bài hát', artistName: 'Nghệ sĩ', collectionName: 'Album',
      trackViewUrl: 'https://music.apple.com/vn/album/example/1', previewUrl: 'https://example.com/preview', artworkUrl100: 'https://example.com/image'
    }]});
  };
  const app = createApp({async ping(){}, async insert(){return 0;}, async query(){return {rows: [{provider: 'audius'}]};}}, fetcher);
  try {
    const response = await app.inject('/api/tracks/search?q=pop');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({tracks: [], unavailable: ['Audius'], catalog: [
      {id: '1', title: 'Một bài hát', artist: 'Nghệ sĩ', album: 'Album', url: 'https://music.apple.com/vn/album/example/1'}
    ]});
  } finally {await app.close();}
});
it('selects one playback origin at a time, including the legacy dogfood selector',async()=>{
  const mockSummary = { total_observed_plays: 29, completion_rate_pct: 53.85 };
  const mockByContext = [{ provider: 'audius', context_type: 'home_shelf', total_observed_plays: 18 }];
  const mockDq = { raw_play_count: 29, fact_play_count: 29, reconciliation_gap: 0 };
  const origins: string[] = [];

  const app = createApp({
    async ping(){},
    async insert(){ return 0; },
    async query(sql: string, params?: any[]){
      if (params?.[0]) origins.push(params[0]);
      if (sql.includes('GROUP BY provider, context_type')) return { rows: mockByContext };
      if (sql.includes('WITH raw_stats AS')) return { rows: [mockDq] };
      return { rows: [mockSummary] };
    }
  });

  try {
    const res = await app.inject({ method: 'GET', url: '/api/analytics/playback-kpi?include_dogfood=true' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.include_dogfood).toBe(true);
    expect(body.data_origin).toBe('internal_dogfood');
    expect(body.summary.total_observed_plays).toBe(29);
    expect(body.by_context[0].context_type).toBe('home_shelf');
    expect(body.data_quality.reconciliation_gap).toBe(0);
    expect(origins).toEqual(Array(3).fill('internal_dogfood'));
    origins.length = 0;
    const selected = await app.inject('/api/analytics/playback-kpi?include_dogfood=true&data_origin=synthetic_fixture');
    expect(selected.json()).toMatchObject({include_dogfood: false, data_origin: 'synthetic_fixture'});
    expect(origins).toEqual(Array(3).fill('synthetic_fixture'));
    expect((await app.inject('/api/analytics/playback-kpi?data_origin=all')).statusCode).toBe(400);
  } finally {
    await app.close();
  }
});

it('serves ListenBrainz cohort retention and behavioral segmentation data', async () => {
  const mockManifest = {
    dataset_id: 'lb_oct_2026_subset',
    dump_source_name: 'listenbrainz_sample.listens',
    observation_start_at: '2026-10-01T08:00:00Z',
    observation_end_at: '2026-10-28T12:00:00Z',
    total_raw_lines: 314,
    valid_listens_count: 314,
    duplicate_lines_count: 0,
    rejected_lines_count: 0,
    recording_mbid_coverage_pct: 68.15,
    artist_mbid_coverage_pct: 74.2
  };
  const mockCohorts = [
    {
      cohort_week: '2026-09-28',
      total_cohort_users: 16,
      n_eligible_14d_users: 16,
      n_right_censored_excluded: 0,
      n_returned_w1_users: 11,
      w1_return_rate_pct: 68.75
    },
    {
      cohort_week: '2026-10-19',
      total_cohort_users: 8,
      n_eligible_14d_users: 0,
      n_right_censored_excluded: 8,
      n_returned_w1_users: 0,
      w1_return_rate_pct: null
    }
  ];
  const mockSegments = [
    {
      behavioral_segment: 'Diverse Explorer (High Freq & Broad Taste)',
      user_count: 5,
      avg_listens: 20.0,
      avg_recency_days: 3.0,
      avg_artist_diversity_pct: 60.0,
      avg_repeat_ratio_pct: 40.0,
      avg_mbid_coverage_pct: 90.0
    }
  ];

  const app = createApp({
    async ping() {},
    async insert() { return 0; },
    async query(sql: string) {
      if (sql.includes('dw.v_lb_w1_cohort_retention')) return { rows: mockCohorts };
      if (sql.includes('dw.v_lb_user_behavioral_segments')) return { rows: mockSegments };
      if (sql.includes('FROM dw.lb_dataset_manifests')) return { rows: [mockManifest] };
      return { rows: [] };
    }
  });

  try {
    const res = await app.inject({ method: 'GET', url: '/api/analytics/cohort-segments' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.manifest.dataset_id).toBe('lb_oct_2026_subset');
    expect(body.manifest.recording_mbid_coverage_pct).toBe(68.15);
    expect(body.cohorts.length).toBe(2);
    expect(body.cohorts[0].w1_return_rate_pct).toBe(68.75);
    expect(body.cohorts[1].n_right_censored_excluded).toBe(8);
    expect(body.segments[0].behavioral_segment).toContain('Diverse Explorer');

    const syntheticRes = await app.inject({ method: 'GET', url: '/api/analytics/cohort-segments?data_origin=synthetic' });
    expect(syntheticRes.statusCode).toBe(200);
    expect(syntheticRes.json().data_origin).toBe('synthetic');
  } finally {
    await app.close();
  }
});

it('serves offline recommender evaluation benchmark metrics', async () => {
  const mockRunInfo = {
    run_id: 'c19f7559-77b2-4171-a817-cf56f790e2b7',
    dataset_id: 'lb_oct_2026_subset',
    split_timestamp: '2026-10-11T08:10:00.000Z',
    train_listens_count: 212,
    test_listens_count: 102,
    eval_users_count: 17,
    catalog_tracks_count: 18,
    half_life_days: 14.0,
    daily_cap: 5.0,
    created_at: '2026-11-12T00:00:00Z'
  };

  const mockMetrics = [
    {
      model_name: 'Personalized Taste-Profile Recommender (Time-Decay H=14d, C=5)',
      is_baseline: false,
      ndcg_at_10: 0.6471,
      catalog_coverage_pct: 100.0,
      precision_at_10: 0.153,
      recall_at_10: 0.647,
      notes: 'Cá nhân hóa theo vector sở thích decayed.'
    },
    {
      model_name: 'Popularity Baseline (Top-10 Global)',
      is_baseline: true,
      ndcg_at_10: 0.3529,
      catalog_coverage_pct: 55.56,
      precision_at_10: 0.035,
      recall_at_10: 0.353,
      notes: 'Chỉ gợi ý các bài hát phổ biến nhất.'
    }
  ];

  const app = createApp({
    async ping() {},
    async insert() { return 0; },
    async query(sql: string) {
      if (sql.includes('dw.recommender_eval_metrics')) return { rows: mockMetrics };
      if (sql.includes('dw.recommender_eval_runs')) return { rows: [mockRunInfo] };
      return { rows: [] };
    }
  });

  try {
    const res = await app.inject({ method: 'GET', url: '/api/analytics/recommender-benchmark' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.run_info.run_id).toBe('c19f7559-77b2-4171-a817-cf56f790e2b7');
    expect(body.run_info.eval_users_count).toBe(17);
    expect(body.metrics.length).toBe(2);
    expect(body.metrics[0].ndcg_at_10).toBe(0.6471);
    expect(body.metrics[0].catalog_coverage_pct).toBe(100.0);
    expect(body.metrics[1].is_baseline).toBe(true);
  } finally {
    await app.close();
  }
});

it('serves albums list and album details with hit concentration ratio', async () => {
  const mockAlbum = {
    release_id: 'e8b5a001-7b02-4c22-b06f-123456789001',
    release_title: 'Night Owl Sessions',
    artist_name: 'Luna Horizon',
    release_type: 'album',
    release_date: '2024-05-15',
    cover_url: 'https://example.com/cover.jpg',
    dominant_color_hex: '#7E57C2',
    total_tracks: 2,
    total_duration_ms: 358000,
    total_album_plays: 760,
    max_track_plays: 520,
    top_track_title: 'Stale Cookies Still Taste Pretty Good',
    hit_concentration_ratio_pct: 68.42,
    concentration_tier: 'Hit-Driven Album (Phụ thuộc bài Hit)'
  };

  const mockTracks = [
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
      stream_url: 'https://audius.co/stream/rbJ25aY'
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
    }
  ];

  const app = createApp({
    async ping() {},
    async insert() { return 0; },
    async query(sql: string, params?: any[]) {
      if (sql.includes('SELECT * FROM dw.v_album_analytics ORDER BY release_date DESC')) {
        return { rows: [mockAlbum] };
      }
      if (sql.includes('WHERE release_id = $1 LIMIT 1')) {
        if (params?.[0] === 'e8b5a001-7b02-4c22-b06f-123456789001') return { rows: [mockAlbum] };
        return { rows: [] };
      }
      if (sql.includes('FROM app.release_tracks rt')) {
        return { rows: mockTracks };
      }
      return { rows: [] };
    }
  });

  try {
    // 1. List albums
    const listRes = await app.inject({ method: 'GET', url: '/api/albums' });
    expect(listRes.statusCode).toBe(200);
    const listBody = listRes.json();
    expect(listBody.data_origin).toBe('synthetic_fixture');
    expect(listBody.albums.length).toBe(1);
    expect(listBody.albums[0].release_title).toBe('Night Owl Sessions');
    expect(listBody.albums[0].hit_concentration_ratio_pct).toBe(68.42);

    // 2. Album detail
    const detailRes = await app.inject({
      method: 'GET',
      url: '/api/albums/e8b5a001-7b02-4c22-b06f-123456789001'
    });
    expect(detailRes.statusCode).toBe(200);
    const detailBody = detailRes.json();
    expect(detailBody.data_origin).toBe('synthetic_fixture');
    expect(detailBody.album.data_origin).toBe('synthetic_fixture');
    expect(detailBody.album.release_title).toBe('Night Owl Sessions');
    expect(detailBody.album.tracks.length).toBe(2);
    expect(detailBody.album.tracks[0].track_number).toBe(1);
    expect(detailBody.album.tracks[1].track_number).toBe(2);
    expect(detailBody.album.tracks[0].title).toBe('Stale Cookies Still Taste Pretty Good');
    expect(detailBody.album.tracks.every((track: {provider: unknown; stream_url: unknown}) => track.provider === null && track.stream_url === null)).toBe(true);

    // 3. 404 for unknown album
    const notFoundRes = await app.inject({ method: 'GET', url: '/api/albums/unknown-id' });
    expect(notFoundRes.statusCode).toBe(404);
  } finally {
    await app.close();
  }
});

it('serves active license policies via /api/licenses/policy', async () => {
  const app = createApp({
    async ping() {},
    async insert() { return 0; },
    async query(sql) {
      if (sql.includes('FROM app.license_policy')) {
        return {
          rows: [
            {
              provider: 'jamendo',
              license_pattern: '%creativecommons.org%',
              allow_playback: true,
              allow_logging: true,
              note: 'Jamendo CC license',
              reviewed_at: '2026-11-16T12:00:00Z'
            }
          ]
        };
      }
      return { rows: [] };
    }
  });

  try {
    const res = await app.inject({ method: 'GET', url: '/api/licenses/policy' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-ratelimit-limit']).toBe('60');
    const body = res.json();
    expect(body.policies.length).toBe(1);
    expect(body.policies[0].provider).toBe('jamendo');
    expect(body.policies[0].allow_logging).toBe(true);
  } finally {
    await app.close();
  }
});

it('attaches @fastify/rate-limit headers to /api/ready, /api/licenses/policy (with 60s RAM cache), and /api/analytics/playback-kpi', async () => {
  let licenseQueryCount = 0;
  const app = createApp({
    async ping() {},
    async insert() { return 0; },
    async query(sql: string) {
      if (sql.includes('FROM app.license_policy')) {
        licenseQueryCount += 1;
        return {
          rows: [
            {
              provider: 'audius',
              license_pattern: '%audius.co%',
              allow_playback: true,
              allow_logging: false,
              note: 'Audius policy',
              reviewed_at: '2026-11-16T12:00:00Z',
            },
          ],
        };
      }
      return { rows: [] };
    },
  });

  try {
    const readyRes = await app.inject({ method: 'GET', url: '/api/ready' });
    expect(readyRes.statusCode).toBe(200);
    expect(readyRes.headers['x-ratelimit-limit']).toBe('60');

    const policyRes1 = await app.inject({ method: 'GET', url: '/api/licenses/policy' });
    const policyRes2 = await app.inject({ method: 'GET', url: '/api/licenses/policy' });
    expect(policyRes1.statusCode).toBe(200);
    expect(policyRes2.statusCode).toBe(200);
    expect(policyRes1.headers['x-ratelimit-limit']).toBe('60');
    expect(licenseQueryCount).toBe(1);

    const kpiRes = await app.inject({
      method: 'GET',
      url: '/api/analytics/playback-kpi',
      remoteAddress: '127.0.0.1',
    });
    expect(kpiRes.statusCode).toBe(200);
    expect(kpiRes.headers['x-ratelimit-limit']).toBe('30');

    const playlistsGetRes = await app.inject({ method: 'GET', url: '/api/account/playlists' });
    expect(playlistsGetRes.statusCode).toBe(401);
    expect(playlistsGetRes.headers['x-ratelimit-limit']).toBe('60');

    const playlistsPostRes = await app.inject({
      method: 'POST',
      url: '/api/account/playlists',
      headers: { origin: 'http://localhost:5173', 'content-type': 'application/json' },
      payload: '{malformed_json_rejected_before_body_parse',
    });
    expect(playlistsPostRes.statusCode).toBe(401);
    expect(playlistsPostRes.headers['x-ratelimit-limit']).toBe('60');

    const favoritesGetRes = await app.inject({ method: 'GET', url: '/api/auth/favorites' });
    expect(favoritesGetRes.statusCode).toBe(401);
    expect(favoritesGetRes.headers['x-ratelimit-limit']).toBe('60');
  } finally {
    await app.close();
  }
});

it('serves audited report JSONs via /api/analytics/catalog-funnel, gracefully handles missing reports, and enforces requireAnalyticsAccess', async () => {
  const app = createApp({
    async ping() {},
    async insert() { return 0; },
  });

  const missingReportsApp = createApp(
    {
      async ping() {},
      async insert() { return 0; },
    },
    fetch,
    { reportsDir: 'reports/__non_existent_test_dir__' },
  );

  try {
    const res = await app.inject({
      method: 'GET',
      url: '/api/analytics/catalog-funnel',
      remoteAddress: '127.0.0.1',
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['x-ratelimit-limit']).toBe('30');
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.json();
    expect(body.funnel).not.toBeNull();
    expect(body.funnel.total_test_cases).toBeGreaterThan(0);
    expect(typeof body.funnel.optimized.true_recording_accuracy_pct).toBe('number');
    expect(body.catalog_health).not.toBeNull();
    expect(body.catalog_health.unique_tracks).toBeGreaterThan(0);

    // Missing report files return 200 { funnel: null, catalog_health: null } instead of 500
    const emptyRes = await missingReportsApp.inject({
      method: 'GET',
      url: '/api/analytics/catalog-funnel',
      remoteAddress: '127.0.0.1',
    });
    expect(emptyRes.statusCode).toBe(200);
    expect(emptyRes.json()).toEqual({ funnel: null, catalog_health: null });

    // Unauthorized access in production returns 403
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('WEB_ORIGIN', 'https://music.example.test');
    const prodApp = createApp({
      async ping() {},
      async insert() { return 0; },
    });
    try {
      const forbidden = await prodApp.inject({
        method: 'GET',
        url: '/api/analytics/catalog-funnel',
        remoteAddress: '203.0.113.10',
      });
      expect(forbidden.statusCode).toBe(403);
    } finally {
      await prodApp.close();
      vi.unstubAllEnvs();
    }
  } finally {
    await app.close();
    await missingReportsApp.close();
  }
});

it('gates YouTube, Artist Radar, and Live Jam behind REQUIRE_AUTH_FOR_MEDIA=true while keeping /api/artwork-proxy open for Guests', async () => {
  const {createHash} = await import('node:crypto');
  const validToken = 'M'.repeat(43);
  const validTokenHash = createHash('sha256').update(validToken).digest('hex');
  const sampleJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);

  const fetcher: typeof fetch = async (input) => {
    const target = String(input);
    if (target.includes('i.ytimg.com')) {
      return new Response(sampleJpeg, {status: 200, headers: {'content-type': 'image/jpeg'}});
    }
    if (target.includes('youtube.com/oembed')) {
      return Response.json({title: 'Từng Quen', author_name: 'Wren Evans'});
    }
    if (target.includes('sponsor.ajay.app')) {
      return new Response(null, {status: 404});
    }
    return new Response('<html></html>', {status: 200, headers: {'content-type': 'text/html'}});
  };

  vi.stubEnv('REQUIRE_AUTH_FOR_MEDIA', 'true');
  const app = createApp(
    {
      async ping() {},
      async insert() { return 0; },
      async query(_sql, params = []) {
        if (params[0] === validTokenHash) {
          return {rows: [{id: '11111111-1111-4111-8111-111111111111', email: 'member@example.test', displayName: 'Member'}]};
        }
        return {rows: []};
      },
    },
    fetcher,
  );

  try {
    const gatedGets = [
      '/api/youtube/search?q=Wren+Evans',
      '/api/youtube/resolve?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DzepHPnUDROE',
      '/api/youtube/skip-segments?videoId=zepHPnUDROE',
      '/api/recommendations/artist-radar?artists=Wren+Evans',
      '/api/jam/network-info',
      '/api/jam/482-916',
      '/api/jam/482-916/events?participantId=p1&token=t1',
    ];

    // 1. Unauthenticated Guest receives 401 authentication_required on all media & Jam routes
    for (const url of gatedGets) {
      const res = await app.inject({method: 'GET', url});
      expect(res.statusCode, url).toBe(401);
      expect(res.json()).toEqual({error: 'authentication_required'});
    }

    for (const postUrl of ['/api/jam', '/api/jam/482-916/join']) {
      const res = await app.inject({
        method: 'POST',
        url: postUrl,
        headers: {origin: 'http://localhost:5173'},
        payload: {displayName: 'Guest'},
      });
      expect(res.statusCode, postUrl).toBe(401);
      expect(res.json()).toEqual({error: 'authentication_required'});
    }

    // 2. CRITICAL: /api/artwork-proxy MUST remain open (200) for Guests even when REQUIRE_AUTH_FOR_MEDIA=true
    const artworkRes = await app.inject(
      `/api/artwork-proxy?url=${encodeURIComponent('https://i.ytimg.com/vi/zepHPnUDROE/hqdefault.jpg')}`,
    );
    expect(artworkRes.statusCode).toBe(200);
    expect(artworkRes.headers['content-type']).toBe('image/jpeg');

    // 3. Authenticated user accesses media & Jam routes normally
    const authHeaders = {cookie: `swmusic_session=${validToken}`, origin: 'http://localhost:5173'};
    expect((await app.inject({method: 'GET', url: '/api/youtube/search?q=Wren+Evans', headers: authHeaders})).statusCode).toBe(200);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/youtube/resolve?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DzepHPnUDROE',
          headers: authHeaders,
        })
      ).statusCode,
    ).toBe(200);
    expect((await app.inject({method: 'GET', url: '/api/youtube/skip-segments?videoId=zepHPnUDROE', headers: authHeaders})).statusCode).toBe(200);
    expect((await app.inject({method: 'GET', url: '/api/recommendations/artist-radar?artists=Wren+Evans', headers: authHeaders})).statusCode).toBe(200);

    const jamCreate = await app.inject({
      method: 'POST',
      url: '/api/jam',
      headers: authHeaders,
      payload: {displayName: 'Member Host'},
    });
    expect(jamCreate.statusCode).toBe(200);
  } finally {
    await app.close();
    vi.unstubAllEnvs();
  }
});
