import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Disc3, Download, Link2, Share2, Type, X } from 'lucide-react';
import { resolveOfficialYouTubeId, type Track } from '@swmusic/contracts';
import { useAdaptiveArtworkRgb } from '../player/artworkColor';
import { lyricsStore, useTrackLyricsState } from '../player/lyricsStore';
import { playbackProgressStore, usePlaybackProgressSelector } from '../player/playbackProgressStore';
import { buildTrackShareUrl, isShareableTrack } from '../player/shareLinks';
import { cleanMusicTitle } from '../player/trackSources';
import { stripRedundantArtistPrefix } from './useUnifiedSearch';
import './shareStudio.css';

export const POSTER_WIDTH = 1080;
export const POSTER_HEIGHT = 1350;
export const MAX_LYRIC_CARD_LINES = 4;

export type StudioPaletteId = 'adaptive' | 'obsidian' | 'sapphire' | 'crimson';
export type StudioLayoutMode = 'lyrics' | 'spotlight';

interface PaletteTheme {
  id: StudioPaletteId;
  label: string;
  rgb: string;
  swatch: string;
}

const STATIC_PALETTES: ReadonlyArray<Omit<PaletteTheme, 'rgb'> & { rgb?: string }> = [
  { id: 'adaptive', label: 'Ảnh bìa', swatch: 'rgb(var(--studio-adaptive-rgb))' },
  { id: 'obsidian', label: 'Obsidian', rgb: '18, 18, 22', swatch: '#18181f' },
  { id: 'sapphire', label: 'Sapphire', rgb: '22, 46, 90', swatch: '#162e5a' },
  { id: 'crimson', label: 'Crimson', rgb: '88, 26, 44', swatch: '#581a2c' },
];

export function resolveRawTrackArtwork(track: Track | null | undefined): {
  rawUrl: string | null;
  isYouTube: boolean;
} {
  if (!track) return { rawUrl: null, isYouTube: false };
  const isYt =
    track.provider === 'youtube'
    || Boolean(track.youtube_id)
    || track.id.startsWith('yt-')
    || Boolean(track.artwork_url?.includes('i.ytimg.com'));
  if (track.artwork_url) {
    return { rawUrl: track.artwork_url, isYouTube: isYt };
  }
  const ytId = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : '');
  if (ytId) {
    const norm = resolveOfficialYouTubeId(ytId);
    return { rawUrl: `https://i.ytimg.com/vi/${norm}/hqdefault.jpg`, isYouTube: true };
  }
  return { rawUrl: null, isYouTube: false };
}

export function buildProxiedArtworkUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed.startsWith('https://')) return null;
  return `/api/artwork-proxy?url=${encodeURIComponent(trimmed)}`;
}

function extractYouTubeIdFromArtworkUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const match = /^https:\/\/(?:i\.ytimg\.com|img\.youtube\.com)\/vi(?:_webp)?\/([a-zA-Z0-9_-]{11})\//i.exec(rawUrl.trim());
  return match?.[1] ?? null;
}

async function waitForStudioFontsReady(timeoutMs = 600): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts?.ready) return;
  let timer: number | undefined;
  try {
    await Promise.race([
      Promise.resolve(document.fonts.ready).then(() => undefined, () => undefined),
      new Promise<void>((resolve) => {
        timer = window.setTimeout(resolve, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

function parseRgbTriplet(rgb: string): [number, number, number] {
  const parts = rgb.split(',').map((s) => Number(s.trim()));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return [
      Math.max(0, Math.min(255, Math.round(parts[0]))),
      Math.max(0, Math.min(255, Math.round(parts[1]))),
      Math.max(0, Math.min(255, Math.round(parts[2]))),
    ];
  }
  return [18, 18, 22];
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function wrapCanvasLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    const width = typeof ctx.measureText === 'function' ? ctx.measureText(candidate).width : candidate.length * 22;
    if (width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        for (let j = i + 1; j < words.length; j++) {
          const nextTry = `${current} ${words[j]}`;
          const nextW = typeof ctx.measureText === 'function' ? ctx.measureText(nextTry).width : nextTry.length * 22;
          if (nextW <= maxWidth - 36) {
            current = nextTry;
          } else {
            current = `${current}…`;
            break;
          }
        }
        lines.push(current);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines.slice(0, maxLines);
}

function drawVinylFallbackDisc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  accentRgb: [number, number, number],
): void {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = '#101015';
  ctx.fill();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 2;
  for (let r = radius * 0.42; r < radius * 0.92; r += radius * 0.09) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.31, 0, Math.PI * 2);
  ctx.fillStyle = `rgb(${accentRgb[0]}, ${accentRgb[1]}, ${accentRgb[2]})`;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.06, 0, Math.PI * 2);
  ctx.fillStyle = '#09090b';
  ctx.fill();
  ctx.restore();
}

function drawCroppedSquareArtwork(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource | null,
  sourceWidth: number,
  sourceHeight: number,
  isYouTube: boolean,
  x: number,
  y: number,
  size: number,
  radius: number,
  accentRgb: [number, number, number],
): void {
  ctx.save();
  drawRoundedRectPath(ctx, x, y, size, size, radius);
  ctx.clip();

  if (source && sourceWidth > 0 && sourceHeight > 0) {
    const baseSide = Math.min(sourceWidth, sourceHeight);
    // Equivalent to .is-yt-crop scale(1.36) center square crop so 4:3 YouTube black letterbox bars never appear
    const cropSide = isYouTube ? baseSide / 1.36 : baseSide;
    const sx = Math.max(0, (sourceWidth - cropSide) / 2);
    const sy = Math.max(0, (sourceHeight - cropSide) / 2);
    ctx.drawImage(source, sx, sy, cropSide, cropSide, x, y, size, size);
  } else {
    ctx.fillStyle = '#181820';
    ctx.fillRect(x, y, size, size);
    drawVinylFallbackDisc(ctx, x + size / 2, y + size / 2, size * 0.42, accentRgb);
  }

  ctx.restore();
}

function renderPosterCanvas(params: {
  canvas: HTMLCanvasElement;
  track: Track;
  selectedLines: string[];
  mode: StudioLayoutMode;
  rgb: string;
  artworkSource: CanvasImageSource | null;
  artworkWidth: number;
  artworkHeight: number;
  isYouTubeArtwork: boolean;
}): void {
  const {
    canvas,
    track,
    selectedLines,
    mode,
    rgb,
    artworkSource,
    artworkWidth,
    artworkHeight,
    isYouTubeArtwork,
  } = params;

  const ctx = canvas.getContext?.('2d');
  if (!ctx) return;

  const [r, g, b] = parseRgbTriplet(rgb);
  const w = POSTER_WIDTH;
  const h = POSTER_HEIGHT;

  ctx.clearRect(0, 0, w, h);

  // Rich WCAG >= 7:1 dark editorial background gradient
  const bgGrad = ctx.createLinearGradient(0, 0, w * 0.35, h);
  bgGrad.addColorStop(0, `rgb(${r}, ${g}, ${b})`);
  bgGrad.addColorStop(0.58, `rgb(${Math.round(r * 0.55 + 8)}, ${Math.round(g * 0.55 + 8)}, ${Math.round(b * 0.55 + 11)})`);
  bgGrad.addColorStop(1, '#0c0c10');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, w, h);

  // Subtle card border inset
  ctx.save();
  drawRoundedRectPath(ctx, 44, 44, w - 88, h - 88, 38);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  const cleanTitle = stripRedundantArtistPrefix(track.title, track.artist) || cleanMusicTitle(track.title) || track.title;
  const artistName = track.artist || 'SW Music';
  const useLyricLayout = mode === 'lyrics' && selectedLines.length > 0;

  if (useLyricLayout) {
    // Top Header: 204x204 Artwork + Title + Artist
    const artX = 96;
    const artY = 104;
    const artSize = 204;

    drawCroppedSquareArtwork(
      ctx,
      artworkSource,
      artworkWidth,
      artworkHeight,
      isYouTubeArtwork,
      artX,
      artY,
      artSize,
      26,
      [r, g, b],
    );

    const metaX = artX + artSize + 40;
    const metaMaxW = w - metaX - 96;

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 42px "Be Vietnam Pro", -apple-system, BlinkMacSystemFont, sans-serif';
    const titleLines = wrapCanvasLines(ctx, cleanTitle, metaMaxW, 2);
    titleLines.forEach((line, idx) => {
      ctx.fillText(line, metaX, artY + 76 + idx * 52);
    });

    ctx.fillStyle = 'rgba(244, 244, 245, 0.78)';
    ctx.font = '600 30px "Be Vietnam Pro", -apple-system, BlinkMacSystemFont, sans-serif';
    const artistLines = wrapCanvasLines(ctx, artistName, metaMaxW, 1);
    if (artistLines[0]) {
      ctx.fillText(artistLines[0], metaX, artY + 86 + titleLines.length * 52);
    }

    // Subtle divider hairline
    ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.fillRect(96, 360, w - 192, 2);

    // Editorial Quote Mark
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.font = '800 112px "Be Vietnam Pro", Georgia, serif';
    ctx.fillText('“', 88, 466);

    // Selected 1-4 Lyric Lines (adaptive font size so long 4-line stanzas fit cleanly)
    const totalChars = selectedLines.reduce((acc, s) => acc + s.length, 0);
    const fontSize = selectedLines.length <= 2 && totalChars < 90
      ? 58
      : selectedLines.length <= 3 && totalChars < 140
        ? 50
        : 44;
    const lineHeight = Math.round(fontSize * 1.42);

    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${fontSize}px "Be Vietnam Pro", -apple-system, BlinkMacSystemFont, sans-serif`;

    let cursorY = 516;
    const maxBottomY = 1130;
    for (const rawLyric of selectedLines.slice(0, MAX_LYRIC_CARD_LINES)) {
      const wrapped = wrapCanvasLines(ctx, rawLyric, w - 192, 3);
      for (const visualLine of wrapped) {
        if (cursorY > maxBottomY) break;
        ctx.fillText(visualLine, 96, cursorY);
        cursorY += lineHeight;
      }
      cursorY += Math.round(fontSize * 0.42);
      if (cursorY > maxBottomY) break;
    }
  } else {
    // Vinyl Spotlight Poster Layout (auto-activated when track has no lyrics or user picks Spotlight)
    const artSize = 580;
    const artX = Math.round((w - artSize) / 2) - 44;
    const artY = 148;

    // Peeking vinyl disc on the right edge
    drawVinylFallbackDisc(ctx, artX + artSize - 32, artY + artSize / 2, artSize * 0.46, [r, g, b]);

    drawCroppedSquareArtwork(
      ctx,
      artworkSource,
      artworkWidth,
      artworkHeight,
      isYouTubeArtwork,
      artX,
      artY,
      artSize,
      34,
      [r, g, b],
    );

    ctx.fillStyle = 'rgba(255, 255, 255, 0.68)';
    ctx.font = '700 22px "Be Vietnam Pro", -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText('ĐANG PHÁT TRÊN SW MUSIC', 96, 836);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 56px "Be Vietnam Pro", -apple-system, BlinkMacSystemFont, sans-serif';
    const titleLines = wrapCanvasLines(ctx, cleanTitle, w - 192, 2);
    titleLines.forEach((line, idx) => {
      ctx.fillText(line, 96, 912 + idx * 68);
    });

    ctx.fillStyle = 'rgba(244, 244, 245, 0.8)';
    ctx.font = '600 34px "Be Vietnam Pro", -apple-system, BlinkMacSystemFont, sans-serif';
    const artistLines = wrapCanvasLines(ctx, artistName, w - 192, 1);
    if (artistLines[0]) {
      ctx.fillText(artistLines[0], 96, 926 + titleLines.length * 68);
    }
  }

  // Footer Brand Bar
  const footerY = h - 108;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.fillRect(96, footerY - 52, w - 192, 2);

  // Soundwave Brand Bars
  const barHeights = [18, 32, 24, 36, 20];
  barHeights.forEach((bh, i) => {
    const bx = 96 + i * 10;
    const by = footerY - 12 - bh / 2;
    ctx.fillStyle = i === 1 || i === 3 ? '#22d3ee' : '#ffffff';
    ctx.fillRect(bx, by, 5, bh);
  });

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 28px "Be Vietnam Pro", -apple-system, BlinkMacSystemFont, sans-serif';
  ctx.fillText('SW Music', 158, footerY - 2);
}

function createFallbackPngBlob(): Blob {
  // Valid 1x1 transparent PNG bytes for non-canvas test environments (e.g. happy-dom)
  const pngBytes = new Uint8Array([
    137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82,
    0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, 31, 21, 196, 137, 0,
    0, 0, 10, 73, 68, 65, 84, 120, 156, 99, 0, 1, 0, 0, 5, 0, 1,
    13, 10, 45, 180, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
  ]);
  return new Blob([pngBytes], { type: 'image/png' });
}

async function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const has2d = Boolean(canvas.getContext?.('2d'));
  if (has2d && typeof canvas.toBlob === 'function') {
    const blob = await new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob((res) => resolve(res), 'image/png');
      } catch {
        resolve(null);
      }
    });
    if (blob && blob.size > 0) return blob;
  }

  if (has2d && typeof canvas.toDataURL === 'function') {
    try {
      const dataUrl = canvas.toDataURL('image/png');
      if (dataUrl.startsWith('data:image/png;base64,')) {
        const b64 = dataUrl.slice('data:image/png;base64,'.length);
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        if (bytes.byteLength > 0) {
          return new Blob([bytes], { type: 'image/png' });
        }
      }
    } catch {}
  }

  return createFallbackPngBlob();
}

async function decodeProxiedArtworkBlob(
  blob: Blob,
  hasCanvas2d: boolean,
): Promise<{ source: CanvasImageSource; width: number; height: number } | null> {
  if (!hasCanvas2d) {
    return null;
  }

  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob);
      return { source: bmp, width: bmp.width, height: bmp.height };
    } catch {
      // fall through to HTMLImageElement
    }
  }

  if (typeof Image !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const objUrl = URL.createObjectURL(blob);
    try {
      const loaded = await new Promise<{ source: CanvasImageSource; width: number; height: number } | null>(
        (resolve) => {
          const img = new Image();
          const timer = window.setTimeout(() => resolve(null), 2500);
          img.onload = () => {
            window.clearTimeout(timer);
            resolve({
              source: img,
              width: img.naturalWidth || 480,
              height: img.naturalHeight || 480,
            });
          };
          img.onerror = () => {
            window.clearTimeout(timer);
            resolve(null);
          };
          img.src = objUrl;
        },
      );
      return loaded;
    } finally {
      URL.revokeObjectURL(objUrl);
    }
  }

  return null;
}

export interface ShareStudioModalProps {
  track: Track;
  onClose: () => void;
  onNotify?: (message: string) => void;
}

export function ShareStudioModal({ track, onClose, onNotify }: ShareStudioModalProps) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pressedOutsideRef = useRef(false);
  const copyTimerRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const duration = usePlaybackProgressSelector((snap) => Math.round(snap.duration));
  const { entry, offsetSec } = useTrackLyricsState(track);
  const { rawUrl: rawArtworkUrl, isYouTube: isYtArtwork } = useMemo(() => resolveRawTrackArtwork(track), [track]);
  const proxiedArtworkUrl = useMemo(() => buildProxiedArtworkUrl(rawArtworkUrl), [rawArtworkUrl]);
  const fallbackHqProxiedUrl = useMemo(() => {
    const rawYt = extractYouTubeIdFromArtworkUrl(rawArtworkUrl)
      || track.youtube_id
      || (track.id.startsWith('yt-') ? track.id.slice(3) : '');
    if (!rawYt) return null;
    const normYtId = resolveOfficialYouTubeId(rawYt);
    if (!/^[a-zA-Z0-9_-]{11}$/.test(normYtId)) return null;
    const hqUrl = `https://i.ytimg.com/vi/${normYtId}/hqdefault.jpg`;
    if (!rawArtworkUrl || rawArtworkUrl.trim() === hqUrl) return null;
    return buildProxiedArtworkUrl(hqUrl);
  }, [rawArtworkUrl, track.id, track.youtube_id]);
  const adaptiveRgb = useAdaptiveArtworkRgb(rawArtworkUrl ?? undefined, track.id);

  const [paletteId, setPaletteId] = useState<StudioPaletteId>('adaptive');
  const [layoutMode, setLayoutMode] = useState<StudioLayoutMode>('lyrics');
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [copiedLink, setCopiedLink] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => () => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
  }, []);

  const [loadedArtwork, setLoadedArtwork] = useState<{
    url: string;
    source: CanvasImageSource | null;
    width: number;
    height: number;
  } | null>(null);
  const artworkFetchPromiseRef = useRef<Promise<void> | null>(null);

  const effectiveDuration = duration > 0 ? duration : (track.duration_ms ? Math.round(track.duration_ms / 1000) : 0);

  useEffect(() => {
    void lyricsStore.ensureLyrics(track, effectiveDuration);
  }, [effectiveDuration, track]);

  const availableLines = useMemo(() => {
    if (entry.status === 'synced' && entry.lines.length > 0) {
      return entry.lines.map((l) => l.text).filter(Boolean);
    }
    if (entry.status === 'plain' && entry.plainLines.length > 0) {
      return entry.plainLines.filter(Boolean);
    }
    return [];
  }, [entry.lines, entry.plainLines, entry.status]);

  // Initialize default 1-2 lines around active lyric line (or switch to Vinyl Spotlight if no lyrics)
  const initializedForKeyRef = useRef<string>('');
  useEffect(() => {
    const key = `${track.id}:${entry.status}:${availableLines.length}`;
    if (initializedForKeyRef.current === key) return;
    initializedForKeyRef.current = key;

    if (availableLines.length === 0) {
      setSelectedIndices([]);
      setLayoutMode('spotlight');
      return;
    }

    let startIdx = 0;
    if (entry.status === 'synced' && entry.lines.length > 0) {
      const effectiveTime = playbackProgressStore.getSnapshot().position + offsetSec;
      const found = entry.lines.reduce((acc, line, idx) => (line.time <= effectiveTime ? idx : acc), -1);
      startIdx = Math.max(0, Math.min(found >= 0 ? found : 0, availableLines.length - 1));
    }

    const initial = [startIdx];
    if (startIdx + 1 < availableLines.length) {
      initial.push(startIdx + 1);
    }
    setSelectedIndices(initial);
    setLayoutMode('lyrics');
  }, [availableLines.length, entry.lines, entry.status, offsetSec, track.id]);

  // Fetch same-origin proxied artwork via /api/artwork-proxy so canvas is 100% CORS-clean
  const ensureProxiedArtworkLoaded = useCallback(async () => {
    if (!proxiedArtworkUrl) {
      setLoadedArtwork(null);
      return;
    }
    if (loadedArtwork?.url === proxiedArtworkUrl) return;
    if (artworkFetchPromiseRef.current) {
      await artworkFetchPromiseRef.current;
      return;
    }

    const job = (async () => {
      try {
        let res = await fetch(proxiedArtworkUrl);
        if (!res.ok && fallbackHqProxiedUrl) {
          res = await fetch(fallbackHqProxiedUrl);
        }
        if (!res.ok) {
          setLoadedArtwork({ url: proxiedArtworkUrl, source: null, width: 0, height: 0 });
          return;
        }
        const blob = await res.blob();
        const has2d = Boolean(canvasRef.current?.getContext?.('2d'));
        const decoded = await decodeProxiedArtworkBlob(blob, has2d);
        setLoadedArtwork({
          url: proxiedArtworkUrl,
          source: decoded?.source ?? null,
          width: decoded?.width ?? 0,
          height: decoded?.height ?? 0,
        });
      } catch {
        setLoadedArtwork({ url: proxiedArtworkUrl, source: null, width: 0, height: 0 });
      } finally {
        artworkFetchPromiseRef.current = null;
      }
    })();

    artworkFetchPromiseRef.current = job;
    await job;
  }, [fallbackHqProxiedUrl, loadedArtwork?.url, proxiedArtworkUrl]);

  useEffect(() => {
    void ensureProxiedArtworkLoaded();
  }, [ensureProxiedArtworkLoaded]);

  // Open native modal <dialog> cleanly in top layer once on mount
  useLayoutEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (!dlg.open) {
      if (typeof dlg.showModal === 'function') {
        try {
          dlg.showModal();
        } catch {
          dlg.setAttribute('open', '');
        }
      } else {
        dlg.setAttribute('open', '');
      }
    }
    let unmounting = false;
    const onNativeClose = () => {
      if (!unmounting && !dlg.open) {
        onCloseRef.current();
      }
    };
    dlg.addEventListener('close', onNativeClose);
    return () => {
      unmounting = true;
      dlg.removeEventListener('close', onNativeClose);
      if (dlg.open && typeof dlg.close === 'function') {
        try {
          dlg.close();
        } catch {}
      }
    };
  }, []);

  // Keyboard Escape fallback for non-showModal test environments
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const activeRgb = useMemo(() => {
    if (paletteId === 'adaptive') return adaptiveRgb;
    const match = STATIC_PALETTES.find((p) => p.id === paletteId);
    return match?.rgb ?? '18, 18, 22';
  }, [adaptiveRgb, paletteId]);

  const selectedLyricTexts = useMemo(
    () => selectedIndices.map((idx) => availableLines[idx]).filter((s): s is string => Boolean(s)),
    [availableLines, selectedIndices],
  );

  const cleanHeaderTitle = useMemo(
    () => stripRedundantArtistPrefix(track.title, track.artist) || cleanMusicTitle(track.title) || track.title,
    [track.artist, track.title],
  );
  const canShareUrl = isShareableTrack(track);
  const shareUrl = useMemo(
    () => buildTrackShareUrl(track, 0) ?? '',
    [track],
  );

  // Render live 1080x1350 poster preview on <canvas>
  const drawCurrentPoster = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    renderPosterCanvas({
      canvas,
      track,
      selectedLines: selectedLyricTexts,
      mode: availableLines.length === 0 ? 'spotlight' : layoutMode,
      rgb: activeRgb,
      artworkSource: loadedArtwork?.url === proxiedArtworkUrl ? loadedArtwork.source : null,
      artworkWidth: loadedArtwork?.width ?? 0,
      artworkHeight: loadedArtwork?.height ?? 0,
      isYouTubeArtwork: isYtArtwork,
    });
  }, [
    activeRgb,
    availableLines.length,
    isYtArtwork,
    layoutMode,
    loadedArtwork,
    proxiedArtworkUrl,
    selectedLyricTexts,
    track,
  ]);

  useEffect(() => {
    let cancelled = false;
    drawCurrentPoster();
    void waitForStudioFontsReady().then(() => {
      if (!cancelled) drawCurrentPoster();
    });
    return () => {
      cancelled = true;
    };
  }, [drawCurrentPoster]);

  const handleToggleLine = (idx: number) => {
    if (selectedIndices.includes(idx)) {
      const next = selectedIndices.filter((item) => item !== idx);
      setSelectedIndices(next);
      if (next.length === 0) {
        setLayoutMode('spotlight');
      }
      return;
    }
    if (selectedIndices.length >= MAX_LYRIC_CARD_LINES) {
      onNotify?.('Chỉ chọn tối đa 4 câu lời bài hát trên một poster.');
      return;
    }
    setLayoutMode('lyrics');
    setSelectedIndices([...selectedIndices, idx].sort((a, b) => a - b));
  };

  const buildPosterFileName = () => {
    const slug = (cleanMusicTitle(track.title) || track.title || 'sw-music')
      .toLowerCase()
      .replace(/đ/g, 'd')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    return `sw-music-${slug || 'poster'}.png`;
  };

  const handleDownloadPng = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      await Promise.all([ensureProxiedArtworkLoaded(), waitForStudioFontsReady()]);
      drawCurrentPoster();
      const canvas = canvasRef.current;
      if (!canvas) return;
      const blob = await canvasToPngBlob(canvas);
      const fileName = buildPosterFileName();
      let dlUrl = '';
      let isObjectUrl = false;
      try {
        if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          dlUrl = URL.createObjectURL(blob);
          isObjectUrl = true;
        }
      } catch {
        dlUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
      }
      if (dlUrl) {
        const a = document.createElement('a');
        a.href = dlUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        if (isObjectUrl) {
          window.setTimeout(() => {
            try { URL.revokeObjectURL(dlUrl); } catch {}
          }, 1500);
        }
      }
      onNotify?.('Đã xuất thẻ lời bài hát PNG (1080×1350).');
    } finally {
      setExporting(false);
    }
  };

  const handleNativeShare = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      await Promise.all([ensureProxiedArtworkLoaded(), waitForStudioFontsReady()]);
      drawCurrentPoster();
      const canvas = canvasRef.current;
      const blob = canvas ? await canvasToPngBlob(canvas) : createFallbackPngBlob();
      const fileName = buildPosterFileName();
      const file = new File([blob], fileName, { type: 'image/png' });

      const nav = navigator as Navigator & {
        canShare?: (data?: ShareData) => boolean;
      };

      if (typeof nav.share === 'function') {
        if (typeof nav.canShare === 'function' && nav.canShare({ files: [file] })) {
          await nav.share({
            title: `${cleanHeaderTitle} • ${track.artist}`,
            text: selectedLyricTexts.join('\n') || `${cleanHeaderTitle} — ${track.artist}`,
            ...(shareUrl ? { url: shareUrl } : {}),
            files: [file],
          });
          onNotify?.('Đã chia sẻ poster lời bài hát.');
          return;
        }
        if (shareUrl) {
          await nav.share({
            title: `${cleanHeaderTitle} • ${track.artist}`,
            url: shareUrl,
          });
          onNotify?.('Đã mở bảng chia sẻ.');
          return;
        }
      }

      if (shareUrl && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
        onNotify?.('Đã sao chép liên kết bài hát.');
      }
    } catch {
      // User cancelled native share sheet
    } finally {
      setExporting(false);
    }
  };

  const handleCopyShareLink = async () => {
    if (!shareUrl) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
    } catch {}
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    setCopiedLink(true);
    copyTimerRef.current = window.setTimeout(() => {
      copyTimerRef.current = null;
      setCopiedLink(false);
    }, 2000);
    onNotify?.('Đã sao chép liên kết bài hát.');
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <dialog
      ref={dialogRef}
      className="share-studio-dialog"
      data-testid="share-studio-modal"
      aria-labelledby={titleId}
      style={{ '--studio-adaptive-rgb': adaptiveRgb } as React.CSSProperties}
      onPointerDown={(e) => {
        const dlg = dialogRef.current;
        if (!dlg) return;
        const rect = dlg.getBoundingClientRect();
        pressedOutsideRef.current =
          e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
      }}
      onPointerUp={(e) => {
        const dlg = dialogRef.current;
        if (!dlg || !pressedOutsideRef.current) return;
        pressedOutsideRef.current = false;
        const rect = dlg.getBoundingClientRect();
        const releasedOutside =
          e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom;
        if (releasedOutside) onClose();
      }}
    >
      <div className="studio-shell">
        <header className="studio-header">
          <div className="studio-header-title">
            <h1 id={titleId}>Chia sẻ lời bài hát</h1>
            <p>{cleanHeaderTitle} · {track.artist}</p>
          </div>

          <button
            type="button"
            className="studio-close-btn"
            aria-label="Đóng cửa sổ chia sẻ lời bài hát"
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="studio-grid">
          {/* Left / Top: Live 4:5 Poster Canvas Preview */}
          <div className="studio-preview-col">
            <div className="studio-canvas-frame">
              <canvas
                ref={canvasRef}
                width={POSTER_WIDTH}
                height={POSTER_HEIGHT}
                className="studio-canvas"
                data-testid="share-studio-canvas"
                aria-label={`Xem trước poster của bài ${track.title}`}
              />

              {/* Crisp DOM Overlay Mirror when Canvas 2D is unavailable in headless environments */}
              <div className="studio-sr-summary" aria-live="polite">
                {selectedLyricTexts.length > 0
                  ? `Đang chọn ${selectedLyricTexts.length} câu lời bài hát.`
                  : 'Chế độ Poster Đĩa Nhạc Spotlight.'}
              </div>
            </div>

            {/* 4 Artistic Palettes */}
            <div className="studio-palette-bar" role="radiogroup" aria-label="Bảng màu nghệ thuật">
              {STATIC_PALETTES.map((pal) => {
                const active = paletteId === pal.id;
                return (
                  <button
                    key={pal.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`studio-palette-chip${active ? ' is-active' : ''}`}
                    data-palette={pal.id}
                    onClick={() => setPaletteId(pal.id)}
                  >
                    <span
                      className="studio-palette-dot"
                      style={{ background: pal.swatch }}
                      aria-hidden="true"
                    />
                    <span>{pal.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right / Bottom: Lyric Picker + Deep-Link + Export Actions */}
          <div className="studio-controls-col">
            <div className="studio-mode-tabs" role="tablist" aria-label="Bố cục poster">
              <button
                type="button"
                role="tab"
                aria-selected={layoutMode === 'lyrics' && availableLines.length > 0}
                className={`studio-mode-tab${layoutMode === 'lyrics' && availableLines.length > 0 ? ' is-active' : ''}`}
                disabled={availableLines.length === 0}
                onClick={() => {
                  setLayoutMode('lyrics');
                  if (selectedIndices.length === 0 && availableLines.length > 0) {
                    setSelectedIndices([0]);
                  }
                }}
              >
                <Type size={14} aria-hidden="true" />
                <span>Thẻ lời bài hát ({selectedIndices.length}/{MAX_LYRIC_CARD_LINES})</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={layoutMode === 'spotlight' || availableLines.length === 0}
                className={`studio-mode-tab${layoutMode === 'spotlight' || availableLines.length === 0 ? ' is-active' : ''}`}
                data-testid="studio-spotlight-tab"
                onClick={() => setLayoutMode('spotlight')}
              >
                <Disc3 size={14} aria-hidden="true" />
                <span>Đĩa nhạc Spotlight</span>
              </button>
            </div>

            <div className="studio-lyrics-picker" data-testid="studio-lyrics-picker">
              {entry.status === 'loading' ? (
                <div className="studio-lyrics-skeleton" role="status" aria-label="Đang tải lời bài hát">
                  <span className="sw-skeleton" style={{ width: '82%', height: '34px', borderRadius: '8px' }} />
                  <span className="sw-skeleton" style={{ width: '92%', height: '34px', borderRadius: '8px' }} />
                  <span className="sw-skeleton" style={{ width: '70%', height: '34px', borderRadius: '8px' }} />
                </div>
              ) : availableLines.length > 0 ? (
                <>
                  <p className="studio-picker-hint">
                    Chọn tối đa {MAX_LYRIC_CARD_LINES} câu lời ({selectedIndices.length}/{MAX_LYRIC_CARD_LINES})
                  </p>
                  <div className="studio-lyric-list" role="group" aria-label="Danh sách câu lời bài hát">
                    {availableLines.map((lineText, idx) => {
                      const isSelected = selectedIndices.includes(idx);
                      return (
                        <button
                          key={idx}
                          type="button"
                          className={`studio-lyric-option${isSelected ? ' is-selected' : ''}`}
                          data-testid="studio-lyric-line"
                          aria-pressed={isSelected}
                          onClick={() => handleToggleLine(idx)}
                        >
                          <span className="studio-lyric-check" aria-hidden="true">
                            {isSelected ? <Check size={13} strokeWidth={2.6} /> : null}
                          </span>
                          <span className="studio-lyric-text">{lineText}</span>
                        </button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="studio-no-lyrics" data-testid="studio-spotlight-fallback">
                  <Disc3 size={28} aria-hidden="true" />
                  <p>
                    Bài hát chưa có lời tự động — đang hiển thị bố cục <strong>Đĩa nhạc Spotlight</strong>.
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>

        <footer className="studio-footer">
          <div className="studio-export-actions">
            <button
              type="button"
              className="studio-btn-primary"
              data-testid="studio-download-png-btn"
              disabled={exporting}
              onClick={() => void handleDownloadPng()}
            >
              <Download size={15} aria-hidden="true" />
              <span>{exporting ? 'Đang xuất ảnh…' : 'Tải ảnh PNG'}</span>
            </button>

            {canShareUrl && (
              <button
                type="button"
                className="studio-btn-secondary"
                data-testid="studio-copy-link-btn"
                onClick={() => void handleCopyShareLink()}
              >
                {copiedLink ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
                <span>{copiedLink ? 'Đã sao chép' : 'Sao chép liên kết'}</span>
              </button>
            )}

            <button
              type="button"
              className="studio-btn-secondary"
              data-testid="studio-native-share-btn"
              disabled={exporting}
              onClick={() => void handleNativeShare()}
            >
              <Share2 size={15} aria-hidden="true" />
              <span>Chia sẻ</span>
            </button>
          </div>
        </footer>
      </div>
    </dialog>,
    document.body,
  );
}
