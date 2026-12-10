import type {Track} from '@swmusic/contracts';
import {parseLrc} from '../lyrics/lrc';
import type {LyricLine} from '../lyrics/sampleLyrics';
import {safeRandomUuid} from '../utils/randomUuid';
import {cleanMusicTitle} from './trackSources';

export type LocalTrack = Track & {localFile: File; addedAt: number; lyricLines?: LyricLine[]; analyticsTrackId?: string};

const storeName = 'tracks';
const audioExtension = /\.(mp3|m4a|aac|wav|flac|ogg|opus|webm|aif|aiff|m4b)$/i;
const extraVideoSuffix = /\s*(?:-\s*(?:Official\s*(?:Music\s*)?(?:Video|Audio|Lyric\s*Video|MV|Visualizer)|Visualizer|Lyric\s*Video|Lyrics|Audio\s*Official|Video\s*Official|MV|HD|4K)\b.*|\[\s*(?:Official[^\]]*|MV|Visualizer|Lyrics?)\s*\]|\(\s*(?:Official[^)]*|MV|Visualizer|Lyrics?)\s*\))\s*$/gi;

function stripLocalTitleNoise(raw: string): string {
  const cleaned = cleanMusicTitle(raw).replace(extraVideoSuffix, '').replace(/\s{2,}/g, ' ').trim();
  return cleaned || raw.trim();
}

export function resolveLocalTrackDisplay(rawTitle: string, rawArtist?: string): {title: string; artist: string} {
  const trimmedArtist = rawArtist?.trim() ?? '';
  if (trimmedArtist && trimmedArtist !== 'Nhạc trên máy') {
    return {
      title: stripLocalTitleNoise(rawTitle),
      artist: trimmedArtist,
    };
  }
  const sepMatch = rawTitle.match(/^(.+?)\s+-\s+(.+)$/);
  if (sepMatch) {
    const parsedArtist = sepMatch[1].trim();
    const parsedTitle = stripLocalTitleNoise(sepMatch[2]);
    if (parsedArtist && parsedTitle) {
      return {
        title: parsedTitle,
        artist: parsedArtist,
      };
    }
  }
  return {
    title: stripLocalTitleNoise(rawTitle),
    artist: trimmedArtist || 'Nhạc trên máy',
  };
}

async function probeAudioFileDurationMs(file: File): Promise<number> {
  if (typeof Audio === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return 0;
  }
  const timeoutMs = import.meta.env.MODE === 'test' ? 120 : 2500;
  let objectUrl = '';
  try {
    objectUrl = URL.createObjectURL(file);
  } catch {
    return 0;
  }
  try {
    return await new Promise<number>((resolve) => {
      const audio = new Audio();
      audio.preload = 'metadata';
      let settled = false;
      const finish = (seconds: number) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        audio.removeEventListener('loadedmetadata', onLoaded);
        audio.removeEventListener('error', onError);
        audio.removeAttribute('src');
        try { audio.load(); } catch {}
        resolve(Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : 0);
      };
      const onLoaded = () => finish(audio.duration);
      const onError = () => finish(0);
      const timer = setTimeout(() => finish(0), timeoutMs);
      audio.addEventListener('loadedmetadata', onLoaded, {once: true});
      audio.addEventListener('error', onError, {once: true});
      audio.src = objectUrl;
    });
  } finally {
    if (objectUrl) {
      try { URL.revokeObjectURL(objectUrl); } catch {}
    }
  }
}

async function withTracks<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('sw-music-local-library', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, {keyPath: 'id'});
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(storeName, mode);
      const result = run(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(result.result);
      transaction.onabort = () => reject(transaction.error ?? new Error('Library operation canceled'));
    });
  } finally {
    database.close();
  }
}

export async function listLocalTracks(): Promise<LocalTrack[]> {
  return withTracks('readonly', (store) => store.getAll());
}

export async function addLocalTracks(files: File[]) {
  const supported = files.filter((file) => file.size > 0 && (file.type.startsWith('audio/') || audioExtension.test(file.name)));
  if (!supported.length) return {added: 0, skipped: files.length};
  const lyricFiles = new Map(files.filter((file) => /\.lrc$/i.test(file.name) && file.size <= 256 * 1024)
    .map((file) => [file.name.replace(/\.lrc$/i, '').normalize('NFC').toLowerCase(), file]));
  const matched = new Set<File>();
  const metadata = await import('music-metadata').catch(() => null);
  const tracks: LocalTrack[] = [];
  for (const file of supported) {
    const parsed = await metadata?.parseBlob(file).catch(() => null);
    const tags = parsed?.common;
    const cover = metadata?.selectCover(tags?.picture);
    const artwork = cover && /^image\/(jpeg|png|webp|gif)$/i.test(cover.format) && cover.data.byteLength <= 1024 * 1024
      ? await new Promise<string | null>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(new Blob([Uint8Array.from(cover.data)], {type: cover.format}));
      }) : null;
    const name = file.name.replace(audioExtension, '');
    const lyrics = lyricFiles.get(name.normalize('NFC').toLowerCase());
    const lyricLines = lyrics ? parseLrc(await lyrics.text()) : undefined;
    if (lyrics && lyricLines?.length) matched.add(lyrics);
    const parsedDuration = parsed?.format.duration ?? 0;
    let durationMs = Number.isFinite(parsedDuration) && parsedDuration > 0 ? Math.round(parsedDuration * 1000) : 0;
    if (durationMs <= 0) {
      durationMs = await probeAudioFileDurationMs(file);
    }
    const meta = resolveLocalTrackDisplay(tags?.title?.trim() || name, tags?.artist?.trim());
    tracks.push({
      id: 'local:' + JSON.stringify([file.name, file.size, file.lastModified]),
      title: meta.title,
      artist: meta.artist,
      album: tags?.album?.trim() || undefined,
      duration_ms: durationMs,
      source_url: '', artwork_url: artwork, streamable: true, localFile: file, addedAt: Date.now(),
      analyticsTrackId: safeRandomUuid(),
      lyricLines: lyricLines?.length ? lyricLines : undefined
    });
  }
  await withTracks('readwrite', (store) => {
    for (const track of tracks) {
      const request = store.get(track.id);
      request.onsuccess = () => {
        const previous = request.result as LocalTrack | undefined;
        store.put({...track, analyticsTrackId: previous?.analyticsTrackId ?? track.analyticsTrackId, lyricLines: track.lyricLines ?? previous?.lyricLines});
      };
    }
    return store.count();
  });
  return {added: tracks.length, skipped: files.length - tracks.length - matched.size};
}

export async function removeLocalTrack(id: string): Promise<void> {
  await withTracks('readwrite', (store) => store.delete(id));
}
