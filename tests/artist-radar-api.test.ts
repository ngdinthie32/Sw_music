import { describe, expect, it, vi } from 'vitest';
import type { Track } from '@swmusic/contracts';
import { createApp, type EventStore } from '../apps/api/src/app';

const stubStore: EventStore = {
  ping: async () => undefined,
  insert: async () => 0,
};

function makeRadarTrack(
  videoId: string,
  title: string,
  artist: string,
  overrides?: Partial<Track>,
): Track {
  return {
    id: `yt-${videoId}`,
    provider: 'youtube',
    youtube_id: videoId,
    title,
    artist,
    album: 'Mới phát hành',
    duration_ms: 215_000,
    source_url: `https://www.youtube.com/watch?v=${videoId}`,
    artwork_url: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    streamable: true, // Intentionally true to assert app.ts enforces false
    analytics_allowed: true, // Intentionally true to assert app.ts enforces false
    ...overrides,
  };
}

describe('GET /api/recommendations/artist-radar', () => {
  it('returns 200 { ok: true, items: [] } with zero outbound requests when defaultOptionalSearchAdapter is active', async () => {
    const spyFetch = vi.fn(async () => {
      throw new Error('Default public profile must not make outbound scraping calls');
    });
    const app = createApp(stubStore, spyFetch as unknown as typeof fetch);
    try {
      const res = await app.inject({
        method: 'GET',
        url: '/api/recommendations/artist-radar?artists=Ho%C3%A0ng%20D%C5%A9ng,Wren%20Evans&variant=0',
      });
      expect(res.statusCode).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.json()).toEqual({ ok: true, items: [] });
      expect(spyFetch).not.toHaveBeenCalled();
    } finally {
      await app.close();
    }
  });

  it('deduplicates up to 4 artists, interleaves round-robin, drops duplicate titles, enforces streamable/analytics_allowed: false, and caches LRU hits via optionalSearchAdapter', async () => {
    const fetchArtistRadarTracks = vi.fn(async ({ artist }: { artist: string; variantBucket: number }) => {
      if (artist.includes('Hoàng') || artist.includes('Hoang')) {
        return [
          makeRadarTrack('hdTop111111', 'Tách Trà', 'Hoàng Dũng'),
          makeRadarTrack('hdDupTitle1', 'Tách trà!', 'Hoàng Dũng'), // Duplicate normalized title -> dropped
          makeRadarTrack('hdMv1111111', 'La Bàn', 'Hoàng Dũng'),
        ];
      }
      if (artist.includes('Wren')) {
        return [
          makeRadarTrack('wrTop111111', 'Cầu Vĩnh Tuy', 'Wren Evans'),
          makeRadarTrack('wrAud222222', 'Phóng Đổ Tim Em', 'Wren Evans'),
        ];
      }
      return [];
    });

    const app = createApp(stubStore, fetch, {
      optionalSearchAdapter: {
        async searchYouTubeFallback() {
          return null;
        },
        fetchArtistRadarTracks,
      },
    });

    try {
      const res1 = await app.inject({
        method: 'GET',
        url: '/api/recommendations/artist-radar?artists=Ho%C3%A0ng%20D%C5%A9ng,Hoang%20Dung,Wren%20Evans&variant=0',
      });

      expect(res1.statusCode).toBe(200);
      expect(res1.headers['cache-control']).toBe('no-store');
      const body1 = res1.json() as {
        ok: boolean;
        items: Array<{
          id: string;
          youtube_id: string;
          title: string;
          artist: string;
          streamable: boolean;
          analytics_allowed: boolean;
        }>;
      };
      expect(body1.ok).toBe(true);
      expect(body1.items.length).toBe(4);

      // Round-robin interleaving: Hoàng Dũng #1 -> Wren Evans #1 -> Hoàng Dũng #2 -> Wren Evans #2
      expect(body1.items[0].youtube_id).toBe('hdTop111111');
      expect(body1.items[0].title).toBe('Tách Trà');
      expect(body1.items[1].youtube_id).toBe('wrTop111111');
      expect(body1.items[1].title).toBe('Cầu Vĩnh Tuy');
      expect(body1.items[2].youtube_id).toBe('hdMv1111111');
      expect(body1.items[3].youtube_id).toBe('wrAud222222');

      for (const item of body1.items) {
        expect(item.streamable).toBe(false);
        expect(item.analytics_allowed).toBe(false);
      }

      // Duplicate "Hoang Dung" in query was normalized & deduped -> only 2 artist calls
      expect(fetchArtistRadarTracks).toHaveBeenCalledTimes(2);

      // Second call with same artists + variant=0 hits LRU cache (0 additional adapter calls)
      const res2 = await app.inject({
        method: 'GET',
        url: '/api/recommendations/artist-radar?artists=Ho%C3%A0ng%20D%C5%A9ng,Wren%20Evans&variant=0',
      });
      expect(res2.statusCode).toBe(200);
      expect(res2.json()).toEqual(body1);
      expect(fetchArtistRadarTracks).toHaveBeenCalledTimes(2);
    } finally {
      await app.close();
    }
  });

  it('fails silently with 200 { ok: true, items: [] } on adapter errors or missing artists', async () => {
    const app = createApp(stubStore, fetch, {
      optionalSearchAdapter: {
        async searchYouTubeFallback() {
          return null;
        },
        async fetchArtistRadarTracks() {
          throw new Error('ECONNRESET');
        },
      },
    });
    try {
      const emptyRes = await app.inject({ method: 'GET', url: '/api/recommendations/artist-radar' });
      expect(emptyRes.statusCode).toBe(200);
      expect(emptyRes.json()).toEqual({ ok: true, items: [] });

      const errRes = await app.inject({
        method: 'GET',
        url: '/api/recommendations/artist-radar?artists=Wren%20Evans&variant=2',
      });
      expect(errRes.statusCode).toBe(200);
      expect(errRes.json()).toEqual({ ok: true, items: [] });
    } finally {
      await app.close();
    }
  });
});
