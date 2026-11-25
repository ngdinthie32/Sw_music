import type {CuratedShelf, Track} from '@swmusic/contracts';
import {openCatalogData} from './openCatalogData';

const catalogBase = 'https://incompetech.com/music/royalty-free/';
const artist = 'Kevin MacLeod';

export function normalizeMusicQuery(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/đ/g, 'd')
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export const openCatalogShelves: CuratedShelf[] = openCatalogData.map((shelf) => ({
  id: `incompetech_${shelf.id}`,
  title: shelf.title,
  tracks: shelf.tracks.map(([isrc, title, filename, seconds]): Track => ({
    id: `incompetech:${isrc}`,
    provider: 'incompetech',
    title,
    artist,
    duration_ms: seconds * 1000,
    artwork_url: null,
    source_url: `${catalogBase}index.html?isrc=${isrc}`,
    stream_url: `${catalogBase}mp3-royaltyfree/${encodeURIComponent(filename)}`,
    streamable: true,
    license_type: 'CC BY 4.0',
    license_url: 'https://creativecommons.org/licenses/by/4.0/',
    attribution_text: `${title} — ${artist} (incompetech.com), CC BY 4.0`,
    analytics_allowed: false
  }))
}));

const searchIndex = openCatalogShelves.flatMap((shelf, index) => shelf.tracks.map((track) => ({
  track,
  title: normalizeMusicQuery(track.title),
  keywords: normalizeMusicQuery(`${track.title} ${track.artist} ${shelf.title} ${openCatalogData[index].tags}`)
})));
const tracksById = new Map(searchIndex.map(({track}) => [track.id, track]));

export function getOpenCatalogTrack(id: string) {
  return tracksById.get(id);
}

export function searchOpenCatalog(query: string) {
  const term = normalizeMusicQuery(query);
  if (!term) return [];
  const words = term.split(' ');
  const matches = searchIndex.filter(({keywords}) => words.every((word) => keywords.includes(word)));
  return matches.sort((a, b) => Number(b.title.includes(term)) - Number(a.title.includes(term)))
    .slice(0, 30).map(({track}) => track);
}
