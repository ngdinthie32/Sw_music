import { useEffect, useState } from 'react';

// 8 curated Obsidian-dark fallback tones (indigo, slate blue, deep teal, plum, burgundy, forest, violet, steel)
// All sit within HSL saturation 28%–52%, lightness 20%–32% with WCAG >= 7:1 contrast against #ffffff.
export const OBSIDIAN_ARTWORK_PALETTE: readonly string[] = [
  '47, 52, 92',   // indigo   (S 32%, L 27%)
  '41, 66, 94',   // slate    (S 39%, L 26%)
  '33, 79, 82',   // teal     (S 43%, L 23%)
  '74, 48, 88',   // plum     (S 29%, L 27%)
  '92, 44, 58',   // burgundy (S 35%, L 27%)
  '38, 76, 58',   // forest   (S 33%, L 22%)
  '64, 42, 102',  // violet   (S 42%, L 28%)
  '46, 66, 90',   // steel    (S 32%, L 27%)
];

const artworkRgbCache = new Map<string, string>();
const inFlightRequests = new Map<string, Promise<string>>();

export function clearArtworkColorCache(): void {
  artworkRgbCache.clear();
  inFlightRequests.clear();
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hueToChannel(p: number, q: number, t: number): number {
  let x = t;
  if (x < 0) x += 1;
  if (x > 1) x -= 1;
  if (x < 1 / 6) return p + (q - p) * 6 * x;
  if (x < 1 / 2) return q;
  if (x < 2 / 3) return p + (q - p) * (2 / 3 - x) * 6;
  return p;
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hueToChannel(p, q, h + 1 / 3) * 255),
    Math.round(hueToChannel(p, q, h) * 255),
    Math.round(hueToChannel(p, q, h - 1 / 3) * 255),
  ];
}

function channelLuminance(c: number): number {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * channelLuminance(r) + 0.7152 * channelLuminance(g) + 0.0722 * channelLuminance(b);
}

/** Clamps any RGB sample into the Obsidian Dark band (HSL S 28%–52%, L 20%–32%, WCAG >= 7:1 vs #fff). */
export function clampObsidianRgb(r: number, g: number, b: number): string {
  const [h, rawS, rawL] = rgbToHsl(
    Math.max(0, Math.min(255, r)),
    Math.max(0, Math.min(255, g)),
    Math.max(0, Math.min(255, b)),
  );
  const boostedS = rawS >= 0.22 ? 0.35 + (Math.min(1, rawS) - 0.22) * (0.15 / 0.78) : rawS;
  const s = Math.min(0.50, Math.max(0.30, boostedS));
  let l = Math.min(0.31, Math.max(0.23, rawL));
  let [cr, cg, cb] = hslToRgb(h, s, l);
  while (l > 0.205 && relativeLuminance(cr, cg, cb) > 0.095) {
    l = Math.max(0.205, l - 0.01);
    [cr, cg, cb] = hslToRgb(h, s, l);
  }
  return `${cr}, ${cg}, ${cb}`;
}

export function getDeterministicArtworkRgb(seed: string): string {
  const input = (seed || 'sw-music').trim() || 'sw-music';
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return OBSIDIAN_ARTWORK_PALETTE[(hash >>> 0) % OBSIDIAN_ARTWORK_PALETTE.length];
}

function sampleImageCanvas(img: HTMLImageElement): string | null {
  try {
    const size = 24;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || typeof ctx.drawImage !== 'function' || typeof ctx.getImageData !== 'function') {
      return null;
    }
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);
    const marginY = Math.ceil(size * 0.14);
    const buckets = Array.from({ length: 12 }, () => ({ r: 0, g: 0, b: 0, w: 0 }));

    for (let y = marginY; y < size - marginY; y++) {
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        if (data[i + 3] < 128) continue;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const spread = max - min;
        if (max < 28 || min > 232 || spread < 14) continue;
        const [h, s] = rgbToHsl(r, g, b);
        if (s < 0.08) continue;
        const weight = (spread / 255) * (0.35 + s);
        const bucket = buckets[Math.floor(h * 12) % 12];
        bucket.r += r * weight;
        bucket.g += g * weight;
        bucket.b += b * weight;
        bucket.w += weight;
      }
    }

    let best = buckets[0];
    for (let k = 1; k < 12; k++) {
      if (buckets[k].w > best.w) best = buckets[k];
    }
    if (best.w <= 0) return null;
    return clampObsidianRgb(best.r / best.w, best.g / best.w, best.b / best.w);
  } catch {
    return null;
  }
}

export function extractArtworkRgb(imageUrl?: string, fallbackSeed?: string): Promise<string> {
  const url = imageUrl?.trim() ?? '';
  const fallback = getDeterministicArtworkRgb(fallbackSeed || url);
  if (!url) return Promise.resolve(fallback);

  const cached = artworkRgbCache.get(url);
  if (cached) return Promise.resolve(cached);

  const pending = inFlightRequests.get(url);
  if (pending) return pending;

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    artworkRgbCache.set(url, fallback);
    return Promise.resolve(fallback);
  }

  let hasCanvas2d = false;
  try {
    const probe = document.createElement('canvas');
    const ctx = probe.getContext?.('2d');
    hasCanvas2d = Boolean(ctx && typeof ctx.getImageData === 'function');
  } catch {
    hasCanvas2d = false;
  }
  if (!hasCanvas2d) {
    artworkRgbCache.set(url, fallback);
    return Promise.resolve(fallback);
  }

  const promise = new Promise<string>((resolve) => {
    let settled = false;
    const finish = (rgb: string) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      artworkRgbCache.set(url, rgb);
      inFlightRequests.delete(url);
      resolve(rgb);
    };

    const timer = window.setTimeout(() => finish(fallback), 3000);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => finish(sampleImageCanvas(img) ?? fallback);
    img.onerror = () => finish(fallback);
    img.src = url;
  });

  inFlightRequests.set(url, promise);
  return promise;
}

export function useAdaptiveArtworkRgb(imageUrl?: string, fallbackSeed?: string): string {
  const url = imageUrl?.trim() ?? '';
  const initialRgb = (url && artworkRgbCache.get(url)) || getDeterministicArtworkRgb(fallbackSeed || url);
  const [rgb, setRgb] = useState<string>(initialRgb);

  useEffect(() => {
    const immediate = (url && artworkRgbCache.get(url)) || getDeterministicArtworkRgb(fallbackSeed || url);
    setRgb(immediate);
    if (!url || artworkRgbCache.has(url)) return;
    let active = true;
    void extractArtworkRgb(url, fallbackSeed).then((resolved) => {
      if (active) setRgb(resolved);
    });
    return () => {
      active = false;
    };
  }, [url, fallbackSeed]);

  return rgb;
}
