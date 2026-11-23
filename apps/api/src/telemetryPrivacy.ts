import {createHmac} from 'node:crypto';
import type {FastifyRequest} from 'fastify';
import type {ListeningEvent} from '@swmusic/contracts';

export const telemetryPolicyVersion = 'telemetry-v1';
const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function telemetryDevEnabled() {
  return process.env.NODE_ENV !== 'production' && process.env.TELEMETRY_DEV_ENABLED?.trim() === 'true';
}

export function isLocalTelemetryRequest(request: FastifyRequest) {
  return telemetryDevEnabled() && loopback.has(request.raw.socket.remoteAddress ?? '') && loopback.has(request.ip);
}

export function readTelemetryKey() {
  const value = process.env.TELEMETRY_HMAC_KEY?.trim();
  const version = process.env.TELEMETRY_HMAC_KEY_VERSION?.trim();
  if (!value || !/^[a-f0-9]{64}$/i.test(value) || !version || !/^[a-z0-9_-]{1,24}$/.test(version)) return null;
  return {key: Buffer.from(value, 'hex'), version};
}

export function expectedTelemetryAccount(request: FastifyRequest) {
  return request.headers['x-swmusic-account'];
}

export function prepareAccountTelemetry(accountId: string, events: ListeningEvent[], config: NonNullable<ReturnType<typeof readTelemetryKey>>) {
  const subjectMac = createHmac('sha256', config.key).update(`swmusic:analytics:account:${accountId}`).digest();
  const subjectKey = `${config.version}:${subjectMac.toString('hex')}`;
  const scopeId = (kind: string, value: string) => {
    const hash = createHmac('sha256', subjectMac).update(`swmusic:analytics:${kind}:${value.toLowerCase()}`).digest('hex');
    return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-8${hash.slice(13, 16)}-a${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
  };
  return {subjectKey, events: events.map(({user_id: _accountId, anonymous_id: _browserId, ...event}) => ({
    ...event,
    event_id: scopeId('event', event.event_id),
    play_id: scopeId('play', event.play_id),
    tab_id: scopeId('tab', event.tab_id)
  }))};
}
