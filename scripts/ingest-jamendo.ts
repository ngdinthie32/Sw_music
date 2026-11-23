import {pathToFileURL} from 'node:url';
import pg from 'pg';
import type {Track} from '@swmusic/contracts';
import {getJamendoGenre, jamendoGenres, type JamendoGenre} from '../apps/api/src/musicCatalog';

const providerTerms = 'https://devportal.jamendo.com/api_terms_of_use';
const reviewReason = 'Jamendo API matched provider track, full stream and approved Creative Commons license';
type CatalogEntry = {track: Track; genre: JamendoGenre};

export async function ingestJamendoTracks(entries: readonly CatalogEntry[], connectionString: string) {
  const pool = new pg.Pool({connectionString, connectionTimeoutMillis: 5000});
  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(383512711, 2)');
      await client.query(`
        INSERT INTO app.provider_checks (provider, terms_url, checked_at, notes, allowed_for_app, analytics_allowed)
        VALUES ('jamendo', $1, now(), 'Developer API for non-commercial streaming with track attribution', true, false)
        ON CONFLICT (provider) DO NOTHING
      `, [providerTerms]);
      const {rows: [policy]} = await client.query('SELECT allowed_for_app FROM app.provider_checks WHERE provider = $1', ['jamendo']);
      if (!policy?.allowed_for_app) throw new Error('Jamendo playback is disabled in app.provider_checks.');
      let saved = 0;
      for (const {track, genre} of entries) {
        const id = track.id.slice('jamendo:'.length);
        const {rows: [existing]} = await client.query(`
          SELECT recording_id, review_status, review_reason, allowed_for_app, license_url
          FROM app.track_sources WHERE provider = 'jamendo' AND provider_track_id = $1 FOR UPDATE
        `, [id]);
        if (existing && (existing.review_status !== 'auto_approved' || existing.review_reason !== reviewReason || !existing.allowed_for_app)) continue;
        if (existing && existing.license_url !== track.license_url) {
          await client.query(`UPDATE app.track_sources
            SET allowed_for_app = false, analytics_allowed = false, review_status = 'pending',
                review_reason = 'Jamendo license changed. Review the newly published license before enabling.'
            WHERE provider = 'jamendo' AND provider_track_id = $1`, [id]);
          continue;
        }

        const recordingId = existing?.recording_id ?? (await client.query(`
          INSERT INTO app.recordings (canonical_title, raw_title, artist_name, duration_ms, match_status)
          VALUES ($1, $1, $2, $3, 'verified') RETURNING recording_id
        `, [track.title, track.artist, track.duration_ms])).rows[0].recording_id;
        await client.query(`
          INSERT INTO app.track_sources (
            recording_id, provider, provider_track_id, capability, source_page_url, stream_url,
            artwork_url, license_type, license_url, attribution_text, license_checked_at,
            review_status, review_reason, allowed_for_app, analytics_allowed, catalog_genre
          ) VALUES ($1, 'jamendo', $2, 'full_audio', $3, $4, $5, $6, $7, $8, now(), 'auto_approved', $9, true, false, $10)
          ON CONFLICT (provider, provider_track_id) DO UPDATE SET
            stream_url = EXCLUDED.stream_url, artwork_url = EXCLUDED.artwork_url,
            source_page_url = EXCLUDED.source_page_url, license_checked_at = EXCLUDED.license_checked_at
        `, [recordingId, id, track.source_url, track.stream_url, track.artwork_url,
          track.license_type, track.license_url, track.attribution_text, reviewReason, genre]);
        saved++;
      }
      await client.query('COMMIT');
      return saved;
    } catch (cause) {
      await client.query('ROLLBACK');
      throw cause;
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
}

async function main(args: string[]) {
  const dryRun = args.includes('--dry-run');
  const genres = args.filter((arg) => arg !== '--dry-run');
  if (!genres.length || genres.length > 4 || genres.some((genre) => !jamendoGenres.includes(genre as JamendoGenre))) {
    throw new Error(`Usage: npm run ingest:jamendo -- [--dry-run] <1–4 genres>. Genres: ${jamendoGenres.join(', ')}`);
  }
  const clientId = process.env.JAMENDO_CLIENT_ID?.trim();
  if (!clientId) throw new Error('Set JAMENDO_CLIENT_ID for your registered non-commercial application.');
  const connectionString = process.env.DATABASE_URL;
  if (!dryRun && !connectionString) throw new Error('Set DATABASE_URL before importing tracks.');
  const unique = new Map<string, CatalogEntry>();
  const counts: Record<string, number> = {};
  for (const genre of new Set(genres as JamendoGenre[])) {
    const tracks = (await getJamendoGenre(fetch, clientId, genre)).slice(0, 16);
    counts[genre] = tracks.length;
    for (const track of tracks) if (!unique.has(track.id)) unique.set(track.id, {track, genre});
  }
  const saved = dryRun ? 0 : await ingestJamendoTracks([...unique.values()], connectionString!);
  console.log(JSON.stringify({mode: dryRun ? 'preview' : 'import', eligible: unique.size, saved, byGenre: counts}));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  void main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : 'Jamendo import failed');
    process.exitCode = 1;
  });
}
