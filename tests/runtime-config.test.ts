import Fastify from 'fastify';
import {expect, it} from 'vitest';
import {assertProductionConfig, isAllowedWebOrigin, registerProductionTransport, trustedProxyAddresses} from '../apps/api/src/runtimeConfig';

it('uses exact origins and limits loopback and private LAN origin aliases to matching-port HTTP development', () => {
  expect(isAllowedWebOrigin('http://127.0.0.1:5173', 'http://localhost:5173', false)).toBe(true);
  expect(isAllowedWebOrigin('http://127.0.0.1:5173', 'http://localhost:5173', true)).toBe(false);
  expect(isAllowedWebOrigin('https://music.example.test', 'https://music.example.test', true)).toBe(true);
  expect(isAllowedWebOrigin('https://preview.example.test', 'https://music.example.test', true)).toBe(false);
  expect(isAllowedWebOrigin('http://192.168.1.25:5173', 'http://localhost:5173', false)).toBe(true);
  expect(isAllowedWebOrigin('http://10.0.0.12:5173', 'http://localhost:5173', false)).toBe(true);
  expect(isAllowedWebOrigin('http://172.16.4.8:5173', 'http://localhost:5173', false)).toBe(true);
  expect(isAllowedWebOrigin('http://172.31.255.20:5173', 'http://localhost:5173', false)).toBe(true);
  expect(isAllowedWebOrigin('http://192.168.1.25:5173', 'http://localhost:5173', true)).toBe(false);
  expect(isAllowedWebOrigin('http://192.168.1.25:5180', 'http://localhost:5173', false)).toBe(false);
  expect(isAllowedWebOrigin('https://192.168.1.25:5173', 'http://localhost:5173', false)).toBe(false);
  expect(isAllowedWebOrigin('http://172.32.0.1:5173', 'http://localhost:5173', false)).toBe(false);
  expect(isAllowedWebOrigin('http://8.8.8.8:5173', 'http://localhost:5173', false)).toBe(false);
});

it('accepts explicit proxy addresses and rejects a global trust setting', () => {
  expect(trustedProxyAddresses({})).toBe(false);
  expect(trustedProxyAddresses({TRUSTED_PROXY_CIDRS: '10.0.0.4, fd00::/64'})).toEqual(['10.0.0.4', 'fd00::/64']);
  expect(() => trustedProxyAddresses({TRUST_PROXY: 'true'})).toThrow('TRUSTED_PROXY_CIDRS');
  expect(() => trustedProxyAddresses({TRUSTED_PROXY_CIDRS: '0.0.0.0/0'})).toThrow('non-global CIDRs');
});

it('requires explicit production configuration before startup', () => {
  const env = {
    NODE_ENV: 'production',
    WEB_ORIGIN: 'https://music.example.test',
    DATABASE_URL: 'postgresql://service@db.example.test/music?sslmode=verify-full',
    TRUSTED_PROXY_CIDRS: '127.0.0.1'
  };
  expect(() => assertProductionConfig(env)).not.toThrow();
  expect(() => assertProductionConfig({...env, NODE_ENV: 'development'})).toThrow('NODE_ENV');
  expect(() => assertProductionConfig({...env, WEB_ORIGIN: 'http://localhost:5173'})).toThrow('HTTPS');
  expect(() => assertProductionConfig({...env, DATABASE_URL: undefined})).toThrow('DATABASE_URL');
  expect(() => assertProductionConfig({...env, TELEMETRY_DEV_ENABLED: 'true'})).toThrow('TELEMETRY_DEV_ENABLED');
  expect(() => assertProductionConfig({...env, TRUSTED_PROXY_CIDRS: ''})).toThrow('TRUSTED_PROXY_CIDRS');
  expect(() => assertProductionConfig({...env, DATABASE_URL: 'postgresql://service@db.example.test/music?sslmode=require'})).toThrow('verify-full');
  expect(() => assertProductionConfig({...env, DATABASE_URL: 'postgresql://service@db.example.test/music?sslmode=verify-full&sslmode=disable'})).toThrow('verify-full');
  expect(() => assertProductionConfig({...env, DATABASE_URL: 'postgresql://service@127.0.0.1/music?host=db.example.test'})).toThrow('DATABASE_URL');
  expect(() => assertProductionConfig({...env, DATABASE_URL: 'postgresql://service@127.0.0.1/music'})).not.toThrow();
  expect(() => assertProductionConfig({...env, DATABASE_URL: 'postgresql://service:strong_pw@db:5432/music'})).toThrow('verify-full');
  expect(() => assertProductionConfig({
    ...env,
    ALLOW_DOCKER_INTERNAL_DB: 'true',
    DATABASE_URL: 'postgresql://service:strong_pw@db:5432/music',
  })).not.toThrow();
  expect(() => assertProductionConfig({
    ...env,
    ALLOW_DOCKER_INTERNAL_DB: 'true',
    DATABASE_URL: 'postgresql://service:strong_pw@db.example.test:5432/music',
  })).toThrow('verify-full');
  expect(() => assertProductionConfig({...env, NODE_TLS_REJECT_UNAUTHORIZED: '0'})).toThrow('certificate verification');
});

it('serves HTTPS API traffic via the trusted proxy and keeps direct loopback probes available', async () => {
  const app = Fastify({trustProxy: ['10.0.0.5']});
  app.get('/api/music', async () => ({ready: true}));
  app.get('/api/health', async () => ({healthy: true}));
  registerProductionTransport(app);
  try {
    const secure = await app.inject({url: '/api/music', remoteAddress: '10.0.0.5', headers: {'x-forwarded-proto': 'https'}});
    expect(secure.statusCode).toBe(200);
    expect(secure.headers['strict-transport-security']).toBe('max-age=31536000');
    expect(secure.headers['content-security-policy']).toContain("frame-ancestors 'none'");
    const direct = await app.inject({url: '/api/music', remoteAddress: '127.0.0.1'});
    expect(direct.statusCode).toBe(426);
    expect(direct.headers['strict-transport-security']).toBeUndefined();
    const localProbe = await app.inject({url: '/api/health', remoteAddress: '127.0.0.1'});
    expect(localProbe.statusCode).toBe(200);
    const remoteProbe = await app.inject({url: '/api/health', remoteAddress: '192.0.2.10'});
    expect(remoteProbe.statusCode).toBe(426);
  } finally {
    await app.close();
  }
});
