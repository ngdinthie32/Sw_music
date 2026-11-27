// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  OBSIDIAN_ARTWORK_PALETTE,
  clampObsidianRgb,
  clearArtworkColorCache,
  extractArtworkRgb,
  getDeterministicArtworkRgb,
  rgbToHsl,
} from './artworkColor';

function parseRgb(rgb: string): [number, number, number] {
  const parts = rgb.split(',').map((n) => Number(n.trim()));
  expect(parts).toHaveLength(3);
  return [parts[0], parts[1], parts[2]];
}

function contrastWithWhite(r: number, g: number, b: number): number {
  const lin = (c: number) => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return 1.05 / (lum + 0.05);
}

afterEach(() => {
  clearArtworkColorCache();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('artworkColor utility', () => {
  it('keeps all 8 Obsidian fallback tones and clamped extremes within S 28%-52%, L 20%-32%, WCAG >= 7:1 vs #fff', () => {
    for (const entry of OBSIDIAN_ARTWORK_PALETTE) {
      const [r, g, b] = parseRgb(entry);
      const [, s, l] = rgbToHsl(r, g, b);
      expect(s).toBeGreaterThanOrEqual(0.28);
      expect(s).toBeLessThanOrEqual(0.52);
      expect(l).toBeGreaterThanOrEqual(0.20);
      expect(l).toBeLessThanOrEqual(0.32);
      expect(contrastWithWhite(r, g, b)).toBeGreaterThanOrEqual(7);
    }

    const extremeSamples: Array<[number, number, number]> = [
      [255, 255, 0],   // blinding yellow
      [0, 255, 120],   // neon green
      [255, 255, 255], // pure white
      [0, 0, 0],       // pure black
      [255, 30, 120],  // hot pink
      [34, 211, 238],  // bright cyan
    ];

    for (const [r, g, b] of extremeSamples) {
      const clamped = clampObsidianRgb(r, g, b);
      const [cr, cg, cb] = parseRgb(clamped);
      const [, s, l] = rgbToHsl(cr, cg, cb);
      expect(s).toBeGreaterThanOrEqual(0.26);
      expect(s).toBeLessThanOrEqual(0.54);
      expect(l).toBeGreaterThanOrEqual(0.19);
      expect(l).toBeLessThanOrEqual(0.33);
      expect(contrastWithWhite(cr, cg, cb)).toBeGreaterThanOrEqual(7);
    }
  });

  it('returns deterministic Obsidian fallback safely when canvas is unavailable or tainted by CORS with zero console errors', async () => {
    const consoleErr = vi.spyOn(console, 'error').mockImplementation(() => {});

    // 1. Canvas context unavailable (jsdom/happy-dom default)
    const fallbackA = await extractArtworkRgb('https://blocked.example/cover.jpg', 'album_alpha');
    expect(OBSIDIAN_ARTWORK_PALETTE).toContain(fallbackA);
    expect(fallbackA).toBe(getDeterministicArtworkRgb('album_alpha'));

    // 2. Tainted canvas SecurityError on getImageData
    clearArtworkColorCache();
    const taintedCtx = {
      drawImage: vi.fn(),
      getImageData: vi.fn(() => {
        throw new DOMException('Tainted canvases may not be exported.', 'SecurityError');
      }),
    };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'canvas') {
        (el as HTMLCanvasElement).getContext = (() => taintedCtx) as never;
      }
      return el;
    }) as typeof document.createElement);

    class FakeImage {
      crossOrigin = '';
      decoding = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', FakeImage);

    const taintedRgb = await extractArtworkRgb('https://cors-blocked.example/art.jpg', 'album_beta');
    expect(taintedRgb).toBe(getDeterministicArtworkRgb('album_beta'));
    expect(consoleErr).not.toHaveBeenCalled();
  });

  it('extracts normalized artwork RGB from valid canvas pixels and caches results per imageUrl', async () => {
    let imageInstantiations = 0;
    const pixelData = new Uint8ClampedArray(24 * 24 * 4);
    for (let i = 0; i < pixelData.length; i += 4) {
      pixelData[i] = 220;
      pixelData[i + 1] = 48;
      pixelData[i + 2] = 96;
      pixelData[i + 3] = 255;
    }

    const mockCtx = {
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({ data: pixelData })),
    };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'canvas') {
        (el as HTMLCanvasElement).getContext = (() => mockCtx) as never;
      }
      return el;
    }) as typeof document.createElement);

    class FakeImage {
      crossOrigin = '';
      decoding = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        imageInstantiations += 1;
      }
      set src(_val: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', FakeImage);

    const url = 'https://cdn.example/cover-crimson.jpg';
    const first = await extractArtworkRgb(url, 'crimson_seed');
    const second = await extractArtworkRgb(url, 'different_seed');

    expect(first).toBe(second);
    expect(imageInstantiations).toBe(1);
    const [r, g, b] = parseRgb(first);
    expect(r).toBeGreaterThan(g);
    expect(contrastWithWhite(r, g, b)).toBeGreaterThanOrEqual(7);
  });

  it('ignores 4:3 letterbox black bars and extracts the dominant hue bucket instead of muddy grey/brown', async () => {
    const size = 24;
    const pixelData = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        if (y < 4 || y >= 20) {
          // Top and bottom 14%+ letterbox black bars
          pixelData[i] = 0;
          pixelData[i + 1] = 0;
          pixelData[i + 2] = 0;
        } else if (x < 14) {
          // Dominant jewel cobalt blue subject
          pixelData[i] = 26;
          pixelData[i + 1] = 94;
          pixelData[i + 2] = 232;
        } else if (x < 20) {
          // Opposing warm orange accent (would mix to muddy brown if averaged globally)
          pixelData[i] = 224;
          pixelData[i + 1] = 108;
          pixelData[i + 2] = 28;
        } else {
          // Flat grey background
          pixelData[i] = 122;
          pixelData[i + 1] = 124;
          pixelData[i + 2] = 126;
        }
        pixelData[i + 3] = 255;
      }
    }

    const mockCtx = {
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({ data: pixelData })),
    };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = origCreateElement(tagName);
      if (tagName.toLowerCase() === 'canvas') {
        (el as HTMLCanvasElement).getContext = (() => mockCtx) as never;
      }
      return el;
    }) as typeof document.createElement);

    class FakeImage {
      crossOrigin = '';
      decoding = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_val: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', FakeImage);

    const extracted = await extractArtworkRgb('https://i.ytimg.com/vi/test_letterbox/hqdefault.jpg', 'letterbox_seed');
    const [r, g, b] = parseRgb(extracted);
    const [, s, l] = rgbToHsl(r, g, b);

    expect(b).toBeGreaterThan(r);
    expect(b).toBeGreaterThan(g);
    expect(s).toBeGreaterThanOrEqual(0.28);
    expect(s).toBeLessThanOrEqual(0.52);
    expect(l).toBeGreaterThanOrEqual(0.20);
    expect(l).toBeLessThanOrEqual(0.32);
    expect(contrastWithWhite(r, g, b)).toBeGreaterThanOrEqual(7);
  });
});
