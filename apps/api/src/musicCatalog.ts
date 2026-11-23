import {jamendoStreamUrl, type CatalogMatch, type Track} from '@swmusic/contracts';

async function readCatalog(fetcher: typeof fetch, url: URL) {
  const response = await fetcher(url, {signal: AbortSignal.timeout(4500), redirect: 'error'});
  if (!response.ok) throw new Error('Catalog unavailable');
  return response.json();
}

export async function searchItunes(fetcher: typeof fetch, query: string): Promise<CatalogMatch[]> {
  const url = new URL('https://itunes.apple.com/search');
  url.search = new URLSearchParams({term: query, country: 'VN', media: 'music', entity: 'song', limit: '12'}).toString();
  const body = await readCatalog(fetcher, url) as {results?: Array<{
    trackId?: number; trackName?: string; artistName?: string; collectionName?: string; trackViewUrl?: string;
  }>};
  if (!Array.isArray(body.results)) throw new Error('Invalid iTunes response');
  return body.results.flatMap((row) => {
    if (!row?.trackId || !row.trackName || !row.artistName || !/^https:\/\/(music|itunes)\.apple\.com\//.test(row.trackViewUrl ?? '')) return [];
    return [{id: String(row.trackId), title: row.trackName, artist: row.artistName, album: row.collectionName ?? '', url: row.trackViewUrl!}];
  });
}

export async function searchJamendo(fetcher: typeof fetch, query: string, clientId: string): Promise<Track[]> {
  return readJamendoTracks(fetcher, clientId, {search: query, limit: '40'});
}

export async function getJamendoTrack(fetcher: typeof fetch, id: string, clientId: string): Promise<Track | null> {
  const tracks = await readJamendoTracks(fetcher, clientId, {id, limit: '1'});
  return tracks.find((track) => track.id === `jamendo:${id}`) ?? null;
}

export const jamendoGenres = ['electronic', 'jazz', 'rock', 'classical', 'relaxation', 'world', 'pop', 'hiphop', 'metal', 'songwriter', 'soundtrack', 'lounge'] as const;
export type JamendoGenre = typeof jamendoGenres[number];

export function jamendoLicense(url: string | undefined): string | null {
  if (url === 'https://creativecommons.org/publicdomain/zero/1.0/') return 'CC0 1.0';
  const match = /^https:\/\/creativecommons\.org\/licenses\/(by|by-sa)\/(3\.0|4\.0)\/?$/.exec(url ?? '');
  return match ? `CC ${match[1].toUpperCase()} ${match[2]}` : null;
}

export async function getJamendoGenre(fetcher: typeof fetch, clientId: string, genre: JamendoGenre) {
  return readJamendoTracks(fetcher, clientId, {tags: genre, limit: '40', ccnc: 'false', ccnd: 'false',
    order: 'popularity_month_desc', groupby: 'artist_id'});
}

async function readJamendoTracks(fetcher: typeof fetch, clientId: string, selector: Record<string, string>): Promise<Track[]> {
  const url = new URL('https://api.jamendo.com/v3.0/tracks/');
  url.search = new URLSearchParams({client_id: clientId, format: 'json', audioformat: 'mp32', include: 'licenses', type: 'single albumtrack', ...selector}).toString();
  const body = await readCatalog(fetcher, url) as {headers?: {status?: string}; results?: Array<{
    id?: string; name?: string; artist_name?: string; album_name?: string; duration?: number | string;
    audio?: string; image?: string; shareurl?: string; license_ccurl?: string;
  }>};
  if (body.headers?.status !== 'success' || !Array.isArray(body.results)) throw new Error('Invalid Jamendo response');
  return body.results.flatMap((row) => {
    const duration = Number(row?.duration);
    const audio = jamendoStreamUrl(row?.audio);
    if (!row?.id || !/^\d{1,30}$/.test(row.id) || typeof row.name !== 'string' || !row.name.trim() ||
        typeof row.artist_name !== 'string' || !row.artist_name.trim() || !Number.isFinite(duration) || duration <= 0 || duration > 86_400 ||
        !audio ||
        !/^https:\/\/www\.jamendo\.com\//.test(row.shareurl ?? '') ||
        !/^https?:\/\/creativecommons\.org\/(licenses|publicdomain)\//.test(row.license_ccurl ?? '')) return [];
    const page = new URL(row.shareurl!);
    if (page.pathname.split('/').slice(1, 3).join('/') !== `track/${row.id}`) return [];
    const licenseUrl = row.license_ccurl!.replace(/^http:/, 'https:').replace(/\/?$/, '/');
    const licenseType = jamendoLicense(licenseUrl);
    if (!licenseType) return [];
    return [{
      id: `jamendo:${row.id}`, provider: 'jamendo', title: row.name, artist: row.artist_name, album: row.album_name,
      duration_ms: Math.round(duration * 1000), source_url: page.href, stream_url: audio, streamable: true,
      artwork_url: row.image && /^https:\/\/[a-z0-9.-]+\.jamendo\.com(?:[/?]|$)/i.test(row.image) ? row.image : null,
      license_url: licenseUrl, license_type: licenseType,
      attribution_text: `${row.name} — ${row.artist_name} (Jamendo), ${licenseType}`
    }];
  });
}
