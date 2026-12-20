import {describe, it, expect} from 'vitest';
import {createApp} from '../apps/api/src/app';
import {sanitizeTrack, selectQueue, appendQueue, type PlaybackQueue} from '../apps/web/src/player/playbackQueue';
import {extractYouTubeId, parseYouTubeSelection} from '../apps/web/src/player/trackSources';
import {maxYouTubeInputLength, type Track} from '@swmusic/contracts';

describe('External YouTube metadata API', () => {
  const dummyStore = {
    ping: async () => {},
    insert: async () => 0
  };

  it('resolves valid YouTube link via oEmbed mock', async () => {
    const mockFetcher = async (url: string | URL | Request) => {
      const urlStr = url.toString();
      if (urlStr.includes('youtube.com/oembed')) {
        return {
          ok: true,
          json: async () => ({
            title: 'Sơn Tùng M-TP - Chúng Ta Của Tương Lai (Official Music Video)',
            author_name: 'Sơn Tùng M-TP Official',
            thumbnail_url: 'https://i.ytimg.com/vi/zoEtcR5EW08/hqdefault.jpg'
          })
        } as unknown as Response;
      }
      return {ok: false} as unknown as Response;
    };

    const app = createApp({ ping: async () => {}, insert: async () => 0 }, mockFetcher as typeof fetch);

    // Standard watch URL
    const res1 = await app.inject({
      method: 'GET',
      url: '/api/youtube/resolve?url=https://www.youtube.com/watch?v=zoEtcR5EW08'
    });
    expect(res1.statusCode).toBe(200);
    const body1 = res1.json();
    expect(body1.ok).toBe(true);
    expect(body1.track.youtube_id).toBe('zoEtcR5EW08');
    expect(body1.track.title).toBe('Chúng Ta Của Tương Lai');
    expect(body1.track.artist).toBe('Sơn Tùng M-TP');
    expect(body1.track.provider).toBe('youtube');
    expect(body1.track.source_url).toBe('https://www.youtube.com/watch?v=zoEtcR5EW08');
    expect(body1.track.streamable).toBe(false);
    expect(body1.track.analytics_allowed).toBe(false);
    expect(body1.track).not.toHaveProperty('stream_url');
    expect(body1.track.duration_ms).toBe(0);

    // Discord bot !play prefix
    const res2 = await app.inject({
      method: 'GET',
      url: '/api/youtube/resolve?q=!play https://youtu.be/zoEtcR5EW08'
    });
    expect(res2.statusCode).toBe(200);
    const body2 = res2.json();
    expect(body2.ok).toBe(true);
    expect(body2.track.youtube_id).toBe('zoEtcR5EW08');

    // YouTube Shorts link
    const res3 = await app.inject({
      method: 'GET',
      url: '/api/youtube/resolve?url=https://www.youtube.com/shorts/zoEtcR5EW08'
    });
    expect(res3.statusCode).toBe(200);
    expect(res3.json().ok).toBe(true);
  });

  it('preserves a title suffix when the text before the separator is not the channel name', async () => {
    const app = createApp(dummyStore, async () => Response.json({
      title: 'ĐÔI MƯƠI | EP YÊN - 2/3', author_name: 'Hoàng Dũng'
    }));
    try {
      const response = await app.inject('/api/youtube/resolve?q=WgYQhO5D9uk');
      expect(response.json().track).toMatchObject({title: 'ĐÔI MƯƠI | EP YÊN - 2/3', artist: 'Hoàng Dũng'});
    } finally {await app.close();}
  });

  it('handles invalid or non-existent YouTube URLs gracefully', async () => {
    const mockFetcher = async () => ({ok: false} as unknown as Response);
    const app = createApp({ ping: async () => {}, insert: async () => 0 }, mockFetcher as typeof fetch);

    // Missing param
    const resEmpty = await app.inject({
      method: 'GET',
      url: '/api/youtube/resolve'
    });
    expect(resEmpty.statusCode).toBe(400);

    // Invalid format
    const resInvalid = await app.inject({
      method: 'GET',
      url: '/api/youtube/resolve?url=https://google.com/search'
    });
    expect(resInvalid.statusCode).toBe(400);

    // Video 404
    const res404 = await app.inject({
      method: 'GET',
      url: '/api/youtube/resolve?url=https://youtu.be/invalid_id9'
    });
    expect(res404.statusCode).toBe(404);
  });

  it('does not expose a YouTube audio stream route', async () => {
    const app = createApp(dummyStore);
    try {
      const response = await app.inject({method: 'GET', url: '/api/youtube/stream'});
      expect(response.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('searches YouTube Music API with graceful degradation when API key is missing', async () => {
    const app = createApp(dummyStore);
    try {
      // Missing query param
      const emptyRes = await app.inject({ method: 'GET', url: '/api/youtube/search' });
      expect(emptyRes.statusCode).toBe(400);

      // Search without API key configured returns empty with missing_config
      const noKeyRes = await app.inject({ method: 'GET', url: '/api/youtube/search?q=Sơn%20Tùng' });
      expect(noKeyRes.statusCode).toBe(200);
      const body = noKeyRes.json();
      expect(body.ok).toBe(true);
      expect(body.providerStatus).toBe('missing_config');
      expect(body.items).toEqual([]);
    } finally {
      await app.close();
    }
  });

  it('searches YouTube Music API with mock results and cleans titles', async () => {
    const originalKey = process.env.YOUTUBE_DATA_API_KEY;
    process.env.YOUTUBE_DATA_API_KEY = 'mock-api-key';

    const mockFetcher = async (url: string | URL | Request) => {
      const urlStr = url.toString();
      if (urlStr.includes('googleapis.com/youtube/v3/search')) {
        return {
          ok: true,
          json: async () => ({
            items: [
              {
                id: { videoId: 'zoEtcR5EW08' },
                snippet: {
                  title: 'Sơn Tùng M-TP - Chúng Ta Của Tương Lai (Official Music Video)',
                  channelTitle: 'Sơn Tùng M-TP Official',
                  thumbnails: { high: { url: 'https://i.ytimg.com/vi/zoEtcR5EW08/hqdefault.jpg' } }
                }
              }
            ]
          })
        } as unknown as Response;
      }
      return { ok: false } as unknown as Response;
    };

    const app = createApp({ ping: async () => {}, insert: async () => 0 }, mockFetcher as typeof fetch);
    try {
      const res = await app.inject({ method: 'GET', url: '/api/youtube/search?q=Sơn%20Tùng' });
      expect(res.statusCode).toBe(200);
      const data = res.json();
      expect(data.ok).toBe(true);
      expect(data.providerStatus).toBe('ready');
      expect(data.items.length).toBe(1);
      expect(data.items[0].youtube_id).toBe('zoEtcR5EW08');
      expect(data.items[0].title).toBe('Sơn Tùng M-TP - Chúng Ta Của Tương Lai');
      expect(data.items[0].artist).toBe('Sơn Tùng M-TP');
      expect(data.items[0].artwork_url).toBe('https://i.ytimg.com/vi/zoEtcR5EW08/hqdefault.jpg');
    } finally {
      if (originalKey !== undefined) process.env.YOUTUBE_DATA_API_KEY = originalKey;
      else delete process.env.YOUTUBE_DATA_API_KEY;
      await app.close();
    }
  });

  it('filters out audiobooks, stories, news, and oversized videos via YouTube Data API v3 (single type=video call, zero scraping)', async () => {
    const originalKey = process.env.YOUTUBE_DATA_API_KEY;
    process.env.YOUTUBE_DATA_API_KEY = 'mock-yt-v3-filter-key';
    const requestedUrls: string[] = [];

    const mockApiPayload = {
      items: [
        {
          id: { videoId: 'gZ3oDcF9njE' },
          snippet: {
            title: 'PHÙNG KHÁNH LINH – CỜ NGƯỜI (LYRIC VIDEO)',
            channelTitle: 'Phùng Khánh Linh',
          },
        },
        {
          id: { videoId: 'BhbETPFyuaY' },
          snippet: {
            title: 'VŨ CÁT TƯỜNG - CÓ NGƯỜI | OFFICIAL',
            channelTitle: 'Vu Cat Tuong',
          },
        },
        {
          id: { videoId: 'fakeAudioBk1' },
          snippet: {
            title: '[Truyện Audio] AI LÀ CON CỜ, AI NGƯỜI CHƠI',
            channelTitle: 'Thiên Tỏa',
          },
        },
        {
          id: { videoId: 'fakeAudioBk2' },
          snippet: {
            title: 'Full | Có Người Thương Mình | Ngân Audio',
            channelTitle: 'Ngân Audio',
          },
        },
        {
          id: { videoId: 'fakeStoryVd3' },
          snippet: {
            title: 'có tưởng anh sẽ nhẫn nhịn cả đời I audio số 6',
            channelTitle: 'kèn audio',
          },
        },
        {
          id: { videoId: 'fakeAlbumHour' },
          snippet: {
            title: 'Giữa Một Vạn Người (Full Album)',
            channelTitle: 'Phùng Khánh Linh',
          },
        },
      ],
    };

    const mockFetcher = async (url: string | URL | Request) => {
      requestedUrls.push(String(url));
      return {
        ok: true,
        status: 200,
        json: async () => mockApiPayload,
      } as unknown as Response;
    };

    const app = createApp({ ping: async () => {}, insert: async () => 0 }, mockFetcher as typeof fetch);
    try {
      const res = await app.inject({ method: 'GET', url: '/api/youtube/search?q=c%E1%BB%9D%20ng%C6%B0%E1%BB%9Di&fallback=true' });
      expect(res.statusCode).toBe(200);
      expect(requestedUrls).toHaveLength(1);
      expect(requestedUrls[0]).toContain('googleapis.com/youtube/v3/search');
      expect(requestedUrls[0]).toContain('type=video');
      expect(requestedUrls[0]).not.toContain('type=playlist');
      expect(requestedUrls[0]).not.toContain('youtube.com/results');

      const data = res.json();
      expect(data.ok).toBe(true);
      expect(data.providerStatus).toBe('ready');

      // Must only contain genuine songs, NOT audiobooks or full-album compilations!
      expect(data.items.length).toBe(2);
      expect(data.items[0].youtube_id).toBe('gZ3oDcF9njE');
      expect(data.items[0].title).toBe('PHÙNG KHÁNH LINH – CỜ NGƯỜI');
      expect(data.items[0].streamable).toBe(false);
      expect(data.items[0].analytics_allowed).toBe(false);

      expect(data.items[1].youtube_id).toBe('BhbETPFyuaY');
      expect(data.items[1].title).toBe('VŨ CÁT TƯỜNG - CÓ NGƯỜI');
      expect(data.items[1].streamable).toBe(false);
      expect(data.items[1].analytics_allowed).toBe(false);
    } finally {
      if (originalKey !== undefined) process.env.YOUTUBE_DATA_API_KEY = originalKey;
      else delete process.env.YOUTUBE_DATA_API_KEY;
      await app.close();
    }
  });

  it('validates complete URL and video identifiers before requesting metadata', async () => {
    const metadataUrls: URL[] = [];
    const app = createApp(dummyStore, async (input, init) => {
      metadataUrls.push(new URL(String(input)));
      expect(init?.redirect).toBe('error');
      return Response.json({title: 'Bài thử', author_name: 'Kênh thử'});
    });
    const rejected = [
      'https://youtube.com.example.invalid/watch?v=zoEtcR5EW08',
      'https://example.invalid/youtube.com/watch?v=zoEtcR5EW08',
      'https://user@youtube.com/watch?v=zoEtcR5EW08',
      'https://youtube.com:8443/watch?v=zoEtcR5EW08',
      'ftp://youtube.com/watch?v=zoEtcR5EW08',
      'https://youtu.be/zoEtcR5EW08extra',
      'https://youtube.com/shorts/zoEtcR5EW08extra',
      'https://youtube.com/watch?v=zoEtcR5EW08&v=WgYQhO5D9uk',
      `https://youtu.be/zoEtcR5EW08?si=${'x'.repeat(maxYouTubeInputLength)}`
    ];
    const accepted = [
      'https://music.youtube.com/watch?v=zoEtcR5EW08',
      'https://m.youtube.com/live/zoEtcR5EW08',
      'https://www.youtube.com/embed/zoEtcR5EW08',
      'https://youtu.be/zoEtcR5EW08?si=ref',
    ];
    try {
      for (const value of rejected) {
        expect(extractYouTubeId(value)).toBeNull();
        expect(parseYouTubeSelection(value)).toBeNull();
        expect((await app.inject(`/api/youtube/resolve?q=${encodeURIComponent(value)}`)).statusCode).toBe(400);
      }
      expect(metadataUrls).toEqual([]);
      for (const value of accepted) {
        expect(extractYouTubeId(value)).toBe('zoEtcR5EW08');
        expect(parseYouTubeSelection(value)?.id).toBe('zoEtcR5EW08');
        expect((await app.inject(`/api/youtube/resolve?q=${encodeURIComponent(value)}`)).statusCode).toBe(200);
      }
      expect((await app.inject('/api/youtube/resolve?q=zoEtcR5EW08')).statusCode).toBe(200);
      expect(metadataUrls).toHaveLength(accepted.length + 1);
      for (const url of metadataUrls) {
        expect(url.origin + url.pathname).toBe('https://www.youtube.com/oembed');
        expect(url.searchParams.get('url')).toBe('https://www.youtube.com/watch?v=zoEtcR5EW08');
      }
    } finally { await app.close(); }
  });

  it('bounds requests to the metadata resolver per minute', async () => {
    let calls = 0;
    const app = createApp(dummyStore, async () => {
      calls++;
      return Response.json({title: 'Bài thử', author_name: 'Kênh thử'});
    });
    try {
      for (let attempt = 0; attempt < 30; attempt++) {
        expect((await app.inject('/api/youtube/resolve?q=zoEtcR5EW08')).statusCode).toBe(200);
      }
      expect((await app.inject('/api/youtube/resolve?q=zoEtcR5EW08')).statusCode).toBe(429);
      expect(calls).toBe(30);
    } finally { await app.close(); }
  });
});

describe('External YouTube tracks', () => {
  it('upgrades legacy invalid YouTube IDs to tested working IDs', () => {
    const legacyTrack: Track = {
      id: 'pkl_co_gai_nhan_ai',
      provider: 'youtube',
      youtube_id: 'HVxVVfPRlf0', // old 404 ID
      title: 'cô gái nhân ái',
      artist: 'Phùng Khánh Linh',
      duration_ms: 212000,
      source_url: 'https://www.youtube.com/watch?v=HVxVVfPRlf0',
      artwork_url: 'https://i.ytimg.com/vi/HVxVVfPRlf0/hqdefault.jpg',
      streamable: true,
      analytics_allowed: false
    };

    const clean = sanitizeTrack(legacyTrack);
    expect(clean.youtube_id).toBe('3Vf-0XCGJdo');
    expect(clean.source_url).toBe('https://www.youtube.com/watch?v=3Vf-0XCGJdo');
    expect(clean.artwork_url).toBe('https://i.ytimg.com/vi/3Vf-0XCGJdo/hqdefault.jpg');
    expect(clean.streamable).toBe(false);

    // Replaces accidental non-music MrBeast video with official lyric video
    const mrBeastTrack: Track = {
      id: 'dance_something_just_like_this',
      provider: 'youtube',
      youtube_id: 'FM7Z-Xq8Drc',
      title: 'Something Just Like This',
      artist: 'The Chainsmokers & Coldplay',
      duration_ms: 247000,
      source_url: 'https://www.youtube.com/watch?v=FM7Z-Xq8Drc',
      artwork_url: 'https://i.ytimg.com/vi/FM7Z-Xq8Drc/hqdefault.jpg',
      streamable: false,
      analytics_allowed: false
    };
    const cleanMusic = sanitizeTrack(mrBeastTrack);
    expect(cleanMusic.youtube_id).toBe('FM7MFYoylVs');
    expect(cleanMusic.source_url).toBe('https://www.youtube.com/watch?v=FM7MFYoylVs');
    expect(cleanMusic.artwork_url).toBe('https://i.ytimg.com/vi/FM7MFYoylVs/hqdefault.jpg');
  });

  it('keeps legacy YouTube entries out of the native audio player selection', () => {
    const validTrack: Track = {
      id: 'vpop_nguoi_binh_thuong',
      provider: 'youtube',
      youtube_id: 'Vqj3uN9rEUs',
      title: 'Người Bình Thường',
      artist: 'Vũ Cát Tường',
      duration_ms: 218000,
      source_url: 'https://www.youtube.com/watch?v=Vqj3uN9rEUs',
      artwork_url: 'https://i.ytimg.com/vi/Vqj3uN9rEUs/hqdefault.jpg',
      streamable: true,
      analytics_allowed: false
    };

    const initialQueue: PlaybackQueue = {entries: []};
    const context = {context_type: 'queue'} as const;
    expect(selectQueue(initialQueue, validTrack, context, [validTrack])).toBe(initialQueue);
    // Unified upcoming queue accepts queued tracks
    const queued = appendQueue(initialQueue, validTrack, context);
    expect(queued.entries).toHaveLength(1);
    expect(queued.entries[0].track.id).toBe(validTrack.id);
  });

  it('makes zero outbound scraping calls when YOUTUBE_DATA_API_KEY is missing on default stub, delegates to optionalSearchAdapter, and enforces compliance flags', async () => {
    const originalKey = process.env.YOUTUBE_DATA_API_KEY;
    delete process.env.YOUTUBE_DATA_API_KEY;
    const requestedUrls: string[] = [];

    const mockFetcher = async (url: string | URL | Request) => {
      requestedUrls.push(url.toString());
      return Response.json({});
    };

    // 1. Default neutral stub on develop/main (enabled: false): returns missing_config with ZERO outbound requests and does NOT read L2 cache when apiKey is missing
    const { defaultOptionalSearchAdapter } = await import('../apps/api/src/adapters/optionalSearchAdapter');
    const { YT_SEARCH_PG_MAX_ITEMS_BYTES, YT_SEARCH_PG_MAX_ALBUMS_BYTES } = await import('../apps/api/src/youtubeSearchCache');
    expect(defaultOptionalSearchAdapter.enabled).toBe(false);
    expect(YT_SEARCH_PG_MAX_ITEMS_BYTES).toBe(56_000);
    expect(YT_SEARCH_PG_MAX_ALBUMS_BYTES).toBe(28_000);

    let publicDbReads = 0;
    const publicApp = createApp(
      {
        ping: async () => {},
        insert: async () => 0,
        query: async () => {
          publicDbReads += 1;
          return { rows: [] };
        },
      },
      mockFetcher as typeof fetch,
    );
    try {
      const missingRes = await publicApp.inject({
        method: 'GET',
        url: '/api/youtube/search?q=dadoi&fallback=true',
      });
      expect(missingRes.statusCode).toBe(200);
      expect(requestedUrls).toHaveLength(0);
      expect(publicDbReads).toBe(0);
      expect(missingRes.json()).toMatchObject({
        ok: true,
        items: [],
        albums: [],
        providerStatus: 'missing_config',
      });
    } finally {
      await publicApp.close();
    }

    // 2. Custom optionalSearchAdapter contract + L2 Postgres store.query persistence + forced compliance flags
    const persistedRows = new Map<string, { items_json: unknown[]; albums_json: unknown[] }>();
    const customApp = createApp(
      {
        ping: async () => {},
        insert: async () => 0,
        query: async (sql: string, params?: any[]) => {
          if (sql.includes('UPDATE app.youtube_search_cache')) {
            const found = persistedRows.get(String(params?.[0]));
            return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
          }
          if (sql.includes('INSERT INTO app.youtube_search_cache')) {
            persistedRows.set(String(params?.[0]), {
              items_json: JSON.parse(String(params?.[3] ?? '[]')),
              albums_json: JSON.parse(String(params?.[4] ?? '[]')),
            });
            return { rows: [], rowCount: 1 };
          }
          return { rows: [] };
        },
      },
      mockFetcher as typeof fetch,
      {
        optionalSearchAdapter: {
          async searchYouTubeFallback(ctx) {
            expect(ctx.query).toBe('dadoi');
            expect(ctx.fallbackRequested).toBe(true);
            return {
              items: Array.from({ length: 24 }, (_, idx) => ({
                id: `yt-Vid${String(idx).padStart(8, '0')}`,
                provider: 'youtube' as const,
                youtube_id: `Vid${String(idx).padStart(8, '0')}`,
                title: `Đã Đời Track ${idx + 1}`,
                artist: 'Artist Test',
                duration_ms: 210_000,
                source_url: `https://www.youtube.com/watch?v=Vid${String(idx).padStart(8, '0')}`,
                artwork_url: `https://i.ytimg.com/vi/Vid${String(idx).padStart(8, '0')}/hqdefault.jpg`,
                streamable: true, // Adapter tries true -> app.ts MUST override to false
                analytics_allowed: true, // Adapter tries true -> app.ts MUST override to false
              })),
              albums: [
                {
                  id: 'OLAK5uy_DADOI123456',
                  title: 'DADOI',
                  artist: 'Artist Test',
                  artwork_url: 'https://i.ytimg.com/vi/Vid00000000/hqdefault.jpg',
                  track_count: 10,
                  source_url: 'https://www.youtube.com/playlist?list=OLAK5uy_DADOI123456',
                },
              ],
            };
          },
          async fetchArtistRadarTracks() {
            return null;
          },
        },
      },
    );

    try {
      const res = await customApp.inject({ method: 'GET', url: '/api/youtube/search?q=dadoi&fallback=true' });
      expect(res.statusCode).toBe(200);
      const data = res.json();
      expect(data.ok).toBe(true);
      expect(data.providerStatus).toBe('ready');
      expect(data.items).toHaveLength(24);
      expect(data.items.every((t: any) => t.streamable === false && t.analytics_allowed === false)).toBe(true);
      expect(data.albums).toHaveLength(1);
      expect(persistedRows.has('v1:VN:dadoi')).toBe(true);

      // 3. Cold instance simulating personal/yt-audio (defaultOptionalSearchAdapter overridden in-place with enabled: true): reads L2 Postgres cache when fallback=true
      let fallbackCallsOnColdInstance = 0;
      const origEnabled = defaultOptionalSearchAdapter.enabled;
      const origSearch = defaultOptionalSearchAdapter.searchYouTubeFallback;
      (defaultOptionalSearchAdapter as { enabled?: boolean }).enabled = true;
      defaultOptionalSearchAdapter.searchYouTubeFallback = async () => {
        fallbackCallsOnColdInstance += 1;
        return null;
      };
      const personalSimApp = createApp(
        {
          ping: async () => {},
          insert: async () => 0,
          query: async (sql: string, params?: any[]) => {
            if (sql.includes('UPDATE app.youtube_search_cache')) {
              const found = persistedRows.get(String(params?.[0]));
              return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
            }
            return { rows: [] };
          },
        },
        mockFetcher as typeof fetch,
      );
      try {
        const noFallbackRes = await personalSimApp.inject({ method: 'GET', url: '/api/youtube/search?q=dadoi' });
        expect(noFallbackRes.json().providerStatus).toBe('missing_config');
        expect(fallbackCallsOnColdInstance).toBe(1);

        const l2HitRes = await personalSimApp.inject({ method: 'GET', url: '/api/youtube/search?q=dadoi&fallback=true' });
        expect(l2HitRes.statusCode).toBe(200);
        expect(l2HitRes.json().providerStatus).toBe('ready');
        expect(l2HitRes.json().items).toHaveLength(24);
        expect(fallbackCallsOnColdInstance).toBe(1); // Served straight from L2 Postgres cache!
      } finally {
        (defaultOptionalSearchAdapter as { enabled?: boolean }).enabled = origEnabled;
        defaultOptionalSearchAdapter.searchYouTubeFallback = origSearch;
        await personalSimApp.close();
      }
    } finally {
      if (originalKey !== undefined) process.env.YOUTUBE_DATA_API_KEY = originalKey;
      else delete process.env.YOUTUBE_DATA_API_KEY;
      await customApp.close();
    }
  });

  it('proxies SponsorBlock via 4-hex SHA-256 prefix, filters matching videoId, caches LRU, and fail-silents on network error', async () => {
    const requestedUrls: string[] = [];
    const targetVideoId = 'sxQCA_k_PcM';
    // SHA-256('sxQCA_k_PcM') starts with '288b' (verified dynamically via node:crypto)
    const { createHash } = await import('node:crypto');
    const expectedPrefix = createHash('sha256').update(targetVideoId).digest('hex').slice(0, 4);

    let shouldThrow = false;
    const mockFetcher = async (url: string | URL | Request) => {
      requestedUrls.push(url.toString());
      if (shouldThrow) {
        throw new Error('SponsorBlock upstream timeout');
      }
      return {
        ok: true,
        status: 200,
        json: async () => [
          {
            videoID: 'otherVid123',
            segments: [{ segment: [0, 25], category: 'music_offtopic' }],
          },
          {
            videoID: targetVideoId,
            segments: [
              { segment: [0.4, 14.2], category: 'music_offtopic' },
              { segment: [50, 50.8], category: 'music_offtopic' }, // too short (< 1.5s), ignored
              { segment: [201.5, 224.0], category: 'music_offtopic' },
            ],
          },
        ],
      } as unknown as Response;
    };

    const app = createApp({ ping: async () => {}, insert: async () => 0 }, mockFetcher as typeof fetch);
    try {
      const badRes = await app.inject({ method: 'GET', url: '/api/youtube/skip-segments?videoId=bad' });
      expect(badRes.statusCode).toBe(400);

      const okRes = await app.inject({
        method: 'GET',
        url: `/api/youtube/skip-segments?videoId=${targetVideoId}`,
      });
      expect(okRes.statusCode).toBe(200);
      expect(requestedUrls).toHaveLength(1);
      expect(requestedUrls[0]).toContain(`https://sponsor.ajay.app/api/skipSegments/${expectedPrefix}`);
      expect(requestedUrls[0]).toContain(encodeURIComponent('["music_offtopic"]'));
      expect(okRes.json()).toEqual({
        ok: true,
        segments: [
          [0.4, 14.2],
          [201.5, 224],
        ],
      });

      // Second call hits in-memory LRU cache without calling upstream fetcher
      const cachedRes = await app.inject({
        method: 'GET',
        url: `/api/youtube/skip-segments?videoId=${targetVideoId}`,
      });
      expect(cachedRes.statusCode).toBe(200);
      expect(requestedUrls).toHaveLength(1);

      // Network failure on uncached videoId returns HTTP 200 { ok: true, segments: [] }
      shouldThrow = true;
      const failSilentRes = await app.inject({
        method: 'GET',
        url: '/api/youtube/skip-segments?videoId=zepHPnUDROE',
      });
      expect(failSilentRes.statusCode).toBe(200);
      expect(failSilentRes.json()).toEqual({ ok: true, segments: [] });
    } finally {
      await app.close();
    }
  });

  it('ranks Official Audio / - Topic studio tracks ahead of long MVs while keeping MVs as fallback', async () => {
    const originalKey = process.env.YOUTUBE_DATA_API_KEY;
    process.env.YOUTUBE_DATA_API_KEY = 'mock-yt-v3-rank-key';
    const calledUrls: string[] = [];

    const app = createApp(
      { ping: async () => {}, insert: async () => 0 },
      (async (url: string | URL | Request) => {
        calledUrls.push(String(url));
        return {
          ok: true,
          status: 200,
          json: async () => ({
            items: [
              {
                id: { videoId: 'mvLong00001' },
                snippet: {
                  title: 'Phùng Khánh Linh - Ước Anh Tan Nát Con Tim (Official Music Video)',
                  channelTitle: 'Phùng Khánh Linh Official',
                  description: 'MV chính thức',
                },
              },
              {
                id: { videoId: 'topicClean1' },
                snippet: {
                  title: 'Ước Anh Tan Nát Con Tim',
                  channelTitle: 'Phùng Khánh Linh - Topic',
                  description: 'Provided to YouTube by Universal Music',
                },
              },
            ],
          }),
        };
      }) as unknown as typeof fetch,
    );

    try {
      const res = await app.inject({
        method: 'GET',
        url: '/api/youtube/search?q=%C6%B0%E1%BB%9Bc%20anh%20tan%20n%C3%A1t&fallback=true',
      });
      expect(res.statusCode).toBe(200);
      expect(calledUrls).toHaveLength(1);
      expect(calledUrls[0]).not.toContain('type=playlist');
      const data = res.json();
      expect(data.items).toHaveLength(2);
      expect(data.items[0].youtube_id).toBe('topicClean1');
      expect(data.items[0].artist).toBe('Phùng Khánh Linh');
      expect(data.items[1].youtube_id).toBe('mvLong00001');
    } finally {
      if (originalKey !== undefined) process.env.YOUTUBE_DATA_API_KEY = originalKey;
      else delete process.env.YOUTUBE_DATA_API_KEY;
      await app.close();
    }
  });
});
