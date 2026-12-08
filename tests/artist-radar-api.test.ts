import { describe, expect, it, vi } from 'vitest';
import { createApp, type EventStore } from '../apps/api/src/app';

const stubStore: EventStore = {
  ping: async () => undefined,
  insert: async () => 0,
};

function makeYtSearchHtml(videos: Array<{
  videoId: string;
  title: string;
  owner: string;
  length: string;
  description?: string;
}>): string {
  const payload = {
    contents: {
      twoColumnSearchResultsRenderer: {
        primaryContents: {
          sectionListRenderer: {
            contents: [
              {
                itemSectionRenderer: {
                  contents: videos.map((v) => ({
                    videoRenderer: {
                      videoId: v.videoId,
                      title: { simpleText: v.title },
                      ownerText: { runs: [{ text: v.owner }] },
                      lengthText: { simpleText: v.length },
                      descriptionSnippet: v.description ? { simpleText: v.description } : undefined,
                      thumbnail: {
                        thumbnails: [{ url: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg` }],
                      },
                    },
                  })),
                },
              },
            ],
          },
        },
      },
    },
  };
  return `<html><script>var ytInitialData = ${JSON.stringify(payload)};</script></html>`;
}

describe('GET /api/recommendations/artist-radar', () => {
  it('filters out covers/karaoke/junk/bad durations, ranks Topic & Official Audio first, cleans repeated artist prefixes, enforces analytics_allowed: false, and caches LRU hits', async () => {
    const mockFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('Ho%C3%A0ng%20D%C5%A9ng') || url.includes('Hoang')) {
        return new Response(
          makeYtSearchHtml([
            // Should be dropped: cover
            { videoId: 'cov11111111', title: 'Hoàng Dũng - Đôi Mươi (Guitar Cover)', owner: 'Acoustic Channel', length: '3:40' },
            // Should be dropped: karaoke
            { videoId: 'kar11111111', title: 'Hoàng Dũng - Nàng Thơ (Karaoke Beat Chuẩn)', owner: 'Karaoke VN', length: '4:10' },
            // Should be dropped: liên khúc / tuyển tập
            { videoId: 'lnk11111111', title: 'Tuyển tập liên khúc Hoàng Dũng hay nhất', owner: 'Nhạc Tuyển Chọn', length: '5:20' },
            // Should be dropped: sped up
            { videoId: 'spd11111111', title: 'Hoàng Dũng - Nàng Thơ (Sped Up)', owner: 'Hoàng Dũng Fan', length: '3:05' },
            // Should be dropped: 1 hour
            { videoId: 'hr111111111', title: 'Hoàng Dũng - Đôi Mươi 1 hour loop', owner: 'Hoàng Dũng Loop', length: '6:50' },
            // Should be dropped: shorts (< 65s)
            { videoId: 'sht11111111', title: 'Hoàng Dũng - Teaser #shorts', owner: 'Hoàng Dũng', length: '0:42' },
            // Should be dropped: too long (> 420s)
            { videoId: 'lng11111111', title: 'Hoàng Dũng - Live Session', owner: 'Hoàng Dũng', length: '8:10' },
            // Should be dropped: unrelated artist
            { videoId: 'oth11111111', title: 'Random Artist - Unrelated Track (Official Audio)', owner: 'Random Artist - Topic', length: '3:20' },
            // Valid MV (lower priority than Topic / Official Audio)
            { videoId: 'hdMv1111111', title: 'Hoàng Dũng - La Bàn (Official Music Video)', owner: 'Hoàng Dũng Official', length: '3:45' },
            // Valid Topic (highest priority)
            { videoId: 'hdTop111111', title: 'Hoàng Dũng - Tách Trà', owner: 'Hoàng Dũng - Topic', length: '3:55', description: 'Provided to YouTube by Universal Music' },
          ]),
          { status: 200, headers: { 'Content-Type': 'text/html' } }
        );
      }

      if (url.includes('Wren%20Evans')) {
        return new Response(
          makeYtSearchHtml([
            { videoId: 'wrTop111111', title: 'Wren Evans - Cầu Vĩnh Tuy (Official Audio)', owner: 'Wren Evans - Topic', length: '3:18' },
            { videoId: 'wrAud222222', title: 'Wren Evans - Phóng Đổ Tim Em (Official Audio)', owner: 'Wren Evans', length: '3:02' },
          ]),
          { status: 200, headers: { 'Content-Type': 'text/html' } }
        );
      }

      return new Response('', { status: 404 });
    });

    const app = createApp(stubStore, mockFetch as typeof fetch);
    try {
      const res1 = await app.inject({
        method: 'GET',
        url: '/api/recommendations/artist-radar?artists=Ho%C3%A0ng%20D%C5%A9ng,Wren%20Evans&variant=0',
      });

      expect(res1.statusCode).toBe(200);
      expect(res1.headers['cache-control']).toBe('no-store');
      const body1 = res1.json() as { ok: boolean; items: Array<{ id: string; youtube_id: string; title: string; artist: string; analytics_allowed: boolean }> };
      expect(body1.ok).toBe(true);
      expect(body1.items.length).toBe(4);

      // Round-robin interleaving: Hoàng Dũng Topic -> Wren Evans Topic -> Hoàng Dũng MV -> Wren Evans Audio 2
      expect(body1.items[0].youtube_id).toBe('hdTop111111');
      expect(body1.items[0].title).toBe('Tách Trà');
      expect(body1.items[1].youtube_id).toBe('wrTop111111');
      expect(body1.items[1].title).toBe('Cầu Vĩnh Tuy');
      expect(body1.items[2].youtube_id).toBe('hdMv1111111');
      expect(body1.items[3].youtube_id).toBe('wrAud222222');

      // Every YouTube item must enforce analytics_allowed: false
      for (const item of body1.items) {
        expect(item.analytics_allowed).toBe(false);
      }

      expect(mockFetch).toHaveBeenCalledTimes(2);

      // Second call with same artists + variant=0 hits LRU cache (0 additional fetch calls)
      const res2 = await app.inject({
        method: 'GET',
        url: '/api/recommendations/artist-radar?artists=Ho%C3%A0ng%20D%C5%A9ng,Wren%20Evans&variant=0',
      });
      expect(res2.statusCode).toBe(200);
      expect(res2.json()).toEqual(body1);
      expect(mockFetch).toHaveBeenCalledTimes(2);
    } finally {
      await app.close();
    }
  });

  it('fails silently with 200 { ok: true, items: [] } on network errors or missing artists', async () => {
    const failingFetch = vi.fn(async () => {
      throw new Error('ECONNRESET');
    });
    const app = createApp(stubStore, failingFetch as typeof fetch);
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
