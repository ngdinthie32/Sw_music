import { useSyncExternalStore } from 'react';
import type { Track } from '@swmusic/contracts';
import { parseLrc } from '../lyrics/lrc';
import type { LyricLine } from '../lyrics/sampleLyrics';
import { getPlaybackProfile } from '../config/playbackProfile';

export type LyricsTrackInput = Pick<Track, 'id' | 'title' | 'artist'> & {
  album?: string;
  duration_ms?: number;
  lyricLines?: LyricLine[];
  localFile?: File;
};

export type LyricsStatus =
  | 'idle'
  | 'loading'
  | 'synced'
  | 'plain'
  | 'instrumental'
  | 'not-found'
  | 'error';

export type LyricsSource = 'Tệp LRC' | 'LRCLIB' | null;

export interface LyricsEntry {
  status: LyricsStatus;
  source: LyricsSource;
  lines: LyricLine[];
  plainLines: string[];
  errorMessage?: string;
  matchedQuery?: string;
  matchedDurationSec?: number;
  fetchedWithoutDuration?: boolean;
}

interface LrclibRecord {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
}

export const LYRICS_OFFSET_STORAGE_KEY = 'sw_lyrics_offset_v1';
const LYRICS_SESSION_CACHE_KEY = 'sw_lyrics_cache_v1';
const MAX_SESSION_CACHE_ENTRIES = 60;
const MAX_MEMORY_CACHE_ENTRIES = 200;
const ERROR_CACHE_TTL_MS = 20_000;
const MIN_OFFSET_SEC = -15;
const MAX_OFFSET_SEC = 15;
const REQUEST_TIMEOUT_MS = 7000;

export type LyricsOffsetTarget = string | LyricsTrackInput | null | undefined;

const IDLE_ENTRY: LyricsEntry = {
  status: 'idle',
  source: null,
  lines: [],
  plainLines: [],
};

const LOADING_ENTRY: LyricsEntry = {
  status: 'loading',
  source: null,
  lines: [],
  plainLines: [],
};

const memoryCache = new Map<string, LyricsEntry>();
const errorExpiresAtMap = new Map<string, number>();
const trackIdIdentityMap = new Map<string, string>();
const inFlightRequests = new Map<string, { controller: AbortController; promise: Promise<LyricsEntry> }>();
const durationRefetchedTrackIds = new Set<string>();
const listeners = new Set<() => void>();
let activeAutoRequest: { trackKey: string; controller: AbortController } | null = null;
let revision = 0;
let retryAfterTs = 0;
let offsetCache: Record<string, number> | null = null;
let lyricsAuthenticated = false;

function isRemoteLyricsLocked(): boolean {
  return getPlaybackProfile().requireAuthForPlayback && !lyricsAuthenticated;
}

function notifyListeners(): void {
  revision += 1;
  listeners.forEach((listener) => listener());
}

/** Remove MV/Video/Audio/Mở Rộng suffixes and optionally edition tags like (TV) / (Taylor's Version). */
export function cleanLyricsTitle(rawTitle: string, stripEdition = false): string {
  if (!rawTitle) return '';
  let cleaned = rawTitle
    .replace(
      /\s*[\(\[](?:official\s*(?:music\s*)?(?:video|audio|lyric(?:s)?\s*video|mv|visualizer)|mv|lyric(?:s)?\s*video|lyrics?|audio(?:\s*official)?|video\s*official|mở\s*rộng|extended(?:\s*(?:mix|version))?|visualizer|hd|4k|1080p|live(?:\s*version|\s*performance)?|prod\.?[^()[\]]+)[\)\]]/gi,
      '',
    )
    .replace(/\s*\|\s*(?:official\s*(?:music\s*)?(?:video|audio|mv)|mv|lyric(?:s)?\s*video|lyrics|audio|top\s*\d+|billboard.*).*$/gi, '')
    .replace(/\s*[-–—]\s*(?:official\s*(?:music\s*)?(?:video|audio|mv)|lyric(?:s)?\s*video|audio|mv)\s*$/gi, '')
    .replace(/\s*\(\d{1,2}\/\d{1,2}\/\d{2,4}\)/g, '');

  if (stripEdition) {
    cleaned = cleaned
      .replace(
        /\s*[\(\[](?:tv|taylor['’]?s\s*version|deluxe(?:\s*edition)?|remaster(?:ed)?(?:\s*\d{4})?|acoustic(?:\s*version)?|sped\s*up|speed\s*up|slowed(?:\s*(?:\+|&|and)\s*reverb)?|instrumental|bonus\s*track|explicit|clean|radio\s*edit|feat\.?[^()[\]]+|ft\.?[^()[\]]+)[\)\]]/gi,
        '',
      )
      .replace(/\s+(?:ft\.?|feat\.?|featuring)\s+[^-–—()[\]]+$/gi, '');
  }

  return cleaned.replace(/\s{2,}/g, ' ').trim();
}

/** Extract primary artist before ft./feat./,/&/x collaboration markers. */
export function extractPrimaryArtist(rawArtist?: string): string {
  if (!rawArtist) return '';
  const trimmed = rawArtist.trim();
  if (!trimmed || /^(?:youtube|nhạc trên máy|nghệ sĩ không rõ|unknown artist)$/i.test(trimmed)) {
    return '';
  }
  const primary = trimmed.split(/\s+(?:ft\.?|feat\.?|featuring|x|×|&)\s+|\s*[,/&]\s*/i)[0]?.trim() ?? '';
  if (!primary || /^(?:youtube|nhạc trên máy|nghệ sĩ không rõ|unknown artist)$/i.test(primary)) {
    return '';
  }
  return primary;
}

export function normalizeLyricsToken(value: string): string {
  if (!value) return '';
  return value
    .toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function buildLyricsIdentityKey(track: Pick<LyricsTrackInput, 'title' | 'artist'>): string | null {
  const normTitle = normalizeLyricsToken(cleanLyricsTitle(track.title, true));
  if (!normTitle) return null;
  const normArtist = normalizeLyricsToken(extractPrimaryArtist(track.artist));
  return `${normTitle}::${normArtist}`;
}

function readSessionCacheMap(): Record<string, LyricsEntry> {
  try {
    const raw = window.sessionStorage.getItem(LYRICS_SESSION_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, LyricsEntry>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSessionCacheEntry(keys: string[], entry: LyricsEntry): void {
  if (entry.status !== 'synced' && entry.status !== 'plain' && entry.status !== 'instrumental') {
    return;
  }
  try {
    const store = readSessionCacheMap();
    for (const key of keys) {
      if (!key) continue;
      delete store[key];
      store[key] = entry;
    }
    const entries = Object.entries(store);
    const trimmed = entries.length > MAX_SESSION_CACHE_ENTRIES
      ? Object.fromEntries(entries.slice(entries.length - MAX_SESSION_CACHE_ENTRIES))
      : store;
    window.sessionStorage.setItem(LYRICS_SESSION_CACHE_KEY, JSON.stringify(trimmed));
  } catch {
    // sessionStorage unavailable or full
  }
}

function cacheKeysForTrack(track: LyricsTrackInput): string[] {
  const keys = [track.id];
  const identityKey = buildLyricsIdentityKey(track);
  if (identityKey && identityKey !== track.id) {
    keys.push(identityKey);
    if (track.id) {
      trackIdIdentityMap.set(track.id, identityKey);
    }
  }
  return keys;
}

function setMemoryCacheLru(key: string, entry: LyricsEntry, errorTtlMs = ERROR_CACHE_TTL_MS): void {
  if (!key) return;
  if (!memoryCache.has(key) && memoryCache.size >= MAX_MEMORY_CACHE_ENTRIES) {
    const oldestKey = memoryCache.keys().next().value;
    if (oldestKey !== undefined) {
      memoryCache.delete(oldestKey);
      errorExpiresAtMap.delete(oldestKey);
    }
  }
  memoryCache.delete(key);
  memoryCache.set(key, entry);
  if (entry.status === 'error') {
    errorExpiresAtMap.set(key, Date.now() + errorTtlMs);
  } else {
    errorExpiresAtMap.delete(key);
  }
}

function readCachedEntry(track: LyricsTrackInput): LyricsEntry | null {
  const keys = cacheKeysForTrack(track);
  const now = Date.now();
  for (const key of keys) {
    const hit = memoryCache.get(key);
    if (!hit) continue;
    if (hit.status === 'error') {
      const expiresAt = errorExpiresAtMap.get(key) ?? 0;
      if (now >= expiresAt) {
        memoryCache.delete(key);
        errorExpiresAtMap.delete(key);
        continue;
      }
    }
    memoryCache.delete(key);
    memoryCache.set(key, hit);
    return hit;
  }
  const sessionStore = readSessionCacheMap();
  for (const key of keys) {
    const hit = sessionStore[key];
    if (hit && (hit.status === 'synced' || hit.status === 'plain' || hit.status === 'instrumental')) {
      for (const alias of keys) setMemoryCacheLru(alias, hit);
      return hit;
    }
  }
  return null;
}

function saveCachedEntry(track: LyricsTrackInput, entry: LyricsEntry): void {
  const keys = cacheKeysForTrack(track);
  for (const key of keys) {
    setMemoryCacheLru(key, entry);
  }
  writeSessionCacheEntry(keys, entry);
}

function readOffsets(): Record<string, number> {
  if (offsetCache) return offsetCache;
  try {
    const raw = window.localStorage.getItem(LYRICS_OFFSET_STORAGE_KEY);
    if (!raw) {
      offsetCache = {};
      return offsetCache;
    }
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const sanitized: Record<string, number> = {};
    if (parsed && typeof parsed === 'object') {
      for (const [key, val] of Object.entries(parsed)) {
        if (typeof val === 'number' && Number.isFinite(val)) {
          sanitized[key] = clampOffset(val);
        }
      }
    }
    offsetCache = sanitized;
    return offsetCache;
  } catch {
    offsetCache = {};
    return offsetCache;
  }
}

function clampOffset(seconds: number): number {
  if (!Number.isFinite(seconds)) return 0;
  const rounded = Math.round(seconds * 2) / 2;
  const clamped = Math.max(MIN_OFFSET_SEC, Math.min(MAX_OFFSET_SEC, rounded));
  return Object.is(clamped, -0) ? 0 : clamped;
}

function resolveOffsetKeys(target: LyricsOffsetTarget): { primaryKey: string; identityKey: string | null } | null {
  if (!target) return null;
  if (typeof target === 'string') {
    const trimmed = target.trim();
    if (!trimmed) return null;
    return {
      primaryKey: trimmed,
      identityKey: trackIdIdentityMap.get(trimmed) ?? null,
    };
  }
  const primaryId = typeof target.id === 'string' ? target.id.trim() : '';
  const identityKey = buildLyricsIdentityKey(target);
  if (primaryId && identityKey && identityKey !== primaryId) {
    trackIdIdentityMap.set(primaryId, identityKey);
  }
  const primaryKey = primaryId || identityKey || '';
  if (!primaryKey) return null;
  return {
    primaryKey,
    identityKey: identityKey && identityKey !== primaryKey ? identityKey : null,
  };
}

function persistOffset(target: LyricsOffsetTarget, value: number): void {
  const keys = resolveOffsetKeys(target);
  if (!keys) return;
  const map = { ...readOffsets() };
  if (keys.identityKey) {
    delete map[keys.primaryKey];
    for (const [trackedId, idKey] of trackIdIdentityMap.entries()) {
      if (idKey === keys.identityKey) {
        delete map[trackedId];
      }
    }
    if (value === 0) {
      delete map[keys.identityKey];
    } else {
      map[keys.identityKey] = value;
    }
  } else if (value === 0) {
    delete map[keys.primaryKey];
  } else {
    map[keys.primaryKey] = value;
  }
  offsetCache = map;
  try {
    window.localStorage.setItem(LYRICS_OFFSET_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // localStorage unavailable
  }
}

export function findActiveLyricIndex(
  lines: readonly LyricLine[],
  effectiveTime: number,
  prevIndexHint = -1,
): number {
  const len = lines.length;
  if (len === 0 || effectiveTime < lines[0]!.time) {
    return -1;
  }
  if (prevIndexHint >= 0 && prevIndexHint < len) {
    if (
      lines[prevIndexHint]!.time <= effectiveTime
      && (prevIndexHint + 1 >= len || lines[prevIndexHint + 1]!.time > effectiveTime)
    ) {
      return prevIndexHint;
    }
    const nextIdx = prevIndexHint + 1;
    if (
      nextIdx < len
      && lines[nextIdx]!.time <= effectiveTime
      && (nextIdx + 1 >= len || lines[nextIdx + 1]!.time > effectiveTime)
    ) {
      return nextIdx;
    }
  }
  let lo = 0;
  let hi = len - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (lines[mid]!.time <= effectiveTime) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return ans;
}

function splitPlainLyrics(raw?: string | null): string[] {
  if (!raw || typeof raw !== 'string') return [];
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function recordToEntry(record: LrclibRecord, matchedQuery?: string): LyricsEntry | null {
  const matchedDurationSec =
    typeof record.duration === 'number' && Number.isFinite(record.duration) && record.duration > 0
      ? record.duration
      : undefined;
  const durMeta = matchedDurationSec !== undefined ? { matchedDurationSec } : {};

  if (record.instrumental) {
    return {
      status: 'instrumental',
      source: 'LRCLIB',
      lines: [],
      plainLines: [],
      matchedQuery,
      ...durMeta,
    };
  }
  if (typeof record.syncedLyrics === 'string' && record.syncedLyrics.trim()) {
    const lines = parseLrc(record.syncedLyrics);
    if (lines.length > 0) {
      return {
        status: 'synced',
        source: 'LRCLIB',
        lines,
        plainLines: [],
        matchedQuery,
        ...durMeta,
      };
    }
  }
  const plainLines = splitPlainLyrics(record.plainLyrics);
  if (plainLines.length > 0) {
    return {
      status: 'plain',
      source: 'LRCLIB',
      lines: [],
      plainLines,
      matchedQuery,
      ...durMeta,
    };
  }
  return null;
}

function tokenOverlapScore(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.7;
  const wordsA = new Set(a.split(' ').filter(Boolean));
  const wordsB = new Set(b.split(' ').filter(Boolean));
  if (wordsA.size === 0 || wordsB.size === 0) return 0;
  let shared = 0;
  for (const w of wordsA) {
    if (wordsB.has(w)) shared += 1;
  }
  return shared / Math.max(wordsA.size, wordsB.size);
}

export function scoreLrclibCandidate(
  record: LrclibRecord,
  cleanTitle: string,
  primaryArtist: string,
  durationSec: number,
  isManualQuery = false,
): { entry: LyricsEntry; score: number } | null {
  const entry = recordToEntry(record);
  if (!entry) return null;

  let score = entry.status === 'synced' ? 100 : entry.status === 'plain' ? 35 : 15;

  const targetTitle = normalizeLyricsToken(cleanTitle);
  const recTitle = normalizeLyricsToken(cleanLyricsTitle(record.trackName ?? '', true));
  const titleSim = tokenOverlapScore(targetTitle, recTitle);

  if (titleSim === 1) score += 60;
  else if (titleSim >= 0.7) score += 35;
  else if (titleSim > 0) score += Math.round(titleSim * 25);
  else if (!isManualQuery) score -= 45;

  if (primaryArtist) {
    const targetArtist = normalizeLyricsToken(primaryArtist);
    const recArtist = normalizeLyricsToken(extractPrimaryArtist(record.artistName ?? ''));
    const recArtistFull = normalizeLyricsToken(record.artistName ?? '');
    if (targetArtist && (recArtist === targetArtist || recArtistFull === targetArtist)) {
      score += 45;
    } else if (targetArtist && (recArtistFull.includes(targetArtist) || targetArtist.includes(recArtist))) {
      score += 25;
    } else if (!isManualQuery) {
      score -= 20;
    }
  }

  if (durationSec > 0 && typeof record.duration === 'number' && Number.isFinite(record.duration) && record.duration > 0) {
    const diff = Math.abs(record.duration - durationSec);
    if (diff <= 2.5) score += 55;
    else if (diff <= 6) score += 35;
    else if (diff > 50) score -= 55;
    else if (diff > 20) score -= 25;
  }

  return { entry, score };
}

function buildCombinedSignal(signal: AbortSignal): AbortSignal {
  if (typeof AbortSignal.any === 'function' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
  }
  return signal;
}

async function fetchJsonWithRateLimit<T>(url: URL, signal: AbortSignal): Promise<{ status: number; data: T | null }> {
  if (Date.now() < retryAfterTs) {
    throw new Error('LRCLIB đang giới hạn yêu cầu. Hãy thử lại sau.');
  }
  const response = await fetch(url.toString(), { signal: buildCombinedSignal(signal) });
  if (response.status === 404) {
    return { status: 404, data: null };
  }
  if (response.status === 429) {
    const seconds = Number(response.headers.get('Retry-After') ?? 60);
    retryAfterTs = Date.now() + (Number.isFinite(seconds) && seconds > 0 ? seconds : 60) * 1000;
    throw new Error('LRCLIB đang giới hạn yêu cầu. Hãy thử lại sau.');
  }
  if (!response.ok) {
    throw new Error('Không thể kết nối tới LRCLIB');
  }
  const data = (await response.json()) as T;
  return { status: response.status, data };
}

async function runTwoStepLrclibFetch(
  track: LyricsTrackInput,
  durationSec: number,
  signal: AbortSignal,
  customQuery?: string,
): Promise<LyricsEntry> {
  const trimmedCustom = customQuery?.trim();
  const baseTitle = cleanLyricsTitle(track.title, false);
  const fallbackTitle = cleanLyricsTitle(track.title, true);
  const primaryArtist = extractPrimaryArtist(track.artist);
  const fetchedWithoutDuration = !(durationSec > 0);
  const withDurationFlag = (entry: LyricsEntry): LyricsEntry => ({
    ...entry,
    fetchedWithoutDuration,
  });

  if (!trimmedCustom) {
    // Step 1: /api/get when we have both track_name and primary artist
    if (baseTitle && primaryArtist) {
      const getUrl = new URL('https://lrclib.net/api/get');
      getUrl.searchParams.set('track_name', baseTitle);
      getUrl.searchParams.set('artist_name', primaryArtist);
      if (track.album?.trim()) {
        getUrl.searchParams.set('album_name', track.album.trim());
      }
      if (durationSec > 0) {
        getUrl.searchParams.set('duration', String(Math.round(durationSec)));
      }
      const res = await fetchJsonWithRateLimit<LrclibRecord>(getUrl, signal);
      if (res.data) {
        const recDuration =
          typeof res.data.duration === 'number' && Number.isFinite(res.data.duration) && res.data.duration > 0
            ? res.data.duration
            : 0;
        const step1Diff = durationSec > 0 && recDuration > 0
          ? Math.abs(recDuration - durationSec)
          : 0;
        const durOk =
          durationSec <= 0
          || recDuration <= 0
          || step1Diff <= 60;
        const parsed = durOk ? recordToEntry(res.data, `${baseTitle} — ${primaryArtist}`) : null;

        if (parsed && parsed.status === 'synced') {
          if (durationSec <= 0 || (recDuration > 0 && step1Diff <= 4)) {
            return withDurationFlag(parsed);
          }
          // Step 1 synced result deviates > 4s from actual durationSec: try Step 2 search for a closer synced match
          const searchQuery = `${fallbackTitle || baseTitle} ${primaryArtist}`.trim();
          const searchEntry = await trySearchCandidates(
            searchQuery,
            fallbackTitle || baseTitle,
            primaryArtist,
            durationSec,
            signal,
            false,
          );
          if (searchEntry && searchEntry.status === 'synced') {
            const searchDur = searchEntry.matchedDurationSec ?? 0;
            const searchDiff = searchDur > 0 ? Math.abs(searchDur - durationSec) : Number.POSITIVE_INFINITY;
            if (recDuration <= 0 || searchDiff < step1Diff) {
              return withDurationFlag(searchEntry);
            }
          }
          return withDurationFlag(parsed);
        }

        // If step 1 only returned plain lyrics, still try step 2 search to check if synced lyrics exist
        if (parsed && parsed.status === 'plain') {
          const searchQuery = `${fallbackTitle || baseTitle} ${primaryArtist}`.trim();
          const searchEntry = await trySearchCandidates(
            searchQuery,
            fallbackTitle || baseTitle,
            primaryArtist,
            durationSec,
            signal,
            false,
          );
          if (searchEntry && searchEntry.status === 'synced') return withDurationFlag(searchEntry);
          return withDurationFlag(parsed);
        }
        if (parsed) return withDurationFlag(parsed);
      }
    }
  }

  // Step 2: /api/search fallback (or manual custom query)
  const searchQuery = trimmedCustom || `${fallbackTitle || baseTitle} ${primaryArtist}`.trim();
  if (!searchQuery) {
    return { status: 'not-found', source: null, lines: [], plainLines: [], fetchedWithoutDuration };
  }

  const matched = await trySearchCandidates(
    searchQuery,
    trimmedCustom || fallbackTitle || baseTitle,
    trimmedCustom ? '' : primaryArtist,
    durationSec,
    signal,
    Boolean(trimmedCustom),
  );
  if (matched) return withDurationFlag(matched);

  return {
    status: 'not-found',
    source: null,
    lines: [],
    plainLines: [],
    matchedQuery: searchQuery,
    fetchedWithoutDuration,
  };
}

async function trySearchCandidates(
  query: string,
  titleForScore: string,
  artistForScore: string,
  durationSec: number,
  signal: AbortSignal,
  isManualQuery: boolean,
): Promise<LyricsEntry | null> {
  const searchUrl = new URL('https://lrclib.net/api/search');
  searchUrl.searchParams.set('q', query);
  const res = await fetchJsonWithRateLimit<LrclibRecord[]>(searchUrl, signal);
  const records = Array.isArray(res.data) ? res.data : [];
  if (records.length === 0) return null;

  let best: { entry: LyricsEntry; score: number } | null = null;
  for (const record of records) {
    const scored = scoreLrclibCandidate(record, titleForScore, artistForScore, durationSec, isManualQuery);
    if (!scored) continue;
    if (!best || scored.score > best.score) {
      best = scored;
    }
  }

  if (!best) return null;
  if (!isManualQuery && best.score <= 0) return null;
  return { ...best.entry, matchedQuery: query };
}

export const lyricsStore = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  getRevision(): number {
    return revision;
  },

  setAuthenticated(isAuthenticated: boolean, notify = true): void {
    const changed = lyricsAuthenticated !== isAuthenticated;
    lyricsAuthenticated = isAuthenticated;
    if (!isAuthenticated && getPlaybackProfile().requireAuthForPlayback && activeAutoRequest) {
      activeAutoRequest.controller.abort();
      inFlightRequests.delete(activeAutoRequest.trackKey);
      activeAutoRequest = null;
    }
    if (changed && notify) {
      notifyListeners();
    }
  },

  isRemoteLocked(): boolean {
    return isRemoteLyricsLocked();
  },

  getEntry(track: LyricsTrackInput | null | undefined): LyricsEntry {
    if (!track) return IDLE_ENTRY;
    if (track.lyricLines?.length) {
      return {
        status: 'synced',
        source: 'Tệp LRC',
        lines: track.lyricLines,
        plainLines: [],
      };
    }

    if (isRemoteLyricsLocked()) {
      return IDLE_ENTRY;
    }
    if (inFlightRequests.has(track.id)) {
      return LOADING_ENTRY;
    }
    return readCachedEntry(track) ?? IDLE_ENTRY;
  },

  hasDurationRefetched(trackId?: string | null): boolean {
    if (!trackId) return false;
    return durationRefetchedTrackIds.has(trackId);
  },

  markDurationRefetched(trackId: string): void {
    if (trackId) durationRefetchedTrackIds.add(trackId);
  },

  async ensureLyrics(
    track: LyricsTrackInput | null | undefined,
    durationSec = 0,
    options?: { force?: boolean; customQuery?: string },
  ): Promise<LyricsEntry> {
    if (!track) return IDLE_ENTRY;
    if (track.lyricLines?.length) {
      return {
        status: 'synced',
        source: 'Tệp LRC',
        lines: track.lyricLines,
        plainLines: [],
      };
    }

    if (isRemoteLyricsLocked()) {
      return IDLE_ENTRY;
    }

    const effectiveDuration = durationSec > 0
      ? durationSec
      : (track.duration_ms && track.duration_ms > 0 ? Math.round(track.duration_ms / 1000) : 0);

    const force = Boolean(options?.force || options?.customQuery?.trim());
    if (!force) {
      const cached = readCachedEntry(track);
      if (cached) {
        if (
          cached.fetchedWithoutDuration
          && effectiveDuration > 0
          && typeof cached.matchedDurationSec === 'number'
          && cached.matchedDurationSec > 0
          && Math.abs(cached.matchedDurationSec - effectiveDuration) > 5
          && !durationRefetchedTrackIds.has(track.id)
        ) {
          durationRefetchedTrackIds.add(track.id);
          return this.ensureLyrics(track, effectiveDuration, { force: true });
        }
        return cached;
      }
      const existing = inFlightRequests.get(track.id);
      if (existing) {
        return existing.promise;
      }
    }

    // Abort any stale request for a previous track or previous forced retry of the same track
    if (activeAutoRequest && activeAutoRequest.trackKey !== track.id) {
      activeAutoRequest.controller.abort();
      inFlightRequests.delete(activeAutoRequest.trackKey);
      activeAutoRequest = null;
    }
    const sameTrackInFlight = inFlightRequests.get(track.id);
    if (sameTrackInFlight) {
      sameTrackInFlight.controller.abort();
      inFlightRequests.delete(track.id);
    }

    const controller = new AbortController();
    activeAutoRequest = { trackKey: track.id, controller };

    const promise = (async (): Promise<LyricsEntry> => {
      try {
        const result = await runTwoStepLrclibFetch(track, effectiveDuration, controller.signal, options?.customQuery);
        if (controller.signal.aborted) {
          return readCachedEntry(track) ?? IDLE_ENTRY;
        }
        saveCachedEntry(track, result);
        return result;
      } catch (err) {
        if (controller.signal.aborted) {
          return readCachedEntry(track) ?? IDLE_ENTRY;
        }
        const message = err instanceof Error && err.message
          ? err.message
          : 'Không thể kết nối tới LRCLIB';
        const errorEntry: LyricsEntry = {
          status: 'error',
          source: null,
          lines: [],
          plainLines: [],
          errorMessage: message.includes('LRCLIB') ? message : 'Không thể kết nối tới LRCLIB',
        };
        // Cache transient error in memory with short 20s TTL only; never freeze permanently or write to sessionStorage
        setMemoryCacheLru(track.id, errorEntry, ERROR_CACHE_TTL_MS);
        return errorEntry;
      } finally {
        const cur = inFlightRequests.get(track.id);
        if (cur?.controller === controller) {
          inFlightRequests.delete(track.id);
        }
        if (activeAutoRequest?.controller === controller) {
          activeAutoRequest = null;
        }
        notifyListeners();
      }
    })();

    inFlightRequests.set(track.id, { controller, promise });
    notifyListeners();
    return promise;
  },

  getOffset(target?: LyricsOffsetTarget): number {
    const keys = resolveOffsetKeys(target);
    if (!keys) return 0;
    const offsets = readOffsets();
    if (keys.identityKey && keys.identityKey in offsets) {
      return offsets[keys.identityKey]!;
    }
    if (keys.primaryKey in offsets) {
      return offsets[keys.primaryKey]!;
    }
    return 0;
  },

  setOffset(target: string | LyricsTrackInput, nextSec: number): number {
    const clamped = clampOffset(nextSec);
    persistOffset(target, clamped);
    notifyListeners();
    return clamped;
  },

  nudgeOffset(target: string | LyricsTrackInput, deltaSec: number): number {
    return this.setOffset(target, this.getOffset(target) + deltaSec);
  },

  resetOffset(target: string | LyricsTrackInput): void {
    persistOffset(target, 0);
    notifyListeners();
  },

  clearCache(): void {
    for (const req of inFlightRequests.values()) {
      req.controller.abort();
    }
    inFlightRequests.clear();
    activeAutoRequest = null;
    memoryCache.clear();
    errorExpiresAtMap.clear();
    trackIdIdentityMap.clear();
    durationRefetchedTrackIds.clear();
    offsetCache = null;
    retryAfterTs = 0;
    try {
      window.sessionStorage.removeItem(LYRICS_SESSION_CACHE_KEY);
      window.localStorage.removeItem(LYRICS_OFFSET_STORAGE_KEY);
    } catch {
      // ignore
    }
    notifyListeners();
  },
};

export function useTrackLyrics(track: LyricsTrackInput | null | undefined): LyricsEntry {
  useSyncExternalStore(
    lyricsStore.subscribe,
    lyricsStore.getRevision,
    lyricsStore.getRevision,
  );
  return lyricsStore.getEntry(track);
}

export function useTrackLyricsOffset(target?: LyricsOffsetTarget): number {
  useSyncExternalStore(
    lyricsStore.subscribe,
    lyricsStore.getRevision,
    lyricsStore.getRevision,
  );
  return lyricsStore.getOffset(target);
}

export function useTrackLyricsState(track: LyricsTrackInput | null | undefined): {
  entry: LyricsEntry;
  offsetSec: number;
} {
  useSyncExternalStore(
    lyricsStore.subscribe,
    lyricsStore.getRevision,
    lyricsStore.getRevision,
  );
  return {
    entry: lyricsStore.getEntry(track),
    offsetSec: lyricsStore.getOffset(track),
  };
}
