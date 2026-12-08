import {useLayoutEffect, useRef, useState} from 'react';
import {accountSessionRevisionKey} from '../account/sessionEvents';
import {safeRandomUuid} from '../utils/randomUuid';
import {configureTracking, trackingRefreshEvent} from './client';

type Consent = {enabled: boolean; eligible: boolean; policyVersion: string};
type ConsentView = {ownerId: string; consent?: Consent; pending?: boolean; error?: string};
type Access = {
  setEnabled: (enabled: boolean) => Promise<void>;
  erase: () => Promise<void>;
  refresh: () => void;
};
const consentRevisionKey = 'swmusic.telemetry-consent-revision';
const requestFailed = 'Chưa cập nhật được tùy chọn đo lường. Vui lòng thử lại.';

function announceConsentChange() {
  try {localStorage.setItem(consentRevisionKey, safeRandomUuid());} catch { /* The server still enforces the saved preference. */ }
}

export function useTelemetryConsent(accountId: string | undefined) {
  const [view, setView] = useState<ConsentView | null>(null);
  const access = useRef<Access | null>(null);
  useLayoutEffect(() => {
    configureTracking(false, accountId);
    if (!accountId) return;
    const ownerId = accountId;
    let current: Consent | undefined;
    let flight: AbortController | undefined;
    let sessionChanged = false;

    async function request(method: 'GET' | 'PUT' | 'DELETE', enabled?: boolean) {
      if (sessionChanged) throw new Error('Phiên đăng nhập đã thay đổi.');
      const policyVersion = current?.policyVersion;
      if (method === 'PUT' && (!current || enabled && !current.eligible)) {
        throw new Error('Tài khoản chưa được bật thử nghiệm đo lường.');
      }
      flight?.abort();
      const controller = new AbortController();
      flight = controller;
      if (enabled === false || method === 'DELETE') configureTracking(false, ownerId);
      setView({ownerId, consent: current, pending: true});
      const timer = window.setTimeout(() => controller.abort(), 12_000);
      try {
        const response = await fetch('/api/account/telemetry', {
          method, credentials: 'same-origin', signal: controller.signal,
          headers: {'X-SWMusic-Account': ownerId, ...(method === 'PUT' && {'Content-Type': 'application/json'})},
          ...(method === 'PUT' && {body: JSON.stringify({enabled, policyVersion})}),
        });
        if (!response.ok) throw new Error(response.status === 409 ? 'Phiên hoặc tùy chọn đã thay đổi. Hãy kiểm tra lại.' : requestFailed);
        const next: Consent | undefined = method === 'DELETE'
          ? current && {...current, enabled: false}
          : await response.json();
        if (flight !== controller || controller.signal.aborted) throw new Error(requestFailed);
        current = next;
        configureTracking(Boolean(next?.eligible && next.enabled), ownerId);
        setView({ownerId, consent: current});
        if (method !== 'GET') announceConsentChange();
      } catch (cause) {
        const error = cause instanceof Error && cause.name !== 'AbortError' ? cause.message : requestFailed;
        if (flight === controller) {
          configureTracking(false, ownerId);
          setView({ownerId, consent: current, error});
        }
        throw new Error(error);
      } finally {
        window.clearTimeout(timer);
        if (flight === controller) flight = undefined;
      }
    }

    function refresh() {
      if (sessionChanged) return;
      configureTracking(false, ownerId);
      void request('GET').catch(() => {});
    }
    function storageChanged(event: StorageEvent) {
      if (event.key === consentRevisionKey || event.key === accountSessionRevisionKey) refresh();
    }
    access.current = {setEnabled: (enabled) => request('PUT', enabled), erase: () => request('DELETE'), refresh};
    window.addEventListener('storage', storageChanged);
    window.addEventListener(trackingRefreshEvent, refresh);
    refresh();
    return () => {
      sessionChanged = true;
      const pending = flight;
      flight = undefined;
      pending?.abort();
      access.current = null;
      configureTracking(false);
      window.removeEventListener('storage', storageChanged);
      window.removeEventListener(trackingRefreshEvent, refresh);
    };
  }, [accountId]);

  const state = view?.ownerId === accountId ? view : null;
  return {
    consent: state?.consent,
    pending: Boolean(accountId && (!state || state.pending)),
    error: state?.error,
    refresh: () => access.current?.refresh(),
    setEnabled: (enabled: boolean) => access.current?.setEnabled(enabled) ?? Promise.reject(new Error(requestFailed)),
    erase: () => access.current?.erase() ?? Promise.reject(new Error(requestFailed)),
  };
}
