// @vitest-environment happy-dom
import {afterEach, beforeEach, expect, it, vi} from 'vitest';

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('uses source IDs, environment and synthetic flag from the context while keeping consent opt-in', async () => {
  const {capture, configureTracking, flush} = await import('../apps/web/src/analytics/client');
  const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => Response.json({accepted: 2}));
  vi.stubGlobal('fetch', fetchMock);
  const payload = {context_type: 'list', track_duration_ms: 10000};
  const localId = crypto.randomUUID();
  const local = {provider:'local', providerTrackId:localId, environment:'dev', isSynthetic:false, userId:null} as const;
  capture('play_requested', crypto.randomUUID(), local, payload);
  await flush();
  expect(fetchMock).not.toHaveBeenCalled();

  configureTracking(true);
  capture('play_requested', crypto.randomUUID(), local, payload);
  capture('play_requested', crypto.randomUUID(), {
    provider:'jamendo', providerTrackId:'42', environment:'production', isSynthetic:true, userId:null
  }, payload);
  await flush();
  expect(JSON.parse(String(fetchMock.mock.calls[0][1].body)).events).toMatchObject([
    {provider:'local', provider_track_id:localId, environment:'dev', is_synthetic:false, data_origin:'internal_dogfood', user_id:null},
    {provider:'jamendo', provider_track_id:'42', environment:'production', is_synthetic:true, data_origin:'synthetic', user_id:null}
  ]);
  expect(() => capture('play_requested', crypto.randomUUID(), 'old-id' as never, payload)).toThrow('capture context');
});

it('discards queued and in-flight events across an account switch', async () => {
  const {capture, configureTracking, flush, getTrackingRevision} = await import('../apps/web/src/analytics/client');
  const fetchMock = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(Response.json({accepted: 1})));
  let respond: (response: Response) => void = () => {};
  fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => {respond = resolve;}));
  vi.stubGlobal('fetch', fetchMock);
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();
  configureTracking(true, first);
  const context = {provider: 'jamendo', providerTrackId: '42', environment: 'dev', isSynthetic: false, userId: null,
    trackingRevision: getTrackingRevision()} as const;
  const payload = {context_type: 'list', track_duration_ms: 10_000};
  capture('play_requested', crypto.randomUUID(), context, payload);
  const firstFlush = flush();
  configureTracking(true, second);
  expect(fetchMock.mock.calls[0][1].signal?.aborted).toBe(true);
  respond(Response.json({accepted: 1}));
  await firstFlush;
  capture('play_requested', crypto.randomUUID(), context, payload);
  await flush();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  capture('play_requested', crypto.randomUUID(), {...context, trackingRevision: getTrackingRevision()}, payload);
  await flush();
  expect(fetchMock.mock.calls[1][1].headers).toMatchObject({'X-SWMusic-Account': second});
});

it('stops sending and asks the consent view to resync after server withdrawal', async () => {
  const {capture, configureTracking, flush, getTrackingRevision, isTrackingEnabled, trackingRefreshEvent} =
    await import('../apps/web/src/analytics/client');
  const fetchMock = vi.fn().mockResolvedValue(Response.json({accepted: 0, reason: 'no_consent'}));
  vi.stubGlobal('fetch', fetchMock);
  const refresh = vi.fn();
  window.addEventListener(trackingRefreshEvent, refresh, {once: true});
  configureTracking(true, crypto.randomUUID());
  capture('play_requested', crypto.randomUUID(), {provider: 'jamendo', providerTrackId: '42', environment: 'dev',
    isSynthetic: false, userId: null, trackingRevision: getTrackingRevision()}, {context_type: 'list', track_duration_ms: 10_000});
  await flush();
  expect(isTrackingEnabled()).toBe(false);
  expect(refresh).toHaveBeenCalledOnce();
  await flush();
  expect(fetchMock).toHaveBeenCalledOnce();
});
