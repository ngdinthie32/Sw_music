// scripts/etl-listenbrainz.ts
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import pg from 'pg';
import {z} from 'zod';
import {officialSource, publicDatasetId, publicManifestPath, publicSamplePath} from './prepare-listenbrainz-public';

const { Pool } = pg;
const count = z.number().int().nonnegative();
const sha256 = z.string().regex(/^[a-f\d]{64}$/);
const day = z.iso.date();
const activityStratum = z.object({population: count, selected: count});
const publicSampleSchema = z.object({
  version: z.literal(1), dataset_id: z.literal(publicDatasetId),
  source_url: z.literal(officialSource), source_license: z.literal('CC0 1.0 Universal'),
  dump_name: z.string().regex(/^listenbrainz-listens-dump-\d+-\d{8}-\d{6}-full$/),
  dump_date: day, downloaded_at: day, observation_start: day, observation_end_exclusive: day,
  input_files: z.array(z.string().regex(/^\d{4}\/\d{1,2}\.listens$/)).min(1),
  input_sha256_lf: sha256, sample_sha256: sha256,
  sampling_method: z.literal('account_prf_by_activity_band_v1'),
  seed: z.string().regex(/^\d{1,10}$/), rate: z.number().gt(0).max(1),
  strata: z.object({low: activityStratum, medium: activityStratum, high: activityStratum}),
  selected_accounts: count, sample_rows: count.max(250_000), duplicate_sample_rows: count,
  rejected_input_lines: count, washout_days: z.literal(14), portfolio_sample_ready: z.boolean()
});

interface ListenBrainzRawLine {
  listened_at?: number;
  user_name?: string;
  pseudonymous_user_key?: string;
  track_metadata?: {
    artist_name?: string;
    track_name?: string;
    release_name?: string;
    additional_info?: {
      recording_msid?: string;
      listening_from?: string;
    };
    mbid_mapping?: {
      recording_mbid?: string;
      artist_mbids?: string[];
    };
  };
}

function hashPseudonymousUser(userName: string): string {
  return 'lb_' + crypto.createHash('sha256').update(userName.trim().toLowerCase()).digest('hex').slice(0, 16);
}

async function refreshListenBrainzMaterializedView(pool: pg.Pool, mvName: string): Promise<void> {
  try {
    await pool.query(`REFRESH MATERIALIZED VIEW CONCURRENTLY ${mvName}`);
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    // 55000: CONCURRENTLY cannot be used when the materialized view is not populated
    if (code === '55000') {
      await pool.query(`REFRESH MATERIALIZED VIEW ${mvName}`);
    } else {
      throw error;
    }
  }
}

async function run() {
  const fixturePath = path.resolve('data/fixtures/listenbrainz_sample.listens');
  const fixtureId = 'lb_oct_2026_subset';
  const inputPath = path.resolve(process.argv[2] ?? fixturePath);
  const datasetId = process.argv[3] ?? (inputPath === fixturePath ? fixtureId : '');
  const isFixture = fs.realpathSync(inputPath) === fs.realpathSync(fixturePath);
  const dataOrigin = isFixture ? 'synthetic_fixture' : process.env.LB_DATA_ORIGIN;
  if (!datasetId.trim() || datasetId.length > 64 || (datasetId === fixtureId && !isFixture)) {
    throw new Error('Specify a dataset ID (up to 64 characters). The bundled fixture ID is reserved.');
  }
  if (dataOrigin !== 'public_dataset' && dataOrigin !== 'synthetic' && dataOrigin !== 'synthetic_fixture') {
    throw new Error('Set LB_DATA_ORIGIN=public_dataset or synthetic for inputs other than the bundled fixture.');
  }
  if (!isFixture && dataOrigin === 'synthetic_fixture') throw new Error('synthetic_fixture is reserved for the bundled fixture.');
  if (isFixture && process.env.LB_DATA_ORIGIN && process.env.LB_DATA_ORIGIN !== dataOrigin) {
    throw new Error('The bundled fixture always has data_origin=synthetic_fixture.');
  }
  if (dataOrigin === 'public_dataset' && (datasetId !== publicDatasetId || inputPath !== publicSamplePath ||
    fs.realpathSync(inputPath) !== inputPath)) {
    throw new Error('Prepare a pseudonymized sample from the official dump with npm run data:prepare:public first.');
  }
  const publicSample = dataOrigin === 'public_dataset'
    ? publicSampleSchema.parse(JSON.parse(fs.readFileSync(publicManifestPath, 'utf8'))) : null;
  const sourceName = isFixture ? 'SW Music synthetic fixture' : publicSample
    ? 'MetaBrainz ListenBrainz full listens dump' : process.env.LB_SOURCE_NAME?.trim() || null;
  const sourceLicense = isFixture ? null : publicSample?.source_license ?? (process.env.LB_SOURCE_LICENSE?.trim() || null);
  const downloadedAt = publicSample ? new Date(publicSample.downloaded_at) : null;
  const pool = new Pool({
    connectionString:
      process.env.DATABASE_URL ??
      'postgresql://swmusic:swmusic_local_only@127.0.0.1:54329/swmusic'
  });

  try {
    console.log(`--- SW MUSIC LISTEN IMPORT (${dataOrigin}) ---`);
    const rawContent = fs.readFileSync(inputPath, 'utf-8');
    if (publicSample && crypto.createHash('sha256').update(rawContent).digest('hex') !== publicSample.sample_sha256) {
      throw new Error('Public data sample checksum does not match its manifest. Prepare the sample again.');
    }
    if (!isFixture && dataOrigin === 'public_dataset' &&
        rawContent.replace(/\r\n/g, '\n').trim() === fs.readFileSync(fixturePath, 'utf-8').replace(/\r\n/g, '\n').trim()) {
      throw new Error('A copy of the bundled fixture cannot be labeled public_dataset.');
    }
    const rawLines = rawContent.split(/\r?\n/).filter((line) => line.trim().length > 0);

    let validCount = 0;
    let rejectedCount = 0;
    let duplicateCount = 0;
    let mbidMappedCount = 0;
    let artistMbidMappedCount = 0;
    let minTs = Number.POSITIVE_INFINITY;
    let maxTs = 0;

    const seenKeys = new Set<string>();
    const publicAccounts = new Set<string>();
    const validRecords: Array<{
      userKey: string;
      listenedAtIso: string;
      listenedDate: string;
      recordingKey: string;
      trackName: string;
      artistKey: string;
      artistName: string;
      releaseName: string | null;
      hasRecMbid: boolean;
      hasArtMbid: boolean;
      clientSource: string;
    }> = [];

    for (const line of rawLines) {
      try {
        const parsed = JSON.parse(line) as ListenBrainzRawLine;
        const ts = Number(parsed.listened_at);
        const userKey = publicSample
          ? (parsed.user_name === undefined && /^lb_[a-f\d]{32}$/.test(parsed.pseudonymous_user_key ?? '') ? parsed.pseudonymous_user_key : undefined)
          : parsed.user_name?.trim() && hashPseudonymousUser(parsed.user_name);
        const trackName = parsed.track_metadata?.track_name?.trim();
        const artistName = parsed.track_metadata?.artist_name?.trim();

        const dateObj = new Date(ts * 1000);
        if (!Number.isFinite(dateObj.getTime()) || ts <= 0 || !userKey || !trackName || !artistName ||
          (publicSample && (ts < Date.parse(publicSample.observation_start) / 1000 ||
            ts >= Date.parse(publicSample.observation_end_exclusive) / 1000))) {
          rejectedCount++;
          continue;
        }

        const recMbid = parsed.track_metadata?.mbid_mapping?.recording_mbid?.trim();
        const artMbids = parsed.track_metadata?.mbid_mapping?.artist_mbids;
        const hasRecMbid = Boolean(recMbid);
        const hasArtMbid = Boolean(artMbids && artMbids.length > 0);

        const recordingKey =
          recMbid || `${artistName.toLowerCase()}::${trackName.toLowerCase()}`;
        const artistKey =
          (hasArtMbid ? artMbids![0] : artistName.toLowerCase()).trim();

        const listenedAtIso = dateObj.toISOString();
        const releaseName = parsed.track_metadata?.release_name?.trim() ?? null;
        const clientSource = publicSample ? dataOrigin : parsed.track_metadata?.additional_info?.listening_from?.slice(0, 64) ?? dataOrigin;
        const dedupKey = JSON.stringify([userKey, listenedAtIso, recordingKey]);
        if (seenKeys.has(dedupKey)) {
          duplicateCount++;
          continue;
        }
        seenKeys.add(dedupKey);
        if (publicSample) publicAccounts.add(userKey);

        minTs = Math.min(minTs, ts);
        maxTs = Math.max(maxTs, ts);
        if (hasRecMbid) mbidMappedCount++;
        if (hasArtMbid) artistMbidMappedCount++;
        validCount++;

        validRecords.push({
          userKey,
          listenedAtIso,
          listenedDate: listenedAtIso.slice(0, 10),
          recordingKey,
          trackName,
          artistKey,
          artistName,
          releaseName,
          hasRecMbid,
          hasArtMbid,
          clientSource
        });
      } catch {
        rejectedCount++;
      }
    }

    if (!validRecords.length) throw new Error('Input contains no valid listens. No existing dataset was replaced.');
    if (publicSample && (validCount !== publicSample.sample_rows || validCount !== rawLines.length ||
      publicAccounts.size !== publicSample.selected_accounts ||
      publicSample.portfolio_sample_ready !== (publicAccounts.size >= 500 && validCount >= 100_000))) {
      throw new Error('Public sample records or account counts disagree with the manifest. No dataset was replaced.');
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [datasetId]);
      const stored = await client.query('SELECT data_origin FROM dw.lb_dataset_manifests WHERE dataset_id = $1', [datasetId]);
      if (stored.rows[0] && stored.rows[0].data_origin !== dataOrigin) {
        throw new Error('This dataset ID is already assigned to a different data origin. Use a new dataset ID.');
      }

      // Replacing a dataset also invalidates the old benchmark runs for that dataset.
      await client.query('DELETE FROM dw.lb_dataset_manifests WHERE dataset_id = $1', [datasetId]);
      await client.query(
        `INSERT INTO dw.lb_dataset_manifests (
          dataset_id, dump_source_name, observation_start_at, observation_end_at,
          total_raw_lines, valid_listens_count, duplicate_lines_count, rejected_lines_count,
          mbid_mapped_count, artist_mbid_mapped_count, notes,
          data_origin, source_name, source_license, downloaded_at, public_sample
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
        [
          datasetId, publicSample?.dump_name ?? path.basename(inputPath),
          publicSample?.observation_start ?? new Date(minTs * 1000).toISOString(),
          publicSample?.observation_end_exclusive ?? new Date(maxTs * 1000).toISOString(),
          rawLines.length, validCount, duplicateCount, rejectedCount, mbidMappedCount, artistMbidMappedCount,
          isFixture ? 'Generated records for a reproducible cohort and benchmark fixture' : publicSample
            ? 'Seeded account sample with a 14-day washout; first post-washout listen is an observed proxy' : 'Timestamped input in .listens format',
          dataOrigin, sourceName, sourceLicense, downloadedAt, publicSample
        ]
      );

      const batchSize = 1000;
      for (let index = 0; index < validRecords.length; index += batchSize) {
        await client.query(
          `INSERT INTO dw.lb_listens (
            dataset_id, pseudonymous_user_key, listened_at, listened_date,
            recording_key, track_name, artist_key, artist_name, release_name,
            has_recording_mbid, has_artist_mbid, client_source, data_origin
          )
          SELECT $1, "userKey", "listenedAtIso", "listenedDate", "recordingKey", "trackName", "artistKey", "artistName",
                 "releaseName", "hasRecMbid", "hasArtMbid", "clientSource", $2
          FROM jsonb_to_recordset($3::jsonb) AS batch(
            "userKey" text, "listenedAtIso" timestamptz, "listenedDate" date, "recordingKey" text, "trackName" text,
            "artistKey" text, "artistName" text, "releaseName" text, "hasRecMbid" boolean, "hasArtMbid" boolean, "clientSource" text
          )`,
          [datasetId, dataOrigin, JSON.stringify(validRecords.slice(index, index + batchSize))]
        );
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
    console.log(`Imported Dataset [${datasetId}]: ${validCount} valid listens.`);

    await refreshListenBrainzMaterializedView(pool, 'dw.mv_lb_w1_cohort_retention');
    await refreshListenBrainzMaterializedView(pool, 'dw.mv_lb_user_behavioral_segments');
    console.log('Refreshed ListenBrainz materialized views (CONCURRENTLY).');

    // CHẠY 3 BỘ KIỂM ĐỊNH CHẤT LƯỢNG DỮ LIỆU LISTENBRAINZ (LB-DQ 1, 2, 3)
    console.log('\n--- EXECUTING 3 LISTENBRAINZ SQL DATA QUALITY CHECKS ---');

    // LB-DQ 1: Bảo toàn dòng Manifest (Raw = Valid + Duplicate + Rejected & khớp số dòng trong dw.lb_listens)
    const dq1Res = await pool.query(
      `SELECT
        m.total_raw_lines,
        (m.valid_listens_count + m.duplicate_lines_count + m.rejected_lines_count) AS accounted_lines,
        COUNT(l.listen_id)::int AS stored_listens
       FROM dw.lb_dataset_manifests m
       LEFT JOIN dw.lb_listens l ON l.dataset_id = m.dataset_id
       WHERE m.dataset_id = $1
       GROUP BY m.dataset_id`,
      [datasetId]
    );
    const dq1 = dq1Res.rows[0];
    const dq1Gap =
      Math.abs(dq1.total_raw_lines - dq1.accounted_lines) +
      Math.abs(dq1.stored_listens - validCount);
    console.log(
      `[LB-DQ 1] Manifest & Storage Reconciliation Gap: ${dq1Gap} (Raw: ${dq1.total_raw_lines}, Stored: ${dq1.stored_listens}) -> ${dq1Gap === 0 ? 'PASSED ✅' : 'FAILED ❌'}`
    );

    // LB-DQ 2: Đối soát trực tiếp tổng n_eligible_14d_users trong dw.v_lb_w1_cohort_retention
    // với phép đếm độc lập từ dw.lb_listens (washout 336h cho public_dataset & cửa sổ quan sát >= 336h)
    const dq2Res = await pool.query(
      `WITH raw_first_seen AS (
        SELECT
          l.pseudonymous_user_key,
          MIN(l.listened_at) AS first_at,
          m.observation_start_at,
          m.observation_end_at,
          m.public_sample,
          l.data_origin
        FROM dw.lb_listens l
        JOIN dw.lb_dataset_manifests m
          ON m.dataset_id = l.dataset_id AND m.data_origin = l.data_origin
        WHERE l.dataset_id = $1 AND l.data_origin = $2
        GROUP BY l.pseudonymous_user_key, m.observation_start_at, m.observation_end_at, m.public_sample, l.data_origin
      ),
      post_washout_users AS (
        SELECT
          pseudonymous_user_key,
          EXTRACT(EPOCH FROM (observation_end_at - first_at)) AS observed_seconds
        FROM raw_first_seen
        WHERE data_origin <> 'public_dataset'
           OR (public_sample IS NOT NULL AND EXTRACT(EPOCH FROM (first_at - observation_start_at)) >= 336 * 3600)
      ),
      independent_counts AS (
        SELECT
          COUNT(*)::int AS expected_total_users,
          COUNT(*) FILTER (WHERE observed_seconds >= 336 * 3600)::int AS expected_eligible_users,
          COUNT(*) FILTER (WHERE observed_seconds < 336 * 3600)::int AS expected_censored_users
        FROM post_washout_users
      ),
      view_counts AS (
        SELECT
          COALESCE(SUM(total_cohort_users), 0)::int AS view_total_users,
          COALESCE(SUM(n_eligible_14d_users), 0)::int AS view_eligible_users,
          COALESCE(SUM(n_right_censored_excluded), 0)::int AS view_censored_users
        FROM dw.v_lb_w1_cohort_retention
        WHERE dataset_id = $1 AND data_origin = $2
      )
      SELECT
        v.view_eligible_users,
        i.expected_eligible_users,
        ABS(v.view_eligible_users - i.expected_eligible_users)::int AS eligible_gap,
        ABS(v.view_total_users - i.expected_total_users)::int AS total_gap,
        ABS(v.view_censored_users - i.expected_censored_users)::int AS censored_gap
      FROM independent_counts i
      CROSS JOIN view_counts v`,
      [datasetId, dataOrigin]
    );
    const dq2 = dq2Res.rows[0];
    const prematureCount = dq2.eligible_gap + dq2.total_gap + dq2.censored_gap;
    console.log(
      `[LB-DQ 2] Right-Censoring & 336h Eligibility Reconciliation Gap: ${prematureCount} (View Eligible: ${dq2.view_eligible_users}, Independent: ${dq2.expected_eligible_users}) -> ${prematureCount === 0 ? 'PASSED ✅' : 'FAILED ❌'}`
    );

    // LB-DQ 3: Kiểm tra miền giá trị Diversity & Repeat Ratio trong [0, 1]
    const dq3Res = await pool.query(
      `SELECT COUNT(*)::int AS out_of_bounds_count
       FROM dw.v_lb_user_behavioral_segments
       WHERE dataset_id = $1
         AND (
           artist_diversity_ratio < 0 OR artist_diversity_ratio > 1
           OR repeat_listen_ratio < 0 OR repeat_listen_ratio > 1
         )`,
      [datasetId]
    );
    const outOfBounds = dq3Res.rows[0].out_of_bounds_count;
    console.log(
      `[LB-DQ 3] Segment Ratio Out-of-Bounds [0,1] Count: ${outOfBounds} (Expected: 0) -> ${outOfBounds === 0 ? 'PASSED ✅' : 'FAILED ❌'}`
    );

    if (dq1Gap !== 0 || prematureCount !== 0 || outOfBounds !== 0) {
      process.exitCode = 1;
    }
  } finally {
    await pool.end();
  }
}

void run();
