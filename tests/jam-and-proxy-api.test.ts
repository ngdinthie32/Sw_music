import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { Track } from '@swmusic/contracts';
import { createApp } from '../apps/api/src/app';
import {
  detectLanIpv4,
  HOST_DISCONNECT_GRACE_MS,
  MAX_JAM_MEMBERS_PER_IP,
  normalizeJamCode,
  sanitizeJamTrack,
} from '../apps/api/src/jamRooms';

const JAM_ORIGIN_HEADERS = { origin: 'http://localhost:5173' } as const;
const DEFAULT_HOST_SESSION_TOKEN = 'H'.repeat(43);
const DEFAULT_HOST_SESSION_HASH = createHash('sha256').update(DEFAULT_HOST_SESSION_TOKEN).digest('hex');
const JAM_HOST_HEADERS = {
  ...JAM_ORIGIN_HEADERS,
  cookie: `swmusic_session=${DEFAULT_HOST_SESSION_TOKEN}`,
} as const;

const dummyStore = {
  async ping() {},
  async insert() {
    return 0;
  },
  async query(_sql: string, params?: unknown[]) {
    if (params?.[0] === DEFAULT_HOST_SESSION_HASH) {
      return {
        rows: [{ id: 'default-host-account', email: 'host@swmusic.local', displayName: 'Chủ phòng SW' }],
      };
    }
    return { rows: [] };
  },
};

const samplePngBytes = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
  0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0,
  0, 0, 10, 73, 68, 65, 84, 120, 156, 99, 0, 1, 0, 0, 5, 0, 1,
  13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
]);

describe('Batch 7B & 7E-B API — /api/artwork-proxy (SSRF-proof) & /api/jam (SSE Live Jam v2)', () => {
  it('proxies allowlisted HTTPS images cleanly and blocks SSRF (http:, loopback, metadata IPs, unknown hosts, non-image MIME, >2.5MB)', async () => {
    const fetcher: typeof fetch = async (input) => {
      const target = String(input);
      if (target.includes('non-image')) {
        return new Response('<html>not an image</html>', {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        });
      }
      if (target.includes('svg-payload')) {
        return new Response('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', {
          status: 200,
          headers: { 'content-type': 'image/svg+xml; charset=utf-8' },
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
      expect(okRes.headers['cache-control']).toBe('public, max-age=86400');
      expect(okRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');
      expect(okRes.headers['x-ratelimit-limit']).toBe('120');
      expect(okRes.rawPayload.byteLength).toBe(samplePngBytes.byteLength);

      // 1b. Allow Apple/iTunes (is1-ssl.mzstatic.com) & Jamendo (usercontent.jamendo.com) artwork hosts
      for (const allowedCover of [
        'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/b9/b6/c8/cover.jpg/600x600bb.jpg',
        'https://is5-ssl.mzstatic.com/image/thumb/Music126/v4/11/22/33/cover.jpg/600x600bb.jpg',
        'https://usercontent.jamendo.com/albums/s123/12345/covers/1.600.jpg',
      ]) {
        const res = await app.inject(`/api/artwork-proxy?url=${encodeURIComponent(allowedCover)}`);
        expect(res.statusCode).toBe(200);
        expect(res.rawPayload.byteLength).toBe(samplePngBytes.byteLength);
      }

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

      // 5. Reject non-image/* and image/svg+xml upstream MIME with 400 invalid_artwork_mime
      const htmlMimeRes = await app.inject(
        `/api/artwork-proxy?url=${encodeURIComponent('https://i.ytimg.com/vi/non-image/hqdefault.jpg')}`,
      );
      expect(htmlMimeRes.statusCode).toBe(400);
      expect(htmlMimeRes.json()).toEqual({ error: 'invalid_artwork_mime' });

      const svgMimeRes = await app.inject(
        `/api/artwork-proxy?url=${encodeURIComponent('https://i.ytimg.com/vi/svg-payload/hqdefault.jpg')}`,
      );
      expect(svgMimeRes.statusCode).toBe(400);
      expect(svgMimeRes.json()).toEqual({ error: 'invalid_artwork_mime' });

      // 6. Reject > 2.5 MB image payload (413)
      const hugeRes = await app.inject(
        `/api/artwork-proxy?url=${encodeURIComponent('https://i.ytimg.com/vi/too-big/hqdefault.jpg')}`,
      );
      expect(hugeRes.statusCode).toBe(413);
    } finally {
      await app.close();
    }
  });

  it('normalizes 6-digit codes, filters out Radmin VPN / WireGuard / WSL virtual adapters in detectLanIpv4, and hides LAN IPs in production', async () => {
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
      'Radmin VPN': [
        {
          address: '26.45.12.9',
          netmask: '255.0.0.0',
          family: 'IPv4',
          mac: '02:50:41:00:00:01',
          internal: false,
          cidr: '26.45.12.9/8',
        },
        {
          address: '10.26.0.8',
          netmask: '255.255.0.0',
          family: 'IPv4',
          mac: '02:50:41:00:00:01',
          internal: false,
          cidr: '10.26.0.8/16',
        },
      ],
      'WireGuard Tunnel': [
        {
          address: '10.8.0.2',
          netmask: '255.255.255.0',
          family: 'IPv4',
          mac: '00:00:00:00:00:00',
          internal: false,
          cidr: '10.8.0.2/24',
        },
      ],
      wg0: [
        {
          address: '10.99.0.2',
          netmask: '255.255.255.0',
          family: 'IPv4',
          mac: '00:00:00:00:00:00',
          internal: false,
          cidr: '10.99.0.2/24',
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
    expect(detected.lanIps).toEqual(['192.168.1.42']);

    const onlyVirtual = detectLanIpv4({
      'Radmin VPN': [
        {
          address: '10.26.0.8',
          netmask: '255.255.0.0',
          family: 'IPv4',
          mac: '02:50:41:00:00:01',
          internal: false,
          cidr: '10.26.0.8/16',
        },
      ],
      WireGuard: [
        {
          address: '10.8.0.2',
          netmask: '255.255.255.0',
          family: 'IPv4',
          mac: '00:00:00:00:00:00',
          internal: false,
          cidr: '10.8.0.2/24',
        },
      ],
    });
    expect(onlyVirtual).toEqual({ lanIp: null, lanIps: [] });

    vi.stubEnv('NODE_ENV', 'production');
    const prodApp = createApp(dummyStore);
    try {
      const res = await prodApp.inject('/api/jam/network-info');
      expect(res.statusCode).toBe(200);
      expect(res.headers['x-ratelimit-limit']).toBe('180');
      expect(res.json()).toEqual({ lanIp: null, lanIps: [] });
    } finally {
      await prodApp.close();
      vi.unstubAllEnvs();
    }
  });

  it('enforces tiered rate-limits, #XXXX tags, Host Approval Queue (2 pending + 15s cooldown + /moderate), and /kick permanent ban', async () => {
    const app = createApp(dummyStore);
    const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });

    const onlineTrackA: Track & { analytics_allowed?: boolean } = {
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

    const onlineTrackB: Track = {
      id: 'yt-zepHPnUDROE',
      provider: 'youtube',
      youtube_id: 'zepHPnUDROE',
      title: 'Hôm Nay Tôi Buồn',
      artist: 'Phùng Khánh Linh',
      duration_ms: 262000,
      source_url: 'https://www.youtube.com/watch?v=zepHPnUDROE',
      artwork_url: 'https://i.ytimg.com/vi/zepHPnUDROE/hqdefault.jpg',
      streamable: false,
      analytics_allowed: false,
    };

    try {
      // 1. Create room (authenticated Host by default; rate-limit: 12/min, memberTag #XXXX, avatarHue 0..359)
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/jam',
        headers: JAM_HOST_HEADERS,
        payload: { displayName: 'Minh Host' },
      });
      expect(createRes.statusCode).toBe(200);
      expect(createRes.headers['x-ratelimit-limit']).toBe('12');
      const created = createRes.json() as {
        room: {
          code: string;
          pendingRequests: unknown[];
          members: Array<{ id: string; displayName: string; memberTag: string; avatarHue: number; isHost: boolean }>;
        };
        hostToken: string;
        participantId: string;
        participantToken: string;
      };
      expect(created.room.code).toMatch(/^\d{3}-\d{3}$/);
      expect(created.hostToken.length).toBeGreaterThan(16);
      expect(created.participantToken.length).toBeGreaterThan(16);
      expect(JSON.stringify(created.room)).not.toContain(created.participantToken);
      expect(created.room.pendingRequests).toEqual([]);
      expect(created.room.members).toHaveLength(1);
      expect(created.room.members[0]!.memberTag).toMatch(/^#[A-Z0-9]{4}$/);
      expect(created.room.members[0]!.avatarHue).toBeGreaterThanOrEqual(0);
      expect(created.room.members[0]!.avatarHue).toBeLessThan(360);

      const code = created.room.code;
      const compactCode = code.replace('-', '');

      // 2. Reject empty displayName on /join (400 display_name_required), then join valid guest (rate-limit: 24/min)
      const emptyJoinRes = await app.inject({
        method: 'POST',
        url: `/api/jam/${compactCode}/join`,
        headers: JAM_ORIGIN_HEADERS,
        payload: { displayName: '   ' },
      });
      expect(emptyJoinRes.statusCode).toBe(400);
      expect(emptyJoinRes.json()).toEqual({ error: 'display_name_required' });
      expect(emptyJoinRes.headers['x-ratelimit-limit']).toBe('24');

      const joinRes = await app.inject({
        method: 'POST',
        url: `/api/jam/${compactCode}/join`,
        headers: JAM_ORIGIN_HEADERS,
        payload: { displayName: 'Lan Guest' },
      });
      expect(joinRes.statusCode).toBe(200);
      const joined = joinRes.json() as {
        room: {
          members: Array<{ id: string; displayName: string; memberTag: string; avatarHue: number }>;
        };
        participantId: string;
        participantToken: string;
      };
      expect(joined.participantToken.length).toBeGreaterThan(16);
      expect(JSON.stringify(joined.room)).not.toContain(joined.participantToken);
      expect(joined.room.members).toHaveLength(2);
      const guestMember = joined.room.members.find((m) => m.id === joined.participantId)!;
      expect(guestMember.memberTag).toMatch(/^#[A-Z0-9]{4}$/);
      expect(guestMember.memberTag).not.toBe(created.room.members[0]!.memberTag);
      expect(guestMember.avatarHue).not.toBe(created.room.members[0]!.avatarHue);

      // 3. Connect Host & Guest SSE streams via reply.hijack() (authenticated with ?participantId=&token=)
      const hostAbort = new AbortController();
      const hostSseRes = await fetch(
        `${baseUrl}/api/jam/${encodeURIComponent(code)}/events?participantId=${encodeURIComponent(created.participantId)}&token=${encodeURIComponent(created.participantToken)}`,
        { signal: hostAbort.signal },
      );
      expect(hostSseRes.status).toBe(200);
      expect(hostSseRes.headers.get('content-type')).toContain('text/event-stream');
      expect(hostSseRes.headers.get('x-content-type-options')).toBe('nosniff');
      expect(hostSseRes.headers.get('x-frame-options')).toBe('DENY');
      expect(hostSseRes.headers.get('referrer-policy')).toBe('no-referrer');

      const guestAbort = new AbortController();
      const guestSseRes = await fetch(
        `${baseUrl}/api/jam/${encodeURIComponent(code)}/events?participantId=${encodeURIComponent(joined.participantId)}&token=${encodeURIComponent(joined.participantToken)}`,
        { signal: guestAbort.signal },
      );
      expect(guestSseRes.status).toBe(200);

      const hostReader = hostSseRes.body!.getReader();
      const guestReader = guestSseRes.body!.getReader();
      const decoder = new TextDecoder();
      let hostSseBuf = '';
      let guestSseBuf = '';

      const readStreamUntil = async (
        reader: ReadableStreamDefaultReader<Uint8Array>,
        getBuf: () => string,
        appendBuf: (chunk: string) => void,
        needle: string,
      ): Promise<string> => {
        const deadline = Date.now() + 4000;
        while (!getBuf().includes(needle)) {
          if (Date.now() > deadline) {
            throw new Error(`Timed out waiting for SSE "${needle}". Buffer:\n${getBuf()}`);
          }
          const { done, value } = await reader.read();
          if (done) break;
          appendBuf(decoder.decode(value, { stream: true }));
        }
        return getBuf();
      };

      await readStreamUntil(hostReader, () => hostSseBuf, (c) => { hostSseBuf += c; }, 'event: snapshot');
      await readStreamUntil(guestReader, () => guestSseBuf, (c) => { guestSseBuf += c; }, 'event: snapshot');

      // 4. Reject unauthorized /sync (403) and local: track on /sync (400); valid /sync has rate-limit 180/min
      const badSync = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/sync`,
        headers: JAM_ORIGIN_HEADERS,
        payload: {
          hostToken: 'forged-token',
          track: onlineTrackA,
          playing: true,
          basePositionSec: 12,
        },
      });
      expect(badSync.statusCode).toBe(403);
      expect(badSync.headers['x-ratelimit-limit']).toBe('180');

      const localSync = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/sync`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-host-token': created.hostToken },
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

      const goodSync = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/sync`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-host-token': created.hostToken },
        payload: {
          track: onlineTrackA,
          playing: true,
          basePositionSec: 42.5,
          upcoming: [],
        },
      });
      expect(goodSync.statusCode).toBe(200);
      expect(goodSync.json().room.track.analytics_allowed).toBe(false);
      expect('allowGuestControl' in goodSync.json().room).toBe(false);
      await readStreamUntil(hostReader, () => hostSseBuf, (c) => { hostSseBuf += c; }, '"basePositionSec":42.5');
      expect(hostSseBuf).not.toContain(created.participantToken);
      expect(guestSseBuf).not.toContain(joined.participantToken);

      // 5. playback_control on /request is permanently disabled (403 guest_control_disabled, rate-limit 45/min)
      const guestCtrlBlocked = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/request`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-participant-token': joined.participantToken },
        payload: {
          participantId: joined.participantId,
          kind: 'playback_control',
          action: 'next',
        },
      });
      expect(guestCtrlBlocked.statusCode).toBe(403);
      expect(guestCtrlBlocked.json()).toEqual({ error: 'guest_control_disabled' });
      expect(guestCtrlBlocked.headers['x-ratelimit-limit']).toBe('45');

      // 6. queue_add enters room.pendingRequests with jam_added_by "Name #XXXX", enforces 15s cooldown & max 2 pending/member
      const realNow = Date.now;
      let virtualNow = realNow();
      const nowSpy = vi.spyOn(Date, 'now').mockImplementation(() => virtualNow);
      let req1Id = '';
      let req2Id = '';

      try {
        const req1Res = await app.inject({
          method: 'POST',
          url: `/api/jam/${code}/request`,
          headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-participant-token': joined.participantToken },
          payload: {
            participantId: joined.participantId,
            kind: 'queue_add',
            track: onlineTrackA,
          },
        });
        expect(req1Res.statusCode).toBe(200);
        req1Id = req1Res.json().requestId as string;
        expect(req1Res.json().room.pendingRequests).toHaveLength(1);
        expect(req1Res.json().room.pendingRequests[0].memberTag).toBe(guestMember.memberTag);
        expect(req1Res.json().room.pendingRequests[0].track.jam_added_by).toBe(
          `Lan Guest ${guestMember.memberTag}`,
        );
        expect(req1Res.json().room.pendingRequests[0].track.analytics_allowed).toBe(false);

        // Immediate follow-up within 15s -> 429 request_cooldown
        virtualNow += 3_000;
        const cooldownRes = await app.inject({
          method: 'POST',
          url: `/api/jam/${code}/request`,
          headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-participant-token': joined.participantToken },
          payload: {
            participantId: joined.participantId,
            kind: 'queue_add',
            track: onlineTrackB,
          },
        });
        expect(cooldownRes.statusCode).toBe(429);
        expect(cooldownRes.json()).toMatchObject({ error: 'request_cooldown', retryAfterSec: 12 });

        // Advance past 15s -> 2nd pending request succeeds
        virtualNow += 13_000;
        const req2Res = await app.inject({
          method: 'POST',
          url: `/api/jam/${code}/request`,
          headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-participant-token': joined.participantToken },
          payload: {
            participantId: joined.participantId,
            kind: 'queue_add',
            track: onlineTrackB,
          },
        });
        expect(req2Res.statusCode).toBe(200);
        req2Id = req2Res.json().requestId as string;
        expect(req2Res.json().room.pendingRequests).toHaveLength(2);

        // Advance another 16s while 2 requests are still pending -> 429 pending_limit_reached
        virtualNow += 16_000;
        const limitRes = await app.inject({
          method: 'POST',
          url: `/api/jam/${code}/request`,
          headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-participant-token': joined.participantToken },
          payload: {
            participantId: joined.participantId,
            kind: 'queue_add',
            track: onlineTrackA,
          },
        });
        expect(limitRes.statusCode).toBe(429);
        expect(limitRes.json()).toEqual({ error: 'pending_limit_reached' });
      } finally {
        nowSpy.mockRestore();
      }

      await readStreamUntil(
        hostReader,
        () => hostSseBuf,
        (c) => { hostSseBuf += c; },
        `Lan Guest ${guestMember.memberTag}`,
      );

      // 7. Host moderates pendingRequests via POST /api/jam/:code/moderate (approve & reject)
      const unauthMod = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/moderate`,
        headers: JAM_ORIGIN_HEADERS,
        payload: { requestId: req1Id, decision: 'approve' },
      });
      expect(unauthMod.statusCode).toBe(403);
      expect(unauthMod.headers['x-ratelimit-limit']).toBe('45');

      const approveRes = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/moderate`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-host-token': created.hostToken },
        payload: { requestId: req1Id, decision: 'approve' },
      });
      expect(approveRes.statusCode).toBe(200);
      expect(approveRes.json().approvedTrack).toMatchObject({
        id: 'yt-sxQCA_k_PcM',
        jam_added_by: `Lan Guest ${guestMember.memberTag}`,
      });
      expect(approveRes.json().room.pendingRequests).toHaveLength(1);

      const rejectRes = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/moderate`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-host-token': created.hostToken },
        payload: { requestId: req2Id, decision: 'reject' },
      });
      expect(rejectRes.statusCode).toBe(200);
      expect(rejectRes.json().approvedTrack).toBeUndefined();
      expect(rejectRes.json().room.pendingRequests).toHaveLength(0);

      // 8. Emoji reaction broadcasts SSE reaction & enforces anti-spam on flood
      const reactRes = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/react`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-participant-token': joined.participantToken },
        payload: {
          participantId: joined.participantId,
          kind: 'fire',
        },
      });
      expect(reactRes.statusCode).toBe(200);
      expect(reactRes.headers['x-ratelimit-limit']).toBe('45');
      await readStreamUntil(hostReader, () => hostSseBuf, (c) => { hostSseBuf += c; }, 'event: reaction');

      let rateLimitedCount = 0;
      for (let i = 0; i < 10; i++) {
        const burst = await app.inject({
          method: 'POST',
          url: `/api/jam/${code}/react`,
          headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-participant-token': joined.participantToken },
          payload: { participantId: joined.participantId, kind: 'sparkles' },
        });
        if (burst.statusCode === 429) rateLimitedCount++;
      }
      expect(rateLimitedCount).toBeGreaterThan(0);

      // 9. Host kicks Guest -> emits member_kicked to Guest SSE, purges Guest pending songs, and permanently bans Guest (403 room_banned)
      const selfKickRes = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/kick`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-host-token': created.hostToken },
        payload: { targetParticipantId: created.participantId },
      });
      expect(selfKickRes.statusCode).toBe(400);
      expect(selfKickRes.json()).toEqual({ error: 'cannot_kick_host' });

      const kickRes = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/kick`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-host-token': created.hostToken },
        payload: { targetParticipantId: joined.participantId },
      });
      expect(kickRes.statusCode).toBe(200);
      expect(kickRes.headers['x-ratelimit-limit']).toBe('45');
      expect(kickRes.json().room.members).toHaveLength(1);

      await readStreamUntil(
        guestReader,
        () => guestSseBuf,
        (c) => { guestSseBuf += c; },
        'event: member_kicked',
      );
      expect(guestSseBuf).toContain(joined.participantId);
      guestReader.releaseLock();
      guestAbort.abort();

      // Banned guest cannot rejoin via /join or reopen /events
      const bannedJoin = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/join`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-participant-token': joined.participantToken },
        payload: { displayName: 'Lan Rejoin', participantId: joined.participantId },
      });
      expect(bannedJoin.statusCode).toBe(403);
      expect(bannedJoin.json()).toEqual({ error: 'room_banned' });

      const bannedEvents = await app.inject({
        method: 'GET',
        url: `/api/jam/${code}/events?participantId=${encodeURIComponent(joined.participantId)}&token=${encodeURIComponent(joined.participantToken)}`,
      });
      expect(bannedEvents.statusCode).toBe(403);
      expect(bannedEvents.json()).toEqual({ error: 'room_banned' });

      // 10. Host leaves -> broadcasts room_ended, terminates SSE stream cleanly, deletes room
      const leaveRes = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/leave`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-host-token': created.hostToken },
        payload: { participantId: created.participantId },
      });
      expect(leaveRes.statusCode).toBe(200);
      expect(leaveRes.json()).toEqual({ ok: true, ended: true });

      await readStreamUntil(hostReader, () => hostSseBuf, (c) => { hostSseBuf += c; }, 'event: room_ended');
      hostReader.releaseLock();
      hostAbort.abort();

      const afterGone = await app.inject(`/api/jam/${code}`);
      expect(afterGone.statusCode).toBe(404);
    } finally {
      await app.close();
    }
  });

  it('enforces NAT-friendly MAX_JAM_MEMBERS_PER_IP = 8 and merges/bans authenticated accountUserId slots cleanly', async () => {
    const validSessionToken = 'A'.repeat(43);
    const expectedTokenHash = createHash('sha256').update(validSessionToken).digest('hex');

    const hostSessionToken = 'C'.repeat(43);
    const expectedHostHash = createHash('sha256').update(hostSessionToken).digest('hex');

    const authStore = {
      async ping() {},
      async insert() {
        return 0;
      },
      async query(_sql: string, params?: unknown[]) {
        if (params?.[0] === expectedHostHash) {
          return {
            rows: [{ id: 'host-cafe-1', email: 'cafe@example.com', displayName: 'Cafe Host' }],
          };
        }
        if (params?.[0] === expectedTokenHash) {
          return {
            rows: [{ id: 'user-logged-1', email: 'lan@example.com', displayName: 'Lan Account' }],
          };
        }
        return { rows: [] };
      },
    };

    const app = createApp(authStore);
    try {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/jam',
        remoteAddress: '10.0.0.10',
        headers: { ...JAM_ORIGIN_HEADERS, cookie: `swmusic_session=${hostSessionToken}` },
        payload: { displayName: 'Cafe Host' },
      });
      expect(createRes.statusCode).toBe(200);
      const { room, hostToken } = createRes.json() as {
        room: { code: string };
        hostToken: string;
      };
      const code = room.code;

      // 1. Logged-in user joins from Tab 1, then joins from Tab 2 without participantId -> merges into same slot!
      const authJoin1 = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/join`,
        remoteAddress: '198.51.100.10',
        headers: { ...JAM_ORIGIN_HEADERS, cookie: `swmusic_session=${validSessionToken}` },
        payload: { displayName: 'Lan Tab 1' },
      });
      expect(authJoin1.statusCode).toBe(200);
      const authParticipantId = authJoin1.json().participantId as string;
      expect(authJoin1.json().room.members).toHaveLength(2);

      const authJoin2 = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/join`,
        remoteAddress: '198.51.100.10',
        headers: { ...JAM_ORIGIN_HEADERS, cookie: `swmusic_session=${validSessionToken}` },
        payload: { displayName: 'Lan Tab 2' },
      });
      expect(authJoin2.statusCode).toBe(200);
      expect(authJoin2.json().participantId).toBe(authParticipantId);
      expect(typeof authJoin2.json().participantToken).toBe('string');
      expect(authJoin2.json().room.members).toHaveLength(2);
      expect(
        authJoin2.json().room.members.find((m: { id: string }) => m.id === authParticipantId)?.displayName,
      ).toBe('Lan Tab 2');

      // Kick logged-in user -> new tab with cleared sessionStorage (no participantId) is still blocked by accountUserId!
      const kickAuth = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/kick`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-host-token': hostToken },
        payload: { targetParticipantId: authParticipantId },
      });
      expect(kickAuth.statusCode).toBe(200);

      const bannedAccountRejoin = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/join`,
        remoteAddress: '198.51.100.99',
        headers: { ...JAM_ORIGIN_HEADERS, cookie: `swmusic_session=${validSessionToken}` },
        payload: { displayName: 'Lan Fresh Tab' },
      });
      expect(bannedAccountRejoin.statusCode).toBe(403);
      expect(bannedAccountRejoin.json()).toEqual({ error: 'room_banned' });

      // 2. Shared Wi-Fi NAT IP ('203.0.113.88'): up to 8 distinct members succeed, 9th returns 429 ip_member_limit_reached
      expect(MAX_JAM_MEMBERS_PER_IP).toBe(8);
      for (let i = 1; i <= MAX_JAM_MEMBERS_PER_IP; i++) {
        const res = await app.inject({
          method: 'POST',
          url: `/api/jam/${code}/join`,
          remoteAddress: '203.0.113.88',
          headers: JAM_ORIGIN_HEADERS,
          payload: { displayName: `Bạn Wi-Fi ${i}` },
        });
        expect(res.statusCode).toBe(200);
      }

      const ninthSameIp = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/join`,
        remoteAddress: '203.0.113.88',
        headers: JAM_ORIGIN_HEADERS,
        payload: { displayName: 'Tab Thứ 9 Cùng IP' },
      });
      expect(ninthSameIp.statusCode).toBe(429);
      expect(ninthSameIp.json()).toEqual({ error: 'ip_member_limit_reached' });

      // Unjoined SSE connection from saturated IP is also rejected with 429 ip_member_limit_reached
      const saturatedEvents = await app.inject({
        method: 'GET',
        url: `/api/jam/${code}/events`,
        remoteAddress: '203.0.113.88',
      });
      expect(saturatedEvents.statusCode).toBe(429);
      expect(saturatedEvents.json()).toEqual({ error: 'ip_member_limit_reached' });

      // Meanwhile, a friend on mobile 4G (different IP) still joins cleanly!
      const mobileFriend = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/join`,
        remoteAddress: '198.51.100.44',
        headers: JAM_ORIGIN_HEADERS,
        payload: { displayName: 'Bạn 4G' },
      });
      expect(mobileFriend.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });

  it('keeps connected multi-tab logged-in members independent, never self-bans Host when kicking a same-account tab, and supports queue_withdraw', async () => {
    const validSessionToken = 'B'.repeat(43);
    const expectedTokenHash = createHash('sha256').update(validSessionToken).digest('hex');

    const authStore = {
      async ping() {},
      async insert() {
        return 0;
      },
      async query(_sql: string, params?: unknown[]) {
        if (params?.[0] === expectedTokenHash) {
          return {
            rows: [{ id: 'host-logged-user', email: 'host@example.com', displayName: 'Host Tài Khoản' }],
          };
        }
        return { rows: [] };
      },
    };

    const app = createApp(authStore);
    const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });

    const sampleTrack: Track = {
      id: 'yt-sxQCA_k_PcM',
      provider: 'youtube',
      youtube_id: 'sxQCA_k_PcM',
      title: 'Anh Là Thằng Tồi',
      artist: 'Phùng Khánh Linh',
      duration_ms: 214000,
      source_url: 'https://www.youtube.com/watch?v=sxQCA_k_PcM',
      artwork_url: 'https://i.ytimg.com/vi/sxQCA_k_PcM/hqdefault.jpg',
      streamable: false,
      analytics_allowed: false,
    };

    try {
      // 1. Logged-in Host creates room & connects Host SSE
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/jam',
        headers: { ...JAM_ORIGIN_HEADERS, cookie: `swmusic_session=${validSessionToken}` },
        payload: { displayName: 'Host Tab 1' },
      });
      expect(createRes.statusCode).toBe(200);
      const created = createRes.json() as {
        room: { code: string };
        hostToken: string;
        participantId: string;
        participantToken: string;
      };
      const code = created.room.code;

      const hostAbort = new AbortController();
      const hostSse = await fetch(
        `${baseUrl}/api/jam/${encodeURIComponent(code)}/events?participantId=${encodeURIComponent(created.participantId)}&token=${encodeURIComponent(created.participantToken)}`,
        {
          headers: { cookie: `swmusic_session=${validSessionToken}` },
          signal: hostAbort.signal,
        },
      );
      expect(hostSse.status).toBe(200);

      // 2. Same logged-in user opens Tab 2 & connects SSE, then opens Tab 3 on same Chrome!
      // Because Tab 2 is connected: true, Tab 3 MUST receive a separate participantId + #XXXX!
      const tab2Join = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/join`,
        headers: { ...JAM_ORIGIN_HEADERS, cookie: `swmusic_session=${validSessionToken}` },
        payload: { displayName: 'Tab 2' },
      });
      expect(tab2Join.statusCode).toBe(200);
      const tab2Id = tab2Join.json().participantId as string;
      const tab2Token = tab2Join.json().participantToken as string;

      const tab2Abort = new AbortController();
      const tab2Sse = await fetch(
        `${baseUrl}/api/jam/${encodeURIComponent(code)}/events?participantId=${encodeURIComponent(tab2Id)}&token=${encodeURIComponent(tab2Token)}`,
        {
          headers: { cookie: `swmusic_session=${validSessionToken}` },
          signal: tab2Abort.signal,
        },
      );
      expect(tab2Sse.status).toBe(200);

      const tab3Join = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/join`,
        headers: { ...JAM_ORIGIN_HEADERS, cookie: `swmusic_session=${validSessionToken}` },
        payload: { displayName: 'Tab 3' },
      });
      expect(tab3Join.statusCode).toBe(200);
      const tab3Id = tab3Join.json().participantId as string;
      const tab3Token = tab3Join.json().participantToken as string;
      expect(tab3Id).not.toBe(tab2Id);
      expect(tab3Join.json().room.members).toHaveLength(3);

      // 3. Tab 3 submits a song request then withdraws it via queue_withdraw -> pendingRequests empties immediately
      const reqRes = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/request`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-participant-token': tab3Token },
        payload: { participantId: tab3Id, kind: 'queue_add', track: sampleTrack },
      });
      expect(reqRes.statusCode).toBe(200);
      const reqId = reqRes.json().requestId as string;
      expect(reqRes.json().room.pendingRequests).toHaveLength(1);

      // Tab 2 cannot withdraw Tab 3's request (404)
      const wrongWithdraw = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/request`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-participant-token': tab2Token },
        payload: { participantId: tab2Id, kind: 'queue_withdraw', requestId: reqId },
      });
      expect(wrongWithdraw.statusCode).toBe(404);

      const okWithdraw = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/request`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-participant-token': tab3Token },
        payload: { participantId: tab3Id, kind: 'queue_withdraw', requestId: reqId },
      });
      expect(okWithdraw.statusCode).toBe(200);
      expect(okWithdraw.json().room.pendingRequests).toHaveLength(0);

      // 4. Host kicks Tab 2 (which shares Host's accountUserId!) -> Tab 2 is banned, but Host MUST NOT be self-banned!
      const kickTab2 = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/kick`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-host-token': created.hostToken },
        payload: { targetParticipantId: tab2Id },
      });
      expect(kickTab2.statusCode).toBe(200);

      // Tab 2's participantId is rejected with 403 room_banned
      const tab2BannedRejoin = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/join`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-participant-token': tab2Token },
        payload: { displayName: 'Tab 2 Rejoin', participantId: tab2Id },
      });
      expect(tab2BannedRejoin.statusCode).toBe(403);

      // Host's own SSE reconnect with same account cookie MUST still return 200 (never self-banned)!
      hostAbort.abort();
      tab2Abort.abort();
      const hostReconnectSse = await fetch(
        `${baseUrl}/api/jam/${encodeURIComponent(code)}/events?participantId=${encodeURIComponent(created.participantId)}&token=${encodeURIComponent(created.participantToken)}`,
        { headers: { cookie: `swmusic_session=${validSessionToken}` } },
      );
      expect(hostReconnectSse.status).toBe(200);
      await hostReconnectSse.body?.cancel();
    } finally {
      await app.close();
    }
  });

  it('Batch 7F Security: enforces Origin CSRF guard, isolates secret participantToken from snapshots/SSE, blocks participantId spoofing across POST & SSE /events, hardens sanitizeJamTrack, and expires rooms after 8m Host disconnect', async () => {
    // 1. sanitizeJamTrack hardening: 11-char ytId regex & strict https: artwork/stream allowlist
    expect(
      sanitizeJamTrack({
        id: 'yt-invalid-short',
        provider: 'youtube',
        youtube_id: 'short123',
        title: 'Bad YT',
        artist: 'Artist',
      }),
    ).toEqual({ ok: false, error: 'invalid_track' });

    const sanitizedEvilArt = sanitizeJamTrack({
      id: 'yt-sxQCA_k_PcM',
      provider: 'youtube',
      youtube_id: 'sxQCA_k_PcM',
      title: 'Clean Song',
      artist: 'Artist',
      artwork_url: 'https://evil-tracker.example.com/pixel.png',
    });
    expect(sanitizedEvilArt.ok).toBe(true);
    if (sanitizedEvilArt.ok) {
      expect(sanitizedEvilArt.track.artwork_url).toBe('https://i.ytimg.com/vi/sxQCA_k_PcM/hqdefault.jpg');
    }

    expect(
      sanitizeJamTrack({
        id: 'audius-123',
        provider: 'audius',
        title: 'Indie Song',
        artist: 'Indie Artist',
        artwork_url: 'https://evil-tracker.example.com/pixel.png',
        stream_url: 'https://evil-audio.example.com/exploit.mp3',
      }),
    ).toEqual({ ok: false, error: 'invalid_track' });

    const sanitizedCleanAudius = sanitizeJamTrack({
      id: 'audius-123',
      provider: 'audius',
      title: 'Indie Song',
      artist: 'Indie Artist',
      artwork_url: 'https://evil-tracker.example.com/pixel.png',
      stream_url: 'https://api.audius.co/v1/tracks/rbJ25aY/stream',
      streamable: true,
    });
    expect(sanitizedCleanAudius.ok).toBe(true);
    if (sanitizedCleanAudius.ok) {
      expect(sanitizedCleanAudius.track.artwork_url).toBeNull();
      expect(sanitizedCleanAudius.track.stream_url).toBe('https://api.audius.co/v1/tracks/rbJ25aY/stream');
    }

    const app = createApp(dummyStore);
    const baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });

    try {
      // 2. Reject POST /api/jam/* when Origin is missing or mismatched (403 invalid_origin)
      const noOriginCreate = await app.inject({
        method: 'POST',
        url: '/api/jam',
        payload: { displayName: 'No Origin' },
      });
      expect(noOriginCreate.statusCode).toBe(403);
      expect(noOriginCreate.json()).toEqual({ error: 'invalid_origin' });

      const evilOriginCreate = await app.inject({
        method: 'POST',
        url: '/api/jam',
        headers: { origin: 'https://evil.example' },
        payload: { displayName: 'Evil Origin' },
      });
      expect(evilOriginCreate.statusCode).toBe(403);
      expect(evilOriginCreate.json()).toEqual({ error: 'invalid_origin' });

      // 3. Create valid room (signed-in Host) & join valid member (Guest allowed when REQUIRE_AUTH_FOR_MEDIA=false)
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/jam',
        headers: JAM_HOST_HEADERS,
        payload: { displayName: 'Secure Host' },
      });
      expect(createRes.statusCode).toBe(200);
      const host = createRes.json() as {
        room: { code: string };
        hostToken: string;
        participantId: string;
        participantToken: string;
      };
      const code = host.room.code;

      const joinRes = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/join`,
        headers: JAM_ORIGIN_HEADERS,
        payload: { displayName: 'Secure Member' },
      });
      expect(joinRes.statusCode).toBe(200);
      const member = joinRes.json() as {
        participantId: string;
        participantToken: string;
      };

      // Verify GET /api/jam/:code snapshot never leaks participantToken or hostToken
      const getSnapRes = await app.inject(`/api/jam/${code}`);
      expect(getSnapRes.statusCode).toBe(200);
      const snapJson = JSON.stringify(getSnapRes.json());
      expect(snapJson).not.toContain(host.participantToken);
      expect(snapJson).not.toContain(member.participantToken);
      expect(snapJson).not.toContain(host.hostToken);

      // Connect Host SSE with valid participantToken
      const hostAbort = new AbortController();
      const hostSse = await fetch(
        `${baseUrl}/api/jam/${encodeURIComponent(code)}/events?participantId=${encodeURIComponent(host.participantId)}&token=${encodeURIComponent(host.participantToken)}`,
        { signal: hostAbort.signal },
      );
      expect(hostSse.status).toBe(200);
      const hostReader = hostSse.body!.getReader();
      const decoder = new TextDecoder();
      let hostSseLog = '';
      const firstChunk = await hostReader.read();
      hostSseLog += decoder.decode(firstChunk.value, { stream: true });
      expect(hostSseLog).toContain('event: snapshot');
      expect(hostSseLog).not.toContain(host.participantToken);
      expect(hostSseLog).not.toContain(member.participantToken);

      // 4. Attacker knowing public participantIds (without participantToken) is blocked 403 everywhere!
      const spoofJoin = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/join`,
        headers: JAM_ORIGIN_HEADERS,
        payload: { displayName: 'Hijacker', participantId: member.participantId },
      });
      expect(spoofJoin.statusCode).toBe(403);
      expect(spoofJoin.json()).toEqual({ error: 'invalid_participant_token' });

      const spoofRequest = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/request`,
        headers: JAM_ORIGIN_HEADERS,
        payload: {
          participantId: member.participantId,
          kind: 'queue_add',
          track: {
            id: 'yt-sxQCA_k_PcM',
            provider: 'youtube',
            youtube_id: 'sxQCA_k_PcM',
            title: 'Anh Là Thằng Tồi',
            artist: 'Phùng Khánh Linh',
          },
        },
      });
      expect(spoofRequest.statusCode).toBe(403);
      expect(spoofRequest.json()).toEqual({ error: 'invalid_participant_token' });

      const spoofWithdraw = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/withdraw`,
        headers: JAM_ORIGIN_HEADERS,
        payload: { participantId: member.participantId, requestId: 'req-1' },
      });
      expect(spoofWithdraw.statusCode).toBe(403);
      expect(spoofWithdraw.json()).toEqual({ error: 'invalid_participant_token' });

      const spoofLeave = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/leave`,
        headers: JAM_ORIGIN_HEADERS,
        payload: { participantId: member.participantId },
      });
      expect(spoofLeave.statusCode).toBe(403);
      expect(spoofLeave.json()).toEqual({ error: 'invalid_participant_token' });

      const spoofReact = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/react`,
        headers: JAM_ORIGIN_HEADERS,
        payload: { participantId: member.participantId, kind: 'fire' },
      });
      expect(spoofReact.statusCode).toBe(403);
      expect(spoofReact.json()).toEqual({ error: 'invalid_participant_token' });

      const outsiderReact = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/react`,
        headers: JAM_ORIGIN_HEADERS,
        payload: { kind: 'fire' },
      });
      expect(outsiderReact.statusCode).toBe(403);
      expect(outsiderReact.json()).toEqual({ error: 'not_room_member' });

      // Attacker tries to kick Host off SSE by calling GET /events?participantId=<hostId>&token=wrong
      const spoofHostSse = await app.inject({
        method: 'GET',
        url: `/api/jam/${code}/events?participantId=${encodeURIComponent(host.participantId)}&token=forged-token`,
      });
      expect(spoofHostSse.statusCode).toBe(403);
      expect(spoofHostSse.json()).toEqual({ error: 'invalid_participant_token' });

      // Host's legitimate SSE connection MUST still be connected & receiving events!
      const validReact = await app.inject({
        method: 'POST',
        url: `/api/jam/${code}/react`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-participant-token': member.participantToken },
        payload: { participantId: member.participantId, kind: 'heart' },
      });
      expect(validReact.statusCode).toBe(200);
      const nextChunk = await hostReader.read();
      hostSseLog += decoder.decode(nextChunk.value, { stream: true });
      expect(hostSseLog).toContain('event: reaction');

      // 5. Disconnect Host SSE and advance clock past HOST_DISCONNECT_GRACE_MS (8 min) -> room auto-expires!
      hostReader.releaseLock();
      hostAbort.abort();
      await new Promise((r) => setTimeout(r, 40));

      const baseNow = Date.now();
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(baseNow + HOST_DISCONNECT_GRACE_MS + 5_000);
      try {
        const expiredRes = await app.inject(`/api/jam/${code}`);
        expect(expiredRes.statusCode).toBe(404);
      } finally {
        nowSpy.mockRestore();
      }
    } finally {
      await app.close();
    }
  });

  it('Batch 8A-2 Jam & Media Guards: requires auth on POST /api/jam (401 Guest), caps 1 active room/account (409), preserves Guest /join when REQUIRE_AUTH_FOR_MEDIA=false, honors JAM_ALLOW_GUEST_HOST=true, and locks /api/jam/* under REQUIRE_AUTH_FOR_MEDIA=true while keeping /api/artwork-proxy open', async () => {
    const hostTokenA = '1'.repeat(43);
    const hostTokenB = '2'.repeat(43);
    const hashA = createHash('sha256').update(hostTokenA).digest('hex');
    const hashB = createHash('sha256').update(hostTokenB).digest('hex');

    const fetcher: typeof fetch = async () =>
      new Response(samplePngBytes, { status: 200, headers: { 'content-type': 'image/png' } });

    const multiUserStore = {
      async ping() {},
      async insert() { return 0; },
      async query(_sql: string, params?: unknown[]) {
        if (params?.[0] === hashA) {
          return { rows: [{ id: 'acc-host-a', email: 'a@swmusic.local', displayName: 'Host A' }] };
        }
        if (params?.[0] === hashB) {
          return { rows: [{ id: 'acc-host-b', email: 'b@swmusic.local', displayName: 'Host B' }] };
        }
        return { rows: [] };
      },
    };

    const app = createApp(multiUserStore, fetcher);
    try {
      // 1. Default (JAM_ALLOW_GUEST_HOST unset): Guest cannot create room (401 authentication_required)
      const guestCreate = await app.inject({
        method: 'POST',
        url: '/api/jam',
        headers: JAM_ORIGIN_HEADERS,
        payload: { displayName: 'Guest Try Host' },
      });
      expect(guestCreate.statusCode).toBe(401);
      expect(guestCreate.json()).toEqual({ error: 'authentication_required' });

      // 2. Host A creates 1st room -> 200; Host A trying to open a 2nd room simultaneously -> 409 host_room_limit_reached
      const hostACreate1 = await app.inject({
        method: 'POST',
        url: '/api/jam',
        headers: { ...JAM_ORIGIN_HEADERS, cookie: `swmusic_session=${hostTokenA}` },
        payload: { displayName: 'Host A' },
      });
      expect(hostACreate1.statusCode).toBe(200);
      const room1 = hostACreate1.json() as { room: { code: string }; hostToken: string; participantId: string };

      const hostACreate2 = await app.inject({
        method: 'POST',
        url: '/api/jam',
        headers: { ...JAM_ORIGIN_HEADERS, cookie: `swmusic_session=${hostTokenA}` },
        payload: { displayName: 'Host A Second Room' },
      });
      expect(hostACreate2.statusCode).toBe(409);
      expect(hostACreate2.json()).toEqual({ error: 'host_room_limit_reached' });

      // Different account (Host B) can open their own room simultaneously
      const hostBCreate = await app.inject({
        method: 'POST',
        url: '/api/jam',
        headers: { ...JAM_ORIGIN_HEADERS, cookie: `swmusic_session=${hostTokenB}` },
        payload: { displayName: 'Host B' },
      });
      expect(hostBCreate.statusCode).toBe(200);

      // 3. Guest CAN still read snapshot & join Host A's room via invite code when REQUIRE_AUTH_FOR_MEDIA=false
      expect((await app.inject(`/api/jam/${room1.room.code}`)).statusCode).toBe(200);
      const guestJoin = await app.inject({
        method: 'POST',
        url: `/api/jam/${room1.room.code}/join`,
        headers: JAM_ORIGIN_HEADERS,
        payload: { displayName: 'Khách Nghe Chung' },
      });
      expect(guestJoin.statusCode).toBe(200);

      // Once Host A closes room 1, Host A can open a new room again
      const closeRoom1 = await app.inject({
        method: 'POST',
        url: `/api/jam/${room1.room.code}/leave`,
        headers: { ...JAM_ORIGIN_HEADERS, 'x-jam-host-token': room1.hostToken },
        payload: { participantId: room1.participantId },
      });
      expect(closeRoom1.statusCode).toBe(200);

      const hostARecreate = await app.inject({
        method: 'POST',
        url: '/api/jam',
        headers: { ...JAM_ORIGIN_HEADERS, cookie: `swmusic_session=${hostTokenA}` },
        payload: { displayName: 'Host A Fresh Room' },
      });
      expect(hostARecreate.statusCode).toBe(200);
      const activeCode = hostARecreate.json().room.code as string;

      // 4. JAM_ALLOW_GUEST_HOST=true restores Guest room creation
      vi.stubEnv('JAM_ALLOW_GUEST_HOST', 'true');
      const allowedGuestHost = await app.inject({
        method: 'POST',
        url: '/api/jam',
        headers: JAM_ORIGIN_HEADERS,
        payload: { displayName: 'Guest Allowed Host' },
      });
      expect(allowedGuestHost.statusCode).toBe(200);
      vi.unstubAllEnvs();

      // 5. REQUIRE_AUTH_FOR_MEDIA=true locks all /api/jam/* (GET, join, SSE) for Guests, while /api/artwork-proxy stays 200
      vi.stubEnv('REQUIRE_AUTH_FOR_MEDIA', 'true');
      expect((await app.inject(`/api/jam/${activeCode}`)).statusCode).toBe(401);
      expect(
        (
          await app.inject({
            method: 'POST',
            url: `/api/jam/${activeCode}/join`,
            headers: JAM_ORIGIN_HEADERS,
            payload: { displayName: 'Blocked Guest' },
          })
        ).statusCode,
      ).toBe(401);
      expect((await app.inject(`/api/jam/${activeCode}/events?participantId=x&token=y`)).statusCode).toBe(401);

      const proxyStillOpen = await app.inject(
        `/api/artwork-proxy?url=${encodeURIComponent('https://i.ytimg.com/vi/sxQCA_k_PcM/hqdefault.jpg')}`,
      );
      expect(proxyStillOpen.statusCode).toBe(200);
    } finally {
      vi.unstubAllEnvs();
      await app.close();
    }
  });
});
