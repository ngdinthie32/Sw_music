import {eventSchema,type EventType,type ListeningEvent} from '@swmusic/contracts';
import {safeRandomUuid} from '../utils/randomUuid';

export interface CaptureContext {
  provider: ListeningEvent['provider'];
  providerTrackId: string;
  environment: ListeningEvent['environment'];
  isSynthetic: boolean;
  userId: string | null;
  userGroup?: ListeningEvent['user_group'];
  trackingRevision?: number;
}

const tabId=safeRandomUuid();
export const trackingRefreshEvent = 'swmusic:telemetry-refresh';
let sequence=0, enabled=false, trackingRevision=0;
let accountScope: string | undefined;
let inFlight: AbortController | undefined;
let group:ListeningEvent['user_group']='internal_dogfood';
let buffer:ListeningEvent[]=[];
let sessionAnonymousId: string | undefined;
function anonymousId(){
  if (sessionAnonymousId) return sessionAnonymousId;
  try {
    const stored = localStorage.getItem('swmusic.pseudonymous_user_id') ?? localStorage.getItem('swmusic.anonymous');
    if (stored && /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(stored)) return sessionAnonymousId = stored;
    sessionAnonymousId = safeRandomUuid();
    localStorage.setItem('swmusic.pseudonymous_user_id', sessionAnonymousId);
    localStorage.setItem('swmusic.anonymous', sessionAnonymousId);
  } catch {
    sessionAnonymousId ??= safeRandomUuid();
  }
  return sessionAnonymousId;
}
export function configureTracking(value: boolean, accountId?: string) {
  if (value !== enabled || accountId !== accountScope) trackingRevision++;
  if (!value || accountId !== accountScope) {
    buffer = [];
    inFlight?.abort();
    inFlight = undefined;
  }
  accountScope = accountId;
  enabled = value;
}
export function getTrackingRevision() {return trackingRevision;}
export function getPseudonymousUserId(): string {
  return anonymousId();
}
export function isTrackingEnabled(): boolean {
  return enabled;
}
export function setUserGroup(value:ListeningEvent['user_group']){group=value;}
export function getUserGroup(): ListeningEvent['user_group'] {return group;}
export function capture(type:EventType,playId:string,context:CaptureContext,payload:Record<string,unknown>): void {
  if (!context || typeof context !== 'object') throw new TypeError('A capture context is required');
  if (!enabled || accountScope !== undefined && context.trackingRevision !== trackingRevision) return;
  const userGroup = context.userGroup ?? group;
  const event=eventSchema.parse({event_id:safeRandomUuid(),event_type:type,schema_version:'0.1',
    occurred_at:new Date().toISOString(),client_monotonic_ms:performance.now(),tab_id:tabId,sequence_no:++sequence,
    anonymous_id:anonymousId(),user_id:context.userId,play_id:playId,provider:context.provider,provider_track_id:context.providerTrackId,
    environment:context.environment,user_group:userGroup,is_synthetic:context.isSynthetic,
    data_origin:context.isSynthetic ? 'synthetic' : userGroup === 'internal_dogfood' ? 'internal_dogfood' : 'unknown',payload});
  // Bounded dev buffer. Never imply lossless delivery after a tab closes.
  buffer.push(event);if(buffer.length>500)buffer.shift();
}
export async function flush(){
  if (!enabled || inFlight || !buffer.length) return;
  const controller = new AbortController();
  inFlight = controller;
  const timeout = setTimeout(() => controller.abort(), 12_000);
  const batch = buffer.slice(0,100);
  const headers = {'Content-Type': 'application/json', ...(accountScope && {'X-SWMusic-Account': accountScope})};
  try {
    const response = await fetch('/api/events', {method: 'POST', credentials: 'same-origin', headers,
      body: JSON.stringify({events: batch}), signal: controller.signal});
    if (controller.signal.aborted) return;
    const result = response.ok ? await response.json().catch(() => null) : null;
    if (controller.signal.aborted) return;
    if (response.status === 401 || response.status === 409 ||
        result?.reason === 'no_consent' || result?.reason === 'account_not_eligible') {
      configureTracking(false, accountScope);
      if (typeof window !== 'undefined') window.dispatchEvent(new Event(trackingRefreshEvent));
    } else if (response.ok) {
      const ids = new Set(batch.map((event) => event.event_id));
      buffer = buffer.filter((event) => !ids.has(event.event_id));
    }
  } catch { /* Keep event IDs intact for a later retry while consent remains active. */ }
  finally {
    clearTimeout(timeout);
    if (inFlight === controller) inFlight = undefined;
  }
}
export function exportEvents(){const url=URL.createObjectURL(new Blob([JSON.stringify(buffer,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='swmusic-pending-events.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
if (typeof window !== 'undefined') window.setInterval(()=>void flush(),10000);
