// @vitest-environment happy-dom
import {afterEach, describe, expect, it, vi} from 'vitest';
import {installRandomUuidPolyfill, safeRandomUuid} from './randomUuid';

const UUID_V4_REGEX = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('randomUuid utility and LAN HTTP polyfill', () => {
  it('generates valid RFC 4122 v4 UUID via getRandomValues when crypto.randomUUID is undefined', () => {
    const getRandomValues = vi.fn((arr: Uint8Array) => {
      for (let i = 0; i < arr.length; i++) {
        arr[i] = (i * 17 + 5) & 0xff;
      }
      return arr;
    });
    vi.stubGlobal('crypto', {getRandomValues});

    const uuid = safeRandomUuid();
    expect(uuid).toMatch(UUID_V4_REGEX);
    expect(getRandomValues).toHaveBeenCalledTimes(1);
  });

  it('falls back to Math.random when Web Crypto is completely unavailable', () => {
    vi.stubGlobal('crypto', undefined);

    const first = safeRandomUuid();
    const second = safeRandomUuid();
    expect(first).toMatch(UUID_V4_REGEX);
    expect(second).toMatch(UUID_V4_REGEX);
    expect(first).not.toBe(second);
  });

  it('installs crypto.randomUUID polyfill on insecure HTTP LAN contexts without recursion', () => {
    const mockCrypto: {
      getRandomValues: (arr: Uint8Array) => Uint8Array;
      randomUUID?: () => string;
    } = {
      getRandomValues: (arr: Uint8Array) => {
        for (let i = 0; i < arr.length; i++) {
          arr[i] = Math.floor(Math.random() * 256);
        }
        return arr;
      },
    };
    vi.stubGlobal('crypto', mockCrypto);

    expect(globalThis.crypto.randomUUID).toBeUndefined();
    installRandomUuidPolyfill();
    expect(typeof globalThis.crypto.randomUUID).toBe('function');

    const viaPolyfill = globalThis.crypto.randomUUID!();
    const viaDirect = safeRandomUuid();
    expect(viaPolyfill).toMatch(UUID_V4_REGEX);
    expect(viaDirect).toMatch(UUID_V4_REGEX);
    expect(viaPolyfill).not.toBe(viaDirect);
  });

  it('does not throw when globalThis.crypto is frozen and non-extensible', () => {
    const frozenCrypto = Object.freeze({});
    vi.stubGlobal('crypto', frozenCrypto);

    expect(() => installRandomUuidPolyfill()).not.toThrow();
    expect(safeRandomUuid()).toMatch(UUID_V4_REGEX);
  });
});
