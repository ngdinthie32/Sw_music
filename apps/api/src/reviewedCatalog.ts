import {bundledIncompetechStream, type CuratedShelf, type MusicProvider, type Track} from '@swmusic/contracts';
import type {EventStore} from './app';
import {jamendoLicense, type JamendoGenre} from './musicCatalog';

type Query = NonNullable<EventStore['query']>;

type ReviewedSource = {
  provider: MusicProvider;
  provider_track_id: string;
  title: string;
  artist: string;
  duration_ms: number;
  source_page_url: string;
  stream_url: string;
  artwork_url: string | null;
  license_type: string;
  license_url: string;
  attribution_text: string;
  license_checked_at: string | Date;
  analytics_allowed: boolean;
  shelf_id?: string;
  catalog_genre?: JamendoGenre;
};

const shelfTitles = new Map([['night_session', 'Tần số về đêm'], ['indie_selection', 'Indie tuyển chọn'],
  ['open_music', 'Kevin MacLeod · Nghe trực tiếp']]);
const providerShelves = {
  audius: {id: 'reviewed_audius', title: 'Nhạc độc lập trên Audius'},
  jamendo: {id: 'reviewed_jamendo', title: 'Nhạc độc lập trên Jamendo'},
  incompetech: {id: 'reviewed_incompetech', title: 'Nhạc mở từ Incompetech'}
};
const jamendoGenreTitles: Record<JamendoGenre, string> = {
  electronic: 'Điện tử', jazz: 'Jazz', rock: 'Rock', classical: 'Cổ điển', relaxation: 'Thư giãn',
  world: 'Nhạc thế giới', pop: 'Pop', hiphop: 'Hip-hop', metal: 'Metal', songwriter: 'Singer-songwriter',
  soundtrack: 'Nhạc phim', lounge: 'Lounge'
};

export function parseProviderTrackId(provider: MusicProvider, id: string): string | null {
  if (provider === 'incompetech') {
    const isrc = id.replace(/^incompetech:/, '');
    return bundledIncompetechStream(isrc) ? isrc : null;
  }
  const rawId = provider === 'jamendo' ? id.replace(/^jamendo:/, '') : id;
  const pattern = provider === 'audius' ? /^[a-zA-Z0-9]{1,120}$/ : provider === 'jamendo' ? /^[0-9]{1,120}$/ : /^[a-zA-Z0-9_-]{1,120}$/;
  return pattern.test(rawId) ? rawId : null;
}

function httpsUrl(value: string | null): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url : null;
  } catch {
    return null;
  }
}

export function toReviewedTrack(row: ReviewedSource): Track | null {
  const {provider, provider_track_id: id} = row;
  if (provider !== 'audius' && provider !== 'jamendo' && provider !== 'incompetech') return null;
  if (!parseProviderTrackId(provider, id) || !row.title?.trim() || !row.artist?.trim() ||
      row.artist.trim().toLowerCase() === 'unknown artist' || !(row.duration_ms > 0) ||
      !row.license_type?.trim() || !row.attribution_text?.trim() || !row.license_checked_at) return null;
  const source = httpsUrl(row.source_page_url);
  const license = httpsUrl(row.license_url);
  if (!source || !license) return null;
  const checkedAt = new Date(row.license_checked_at);
  if (Number.isNaN(checkedAt.getTime())) return null;

  let streamUrl: string;
  if (provider === 'incompetech') {
    const path = bundledIncompetechStream(id);
    if (!path || row.stream_url !== path ||
        source.href !== `https://incompetech.com/music/royalty-free/index.html?isrc=${id}` ||
        license.href !== 'https://creativecommons.org/licenses/by/4.0/') return null;
    streamUrl = path;
  } else {
    const stream = httpsUrl(row.stream_url);
    if (!stream) return null;
    if (provider === 'audius') {
      if (source.origin !== 'https://audius.co' || source.pathname === '/' ||
          stream.origin !== 'https://api.audius.co' || stream.pathname !== `/v1/tracks/${id}/stream` ||
          [...stream.searchParams.keys()].some((key) => key !== 'app_name')) return null;
      if (!stream.searchParams.has('app_name')) stream.searchParams.set('app_name', process.env.AUDIUS_APP_NAME ?? 'SWMusicLocal');
    } else if (source.origin !== 'https://www.jamendo.com' || source.pathname.split('/').slice(1, 3).join('/') !== `track/${id}` ||
        !stream.hostname.endsWith('.jamendo.com') || !jamendoLicense(license.href)) return null;
    streamUrl = stream.href;
  }

  return {
    id: provider === 'audius' ? id : `${provider}:${id}`,
    provider, title: row.title, artist: row.artist, duration_ms: row.duration_ms,
    source_url: source.href, stream_url: streamUrl, artwork_url: httpsUrl(row.artwork_url)?.href ?? null, streamable: true,
    license_type: row.license_type, license_url: license.href, attribution_text: row.attribution_text,
    license_checked_at: checkedAt.toISOString(),
    analytics_allowed: row.analytics_allowed === true
  };
}

export async function searchBundledCatalog(query: Query, term: string): Promise<Track[]> {
  const {rows} = await query(`
    SELECT * FROM app.playable_tracks
    WHERE provider = 'incompetech'
      AND strpos(lower(title || ' ' || artist), lower($1::text)) > 0
    ORDER BY shelf_rank NULLS LAST, provider_track_id
    LIMIT 24
  `, [term]);
  return rows.flatMap((row) => {
    const track = row.provider === 'incompetech' ? toReviewedTrack(row) : null;
    return track ? [track] : [];
  });
}

export async function getReviewedProviders(query: Query): Promise<Set<MusicProvider>> {
  const {rows} = await query('SELECT DISTINCT provider FROM app.playable_tracks');
  return new Set(rows.map((row) => row.provider));
}

export async function getReviewedTrack(query: Query, provider: MusicProvider, id: string): Promise<Track | null> {
  const {rows} = await query('SELECT * FROM app.playable_tracks WHERE provider = $1 AND provider_track_id = $2', [provider, id]);
  return rows.length ? toReviewedTrack(rows[0]) : null;
}

export async function reviewOnlineTracks(query: Query, candidates: Track[]): Promise<Track[]> {
  if (!candidates.length) return [];
  const ids: Record<'audius' | 'jamendo', Set<string>> = {audius: new Set<string>(), jamendo: new Set<string>()};
  for (const track of candidates) {
    const provider = track.provider ?? 'audius';
    if (provider !== 'audius' && provider !== 'jamendo') continue;
    const id = parseProviderTrackId(provider, track.id);
    if (id) ids[provider].add(id);
  }
  const {rows} = await query(`SELECT * FROM app.playable_tracks
    WHERE (provider = 'audius' AND provider_track_id = ANY($1::text[]))
       OR (provider = 'jamendo' AND provider_track_id = ANY($2::text[]))`, [[...ids.audius], [...ids.jamendo]]);
  const approved = new Map<string, Track>();
  for (const row of rows) {
    const track = toReviewedTrack(row);
    if (track) approved.set(track.id, track);
  }
  const result = new Map<string, Track>();
  for (const candidate of candidates) {
    const track = approved.get(candidate.id);
    if (!track || track.provider !== (candidate.provider ?? 'audius')) continue;
    if (track.provider === 'jamendo' && track.license_url?.replace(/\/$/, '') !== candidate.license_url?.replace(/\/$/, '')) continue;
    result.set(track.id, track);
  }
  return [...result.values()];
}

export async function getCuratedShelves(query: Query): Promise<CuratedShelf[]> {
  const {rows} = await query(`
    SELECT * FROM (
      SELECT playable.*, sources.catalog_genre, row_number() OVER (
        PARTITION BY playable.shelf_id,
          CASE WHEN playable.shelf_id IS NULL THEN playable.provider END,
          CASE WHEN playable.shelf_id IS NULL THEN sources.catalog_genre END
        ORDER BY playable.shelf_rank, playable.license_checked_at DESC, playable.provider, playable.provider_track_id
      ) AS browse_rank
      FROM app.playable_tracks playable JOIN app.track_sources sources USING (source_id)
    ) AS ranked
    WHERE shelf_id IS NOT NULL OR browse_rank <= 16
    ORDER BY shelf_id NULLS LAST, browse_rank, provider
  `);
  const shelves = new Map<string, CuratedShelf>();
  for (const row of rows as ReviewedSource[]) {
    const track = toReviewedTrack(row);
    if (!track) continue;
    const providerShelf = row.shelf_id == null ? providerShelves[row.provider as keyof typeof providerShelves] : undefined;
    const genreTitle = row.catalog_genre && jamendoGenreTitles[row.catalog_genre];
    const id = genreTitle ? `jamendo_${row.catalog_genre}` : providerShelf?.id ?? row.shelf_id;
    const title = genreTitle ? `${genreTitle} · Jamendo` : providerShelf?.title ?? (id && shelfTitles.get(id));
    if (!title || !id) continue;
    const shelf: CuratedShelf = shelves.get(id) ?? {id, title, tracks: []};
    shelf.tracks.push(track);
    shelves.set(shelf.id, shelf);
  }
  return [...shelves.values()];
}
