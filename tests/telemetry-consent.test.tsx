// @vitest-environment happy-dom
import {act, createElement} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';

const {configureTracking} = vi.hoisted(() => ({configureTracking: vi.fn()}));
vi.mock('../apps/web/src/analytics/client', () => ({
  configureTracking,
  trackingRefreshEvent: 'swmusic:telemetry-refresh',
}));
import {useTelemetryConsent} from '../apps/web/src/analytics/useTelemetryConsent';

let root: Root;
let container: HTMLDivElement;
let view: ReturnType<typeof useTelemetryConsent>;
const firstAccount = '10000000-0000-4000-8000-000000000001';
const secondAccount = '10000000-0000-4000-8000-000000000002';
const policyVersion = 'telemetry-v1';
const consent = (enabled: boolean, eligible = true) => ({enabled, eligible, policyVersion});

function Probe({accountId}: {accountId?: string}) {
  view = useTelemetryConsent(accountId);
  return null;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

it('keeps tracking disabled before a signed-in account has a confirmed preference', async () => {
  const fetchMock = vi.fn(() => new Promise<Response>(() => {}));
  vi.stubGlobal('fetch', fetchMock);
  await act(async () => root.render(createElement(Probe)));
  expect(configureTracking).toHaveBeenLastCalledWith(false, undefined);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(view.consent).toBeUndefined();

  await act(async () => root.render(createElement(Probe, {accountId: firstAccount})));
  expect(configureTracking).toHaveBeenLastCalledWith(false, firstAccount);
  expect(view.pending).toBe(true);
  expect(view.consent).toBeUndefined();
  expect(fetchMock).toHaveBeenCalledOnce();
});

it('enables tracking only after the server saves an account-scoped versioned opt-in', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json(consent(false)))
    .mockResolvedValueOnce(Response.json(consent(true)));
  vi.stubGlobal('fetch', fetchMock);
  await act(async () => root.render(createElement(Probe, {accountId: firstAccount})));
  expect(view.consent).toEqual(consent(false));
  expect(configureTracking).not.toHaveBeenCalledWith(true, firstAccount);

  await act(async () => view.setEnabled(true));
  expect(fetchMock.mock.calls[1][0]).toBe('/api/account/telemetry');
  expect(fetchMock.mock.calls[1][1]).toMatchObject({
    method: 'PUT',
    credentials: 'same-origin',
    headers: {'X-SWMusic-Account': firstAccount, 'Content-Type': 'application/json'},
    body: JSON.stringify({enabled: true, policyVersion}),
  });
  expect(view.consent).toEqual(consent(true));
  expect(view.pending).toBe(false);
  expect(configureTracking).toHaveBeenLastCalledWith(true, firstAccount);
  expect(localStorage.getItem('swmusic.telemetry-consent-revision')).toEqual(expect.any(String));
});

it('allows withdrawal when an opted-in account has lost measurement eligibility', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json(consent(true, false)))
    .mockResolvedValueOnce(Response.json(consent(false, false)));
  vi.stubGlobal('fetch', fetchMock);
  await act(async () => root.render(createElement(Probe, {accountId: firstAccount})));
  expect(configureTracking).not.toHaveBeenCalledWith(true, firstAccount);
  await act(async () => view.setEnabled(false));
  expect(fetchMock.mock.calls[1][1].body).toBe(JSON.stringify({enabled: false, policyVersion}));
  expect(view.consent).toEqual(consent(false, false));
  expect(view.error).toBeUndefined();
  expect(configureTracking).toHaveBeenLastCalledWith(false, firstAccount);
});

it('aborts the previous account request and ignores its late successful response', async () => {
  let resolveFirst: (response: Response) => void = () => {};
  const fetchMock = vi.fn()
    .mockImplementationOnce(() => new Promise<Response>((resolve) => {resolveFirst = resolve;}))
    .mockResolvedValueOnce(Response.json(consent(false)));
  vi.stubGlobal('fetch', fetchMock);
  await act(async () => root.render(createElement(Probe, {accountId: firstAccount})));
  const firstSignal = fetchMock.mock.calls[0][1].signal as AbortSignal;
  await act(async () => root.render(createElement(Probe, {accountId: secondAccount})));
  expect(firstSignal.aborted).toBe(true);
  expect(view.consent).toEqual(consent(false));
  await act(async () => resolveFirst(Response.json(consent(true))));
  expect(view.consent).toEqual(consent(false));
  expect(configureTracking).not.toHaveBeenCalledWith(true, firstAccount);
  expect(configureTracking).toHaveBeenLastCalledWith(false, secondAccount);
});

it('suspends tracking and reloads consent after another tab changes the preference', async () => {
  let resolveRefresh: (response: Response) => void = () => {};
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json(consent(true)))
    .mockImplementationOnce(() => new Promise<Response>((resolve) => {resolveRefresh = resolve;}));
  vi.stubGlobal('fetch', fetchMock);
  await act(async () => root.render(createElement(Probe, {accountId: firstAccount})));
  expect(configureTracking).toHaveBeenLastCalledWith(true, firstAccount);
  await act(async () => {
    window.dispatchEvent(new StorageEvent('storage', {key: 'swmusic.telemetry-consent-revision', newValue: 'changed'}));
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(view.pending).toBe(true);
  expect(configureTracking).toHaveBeenLastCalledWith(false, firstAccount);
  await act(async () => resolveRefresh(Response.json(consent(false))));
  expect(view.consent).toEqual(consent(false));
  expect(view.pending).toBe(false);
  expect(configureTracking).toHaveBeenLastCalledWith(false, firstAccount);
});

it('immediately suspends capture and leaves consent withdrawn after account-scoped erasure', async () => {
  let resolveErase: (response: Response) => void = () => {};
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json(consent(true)))
    .mockImplementationOnce(() => new Promise<Response>((resolve) => {resolveErase = resolve;}));
  vi.stubGlobal('fetch', fetchMock);
  await act(async () => root.render(createElement(Probe, {accountId: firstAccount})));
  let deletion: Promise<void>;
  await act(async () => {deletion = view.erase();});
  expect(configureTracking).toHaveBeenLastCalledWith(false, firstAccount);
  expect(fetchMock.mock.calls[1][1]).toMatchObject({
    method: 'DELETE',
    credentials: 'same-origin',
    headers: {'X-SWMusic-Account': firstAccount},
  });
  await act(async () => {
    resolveErase(new Response(null, {status: 204}));
    await deletion;
  });
  expect(view.consent).toEqual(consent(false));
  expect(view.pending).toBe(false);
  expect(configureTracking).toHaveBeenLastCalledWith(false, firstAccount);
  expect(localStorage.getItem('swmusic.telemetry-consent-revision')).toEqual(expect.any(String));
});
