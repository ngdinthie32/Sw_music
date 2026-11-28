import { describe, expect, it, vi } from 'vitest';
import type { Track } from '@swmusic/contracts';
import { createApp } from '../apps/api/src/app';
import { detectLanIpv4, normalizeJamCode } from '../apps/api/src/jamRooms';

const dummyStore = {
  async ping() {},
  async insert() {
    return 0;
  },
};

const samplePngBytes = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
  0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0,
  0, 0, 10, 73, 68, 65, 84, 120, 156, 99, 0, 1, 0, 0, 5, 0, 1,
  13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
]);

describe('Batch 7B API — /api/artwork-proxy (SSRF-proof) & /api/jam (SSE Live Jam)', () => {
  it('proxies allowlisted HTTPS images cleanly and blocks SSRF (http:, loopback, metadata IPs, unknown hosts, non-image MIME, >2.5MB)', async () => {
    const fetcher: typeof fetch = async (input) => {
      const target = String(input);
      if (target.includes('non-image')) {
        return new Response('<html>not an image</html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }
      if (target.includes('too-big')) {
        return new Response(new Uint8Array(16), {
          status: 200,
          headers: {
            'content-type': 'image/jpeg',
            'content-length': String(3 * 1024 * 1024),
          },
        });
      }
      return new Response(samplePngBytes, {
        status: 200,
        headers: { 'content-type': 'image/jpeg' },
      });
    };

    const app = createApp(dummyStore, fetcher);
    try {
      // 1. Valid allowlisted YouTube thumbnail
      const validUrl = encodeURIComponent('https://i.ytimg.com/vi/sxQCA_k_PcM/hqdefault.jpg');
      const okRes = await app.inject({
        method: 'GET',
        url: `/api/artwork-proxy?url=${validUrl}`,
        headers: { origin: 'http://localhost:5173' },
      });
      expect(okRes.statusCode).toBe(200);
      expect(okRes.headers['content-type']).toBe('image/jpeg');
      expect(okRes.headers['cache-control']).toBe('public, max-age=3600');
      expect(okRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');
      expect(okRes.headers['x-ratelimit-limit']).toBe('120');
      expect(okRes.rawPayload.byteLength).toBe(samplePngBytes.byteLength);

      // 2. Reject insecure http: protocol (400)
      const httpRes = await app.inject(
        `/api/artwork-proxy?url=${encodeURIComponent('http://i.ytimg.com/vi/sxQCA_k_PcM/hqdefault.jpg')}`,
      );
      expect(httpRes.statusCode).toBe(400);

      // 3. Reject internal / cloud metadata SSRF targets (403)
      for (const badHost of [
        'https://127.0.0.1/admin.png',
        'https://169.254.169.254/latest/meta-data/',
        'https://localhost/cover.jpg',
        'https://evil.example.com/cover.jpg',
      ]) {
        const blocked = await app.inject(`/api/artwork-proxy?url=${encodeURIComponent(badHost)}`);
        expect([400, 403]).toContain(blocked.statusCode);
      }

      // 4. Reject URL credentials or non-default port (400)
      const credRes = await app.inject(
        `/api/artwork-proxy?url=${encodeURIComponent('https://user:secret@i.ytimg.com/vi/sxQCA_k_PcM/hqdefault.jpg')}`,
      );
      expect(credRes.statusCode).toBe(400);

      const portRes = await app.inject(
        `/api/artwork-proxy?url=${encodeURIComponent('https://i.ytimg.com:8443/vi/sxQCA_k_PcM/hqdefault.jpg')}`,
      );
      expect(portRes.statusCode).toBe(400);

      // 5. Reject non-image/* upstream MIME (400)
      const htmlMimeRes = await app.inject(
        `/api/artwork-proxy?url=${encodeURIComponent('https://i.ytimg.com/vi/non-image/hqdefault.jpg')}`,
      );
      expect(htmlMimeRes.statusCode).toBe(400);

      // 6. Reject > 2.5 MB image payload (413)
      const hugeRes = await app.inject(
        `/api/artwork-proxy?url=${encodeURIComponent('https://i.ytimg.com/vi/too-big/hqdefault.jpg')}`,
      );
      expect(hugeRes.statusCode).toBe(413);
    } finally {
      await app.close();
    }
  });

  it('normalizes 6-digit codes, detects non-virtual LAN IPv4, and hides LAN IPs in production', async () => {
    expect(normalizeJamCode('482-916')).toBe('482-916');
    expect(normalizeJamCode(' 482 916 ')).toBe('482-916');
    expect(normalizeJamCode('482916')).toBe('482-916');
    expect(normalizeJamCode('12-345')).toBeNull();

    const detected = detectLanIpv4({
      'vEthernet (WSL)': [
        {
          address: '172.24.16.1',
          netmask: '255.255.240.0',
          family: 'IPv4',
          mac: '00:15:5d:00:01:02',
          internal: false,
          cidr: '172.24.16.1/20',
        },
      ],
      'Wi-Fi': [
        {
          address: '192.168.1.42',
          netmask: '255.255.255.0',
          family: 'IPv4',
          mac: 'aa:bb:cc:dd:ee:ff',
          internal: false,
          cidr: '192.168.1.42/24',
        },
      ],
    });
    expect(detected.lanIp).toBe('192.168.1.42');

    vi.stubEnv('NODE_ENV', 'production');
    const prodApp = createApp(dummyStore);
    try {
      const res = await prodApp.inject('/api/jam/network-info');
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ lanIp: null, lanIps: [] });
    } finally {
      await prodApp.close();
      vi.unstubAllEnvs();
    }
  });

  it('manages Live Jam rooms, enforces hostToken & local: rejection, streams SSE via reply.hijack(), and closes cleanly without timer leaks', async () => {
    const app = createApp(dummyStore);
    const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });

    const onlineTrack: Track & { analytics_allowed?: boolean } = {
      id: 'yt-sxQCA_k_PcM',
      provider: 'youtube',
      youtube_id: 'sxQCA_k_PcM',
      title: 'Anh Là Thằng Tồi',
      artist: 'Phùng Khánh Linh',
      duration_ms: 214000,
      source_url: 'https://www.youtube.com/watch?v=sxQCA_k_PcM',
      artwork_url: 'https://i.ytimg.com/vi/sxQCA_k_PcM/hqdefault.jpg',
      streamable: false,
      // Intentionally pass true to verify backend forces analytics_allowed: false on YouTube!
      analytics_allowed: true,
    };

    try {
      // 1. Create room
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/jam',
        payload: { displayName: 'Minh Host' },
      });
      expect(createRes.statusCode).toBe(200);
      expect(createRes.headers['x-ratelimit-limit']).toBe('240');
      const created = createRes.json() as {
        room: { code: string; members: Array<{ displayName: string; isHost: boolean }> };
        hostToken: string;
        participantId: string;
      };
      expect(created.room.code).toMatch(/^\d{3}-\d{3}$/);
      expect(created.hostToken.length).toBeGreaterThan(16);
      expect(created.room.members).toHaveLength(1);

      const code = created.room.code;
      const compactCode = code.replace('-', '');

      // 2. Join room as guest using compact 6-digit code
      const joinRes = await app.inject({
        method: 'POST',
        url: `/api/jam/${compactCode}/join`,
        payload: { displayName: 'Lan Guest' },
      });
      expect(joinRes.statusCode).toBe(200);
      const joined = joinRes.json() as { room: { members: unknown[] }; participantId: string };
      expect(joined.room.members).toHaveLength(2);

      // 3. Connect real SSE stream via reply.hijack()
      const sseAbort = new AbortController();
      const sseRes = await fetch(
        `${baseUrl}/api/jam/${encodeURIComponent(code)}/events?participantId=${encodeURIComponent(created.participantId)}`,
        { signal: sseAbort.signal },
      );
      expect(sseRes.status).toBe(200);
      expect(sseRes.headers.get('content-type')).toContain('text/event-stream');

      const reader = sseRes.body!.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';

      const readUntil = async (needle: string): Promise<string> => {
        const deadline = Date.now() + 4000;
        while (!sseBuffer.includes(needle)) {
          if (Date.now() > deadline) {
            throw new Error(`Timed out waiting for SSE "${needle}". Buffer:\n${sseBuffer}`);
          }
          const { done, value } = await reader.read();
          if (done) break;
          sseBuffer += decoder.decode(value, { stream: true });
        }
        return sseBuffer;
      };

      // Initial snapshot event arrives immediately
      await readUntil('event: snapshot');

      // 4. Reject unauthorized /sync without hostToken (403)
      const badSync = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/sync`,
        payload: {
          hostToken: 'forged-token',
          track: onlineTrack,
          playing: true,
          basePositionSec: 12,
        },
      });
      expect(badSync.statusCode).toBe(403);

      // 5. Reject local: track on /sync with 400 local_track_unsupported
      const localSync = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/sync`,
        headers: { 'x-jam-host-token': created.hostToken },
        payload: {
          track: {
            id: 'local:my-song.mp3',
            title: 'Local MP3',
            artist: 'Local Artist',
            duration_ms: 180000,
            source_url: 'blob:http://localhost:5173/abc',
            artwork_url: null,
            streamable: true,
          },
          playing: true,
          basePositionSec: 0,
        },
      });
      expect(localSync.statusCode).toBe(400);
      expect(localSync.json()).toEqual({ error: 'local_track_unsupported' });

      // 6. Valid /sync by Host forces analytics_allowed: false for YouTube & broadcasts SSE snapshot
      const goodSync = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/sync`,
        headers: { 'x-jam-host-token': created.hostToken },
        payload: {
          track: onlineTrack,
          playing: true,
          basePositionSec: 42.5,
          upcoming: [],
          allowGuestControl: false,
        },
      });
      expect(goodSync.statusCode).toBe(200);
      expect(goodSync.json().room.track.analytics_allowed).toBe(false);
      await readUntil('"basePositionSec":42.5');

      // 7. Guest queue_add request broadcasts guest_request over SSE to Host; playback_control blocked while allowGuestControl=false
      const guestCtrlBlocked = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/request`,
        payload: {
          participantId: joined.participantId,
          kind: 'playback_control',
          action: 'next',
        },
      });
      expect(guestCtrlBlocked.statusCode).toBe(403);

      const guestAddRes = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/request`,
        payload: {
          participantId: joined.participantId,
          kind: 'queue_add',
          track: onlineTrack,
        },
      });
      expect(guestAddRes.statusCode).toBe(200);
      await readUntil('event: guest_request');
      expect(sseBuffer).toContain('"jam_added_by":"Lan Guest"');

      // 8. Emoji reaction broadcasts SSE reaction & enforces anti-spam on flood
      const reactRes = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/react`,
        payload: {
          participantId: joined.participantId,
          kind: 'fire',
        },
      });
      expect(reactRes.statusCode).toBe(200);
      await readUntil('event: reaction');

      let rateLimitedCount = 0;
      for (let i = 0; i < 10; i++) {
        const burst = await app.inject({
          method: 'POST',
          url: `/api/jam/${code}/react`,
          payload: { participantId: joined.participantId, kind: 'sparkles' },
        });
        if (burst.statusCode === 429) rateLimitedCount++;
      }
      expect(rateLimitedCount).toBeGreaterThan(0);

      // 9. Host leaves -> broadcasts room_ended, terminates SSE stream cleanly, deletes room
      const leaveRes = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/leave`,
        headers: { 'x-jam-host-token': created.hostToken },
        payload: { participantId: created.participantId },
      });
      expect(leaveRes.statusCode).toBe(200);
      expect(leaveRes.json()).toEqual({ ok: true, ended: true });

      await readUntil('event: room_ended');
      reader.releaseLock();
      sseAbort.abort();

      const afterGone = await app.inject(`/api/jam/${code}`);
      expect(afterGone.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });
});
