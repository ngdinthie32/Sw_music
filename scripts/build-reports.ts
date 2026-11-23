import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname} from 'node:path';
import pg from 'pg';
import {getCuratedShelves} from '../apps/api/src/reviewedCatalog';
import {ALL_CURATED_SHELVES} from '../apps/web/src/data/curatedTracks';
import {openCatalogShelves} from '../apps/web/src/data/openCatalog';
import {isInAppTrack} from '../apps/web/src/player/trackSources';
import {numbersPath, queries, renderReport, reportPath, type ReportNumber, type ReportNumbers} from './report-numbers';

const syntheticDataset = process.env.REPORT_SYNTHETIC_DATASET_ID ?? 'lb_synthetic_seeded';
const publicDataset = 'lb_public_dump_v1';
const generatedAt = new Date().toISOString();
const minimumPublicGroup = 30;
const confidenceLevel = 0.95;
type SyntheticValidation = {
  data_origin: string; dataset_id: string; run_id: string; source_output_sha256: string; query_id: string;
  effects: {name: string; true_effect: number; estimate: number; lower_95: number; upper_95: number;
    n_treatment: number; n_control: number; clusters: number; unit: string}[];
  method_simulations: Record<string, unknown>;
  power: {alpha: number; target_power: number};
};

function wilson(successes: number, count: number) {
  const z = 1.95996398454;
  const proportion = successes / count;
  const divisor = 1 + z * z / count;
  const center = (proportion + z * z / (2 * count)) / divisor;
  const halfWidth = z * Math.sqrt((proportion * (1 - proportion) + z * z / (4 * count)) / count) / divisor;
  return {
    ci_method: 'wilson_score',
    confidence_level: confidenceLevel,
    ci_low_pct: Number((100 * Math.max(0, center - halfWidth)).toFixed(2)),
    ci_high_pct: Number((100 * Math.min(1, center + halfWidth)).toFixed(2))
  };
}

function metric(value: ReportNumber['value'], data_origin: ReportNumber['data_origin'], n: ReportNumber['n'],
  filter: ReportNumber['filter'], query_id: ReportNumber['query_id'], unit: ReportNumber['unit']): ReportNumber {
  return {value, data_origin, n, filter, query_id, unit, generated_at: generatedAt, status: value === null ? 'no_data' : 'measured'};
}

async function build() {
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL ?? 'postgresql://swmusic:swmusic_local_only@127.0.0.1:54329/swmusic',
    connectionTimeoutMillis: 5000
  });
  let snapshot: ReportNumbers;

  try {
    const client = await pool.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await client.query("SET LOCAL TIME ZONE 'UTC'");
      const {rows: [publicRow]} = await client.query(queries.lb_inventory_v1, [publicDataset, 'public_dataset']);
      const {rows: [fixtureRow]} = await client.query(queries.lb_inventory_v1, ['lb_oct_2026_subset', 'synthetic_fixture']);
      const {rows: syntheticCohorts} = await client.query(queries.lb_w1_v1, [syntheticDataset, 'synthetic']);
      const publicCohorts = publicRow ? (await client.query(queries.lb_w1_v1, [publicDataset, 'public_dataset'])).rows : [];
      const publicSegments = publicRow ? (await client.query(queries.lb_public_segments_v1, [publicDataset])).rows : [];
      const {rows: [playback]} = await client.query(queries.playback_synthetic_inventory_v1, [syntheticDataset]);
      const {rows: [ttfa]} = await client.query(queries.playback_synthetic_ttfa_v1, [syntheticDataset]);
      const {rows: [activeRun]} = await client.query(queries.synthetic_manifest_v1, [syntheticDataset]);
      const onlineShelves = await getCuratedShelves(client.query.bind(client));
      await client.query('COMMIT');

      const reviewedIds = new Set(onlineShelves.flatMap((shelf) => shelf.tracks.map((track) => track.id)));
      const audioShelves = [...onlineShelves.map((shelf) => shelf.tracks.filter(isInAppTrack)),
        ...openCatalogShelves.map((shelf) => shelf.tracks.filter((track) => !reviewedIds.has(track.id)))];
      const visible = [...audioShelves.flatMap((tracks) => tracks.slice(0, 16)),
        ...ALL_CURATED_SHELVES.flatMap((shelf) => shelf.tracks.filter((track) => track.provider === 'youtube'))];
      const byKey = new Map(visible.map((track) => [`${track.provider}:${track.id}`, track]));
      const unique = [...byKey.values()];
      const native = unique.filter(isInAppTrack);
      const eligible = native.filter((track) => track.analytics_allowed === true &&
        (track.provider === 'audius' || track.provider === 'jamendo' || track.provider === 'incompetech'));

      const publicFilter = {dataset_id: publicDataset, scope: 'checksum-verified official dump, aggregate only', license: 'CC0-1.0',
        window_start: publicRow?.window_start ?? null, window_end: publicRow?.window_end ?? null};
      const fitFilter = {dataset_id: syntheticDataset, timezone: 'UTC', anchor: 'first observed listen', return_window: '[7d, 14d)', min_observation_days: 14};
      const ttfaFilter = {dataset_id: syntheticDataset, is_started: true, condition: 'ttfa_ms >= 0', scope: 'active generator run, reducer facts'};
      const numbers: ReportNumbers['numbers'] = {
        catalog_coverage: metric(unique.length ? 100 * eligible.length / unique.length : null, 'catalog_metadata', unique.length,
          {eligible_tracks: eligible.length, native_tracks: native.length, external_link_tracks: unique.length - native.length,
            scope: 'guest Discover track shelves', per_audio_shelf_limit: 16, dedup: 'provider and track ID', excludes_personal_library: true},
          'discovery_playback_coverage_v1', 'percent'),
        public_listens: metric(publicRow?.valid_listens ?? null, 'public_dataset', publicRow?.total_raw_lines ?? null,
          publicFilter, 'lb_inventory_v1', 'listens'),
        public_accounts: metric(publicRow?.distinct_accounts ?? null, 'public_dataset', publicRow?.valid_listens ?? null,
          publicFilter, 'lb_inventory_v1', 'accounts'),
        fixture_listens: metric(fixtureRow?.valid_listens ?? null, 'synthetic_fixture', fixtureRow?.total_raw_lines ?? null,
          {dataset_id: 'lb_oct_2026_subset', purpose: 'software regression fixture'}, 'lb_inventory_v1', 'listens'),
        synthetic_playback_facts: metric(playback.fact_count, 'synthetic', playback.fact_count,
          {dataset_id: syntheticDataset, scope: 'active generator run, reducer facts'}, 'playback_synthetic_inventory_v1', 'plays'),
        synthetic_ttfa_p50: metric(ttfa.p50_ms, 'synthetic', ttfa.eligible_count, ttfaFilter, 'playback_synthetic_ttfa_v1', 'ms'),
        synthetic_ttfa_p95: metric(ttfa.p95_ms, 'synthetic', ttfa.eligible_count, ttfaFilter, 'playback_synthetic_ttfa_v1', 'ms'),
        beta_product_metrics: {
          ...metric(null, 'real_beta', null, {publication: 'pending verified provenance, consent and sample'}, 'beta_publication_gate_v1', 'percent'),
          status: 'withheld'
        }
      };

      const validationPath = 'reports/synthetic-validation.json';
      if (activeRun && existsSync(validationPath)) {
        const validation: SyntheticValidation = JSON.parse(readFileSync(validationPath, 'utf8'));
        if (validation.data_origin !== 'synthetic' || validation.dataset_id !== syntheticDataset ||
          validation.run_id !== activeRun?.run_id || validation.source_output_sha256 !== activeRun?.output_sha256) {
          throw new Error('Synthetic validation does not match the active database manifest. Run data:validate:synthetic for this database.');
        }
        const effectFilter = {dataset_id: syntheticDataset, run_id: validation.run_id,
          output_sha256: validation.source_output_sha256, source_query_id: validation.query_id, confidence_level: confidenceLevel};
        for (const effect of validation.effects) {
          const scale = effect.unit.startsWith('probability') ? 100 : 1;
          const unit = effect.unit === 'ms' ? 'ms' : effect.unit === 'probability' ? 'percentage_points' : 'percentage_points_per_second';
          numbers[`synthetic_effect_${effect.name}`] = metric(effect.estimate * scale, 'synthetic',
            effect.n_treatment + effect.n_control, {...effectFilter, effect: effect.name,
              true_effect: Number((effect.true_effect * scale).toFixed(3)),
              ci_low: Number((effect.lower_95 * scale).toFixed(3)), ci_high: Number((effect.upper_95 * scale).toFixed(3)),
              clusters: effect.clusters}, 'synthetic_effect_validation_v1', unit);
        }
        for (const name of ['formula_minimum_sample', 'planted_effect', 'negative_control']) {
          const simulation = validation.method_simulations[name] as {rejection_rate_05: number; coverage_95: number;
            n_per_arm: number; repetitions: number; true_effect: number; seed: number};
          numbers[`synthetic_simulation_${name}`] = metric(simulation.rejection_rate_05 * 100, 'synthetic',
            simulation.repetitions, {...effectFilter, scenario: name, n_per_arm: simulation.n_per_arm,
              coverage_pct: simulation.coverage_95 * 100, true_effect: simulation.true_effect,
              alpha: validation.power.alpha, target_power: validation.power.target_power, seed: simulation.seed},
            'synthetic_effect_validation_v1', 'percent');
        }
      }

      const publicW1Filter = {...publicFilter, timezone: 'UTC', washout_days: 14,
        anchor: 'first observed listen after washout', return_window: '[7d, 14d)', min_sample: minimumPublicGroup};
      for (const cohort of publicCohorts) {
        const {cohort_week, total_cohort_users, n_eligible_14d_users, n_returned_w1_users, n_right_censored_excluded} = cohort;
        const enough = n_eligible_14d_users >= minimumPublicGroup;
        const entry = metric(enough ? cohort.w1_return_rate_pct : null, 'public_dataset', n_eligible_14d_users,
          {...publicW1Filter, cohort_week, total_accounts: total_cohort_users,
            returned_accounts: enough ? n_returned_w1_users : null, right_censored_accounts: n_right_censored_excluded,
            ...enough && wilson(n_returned_w1_users, n_eligible_14d_users)}, 'lb_w1_v1', 'percent');
        numbers[`public_w1_${cohort_week}`] = enough ? entry : {...entry, status: 'withheld'};
      }
      for (const segment of publicSegments) {
        const enough = segment.accounts >= minimumPublicGroup;
        const publicN = publicRow.distinct_accounts;
        const label = String(segment.behavioral_segment).split(' (')[0].trim().toLowerCase().replace(/[^a-z]+/g, '_');
        const entry = metric(enough ? 100 * segment.accounts / publicN : null, 'public_dataset', publicN,
          {...publicFilter, segment: segment.behavioral_segment, segment_accounts: enough ? segment.accounts : null,
            min_segment_accounts: minimumPublicGroup, ...enough && wilson(segment.accounts, publicN)},
          'lb_public_segments_v1', 'percent');
        numbers[`public_segment_${label}`] = enough ? entry : {...entry, status: 'withheld'};
      }

      let totalEligible = 0;
      let totalReturned = 0;
      let totalExcluded = 0;
      for (const cohort of syntheticCohorts) {
        const {cohort_week, total_cohort_users, n_eligible_14d_users, n_returned_w1_users, n_right_censored_excluded} = cohort;
        totalEligible += n_eligible_14d_users;
        totalReturned += n_returned_w1_users;
        totalExcluded += n_right_censored_excluded;
        numbers[`synthetic_w1_${cohort_week}`] = metric(cohort.w1_return_rate_pct, 'synthetic', n_eligible_14d_users,
          {...fitFilter, cohort_week, total_accounts: total_cohort_users, returned_accounts: n_returned_w1_users,
            right_censored_accounts: n_right_censored_excluded}, 'lb_w1_v1', 'percent');
      }
      numbers.synthetic_w1_all = metric(totalEligible ? 100 * totalReturned / totalEligible : null, 'synthetic', totalEligible,
        {...fitFilter, returned_accounts: totalReturned, right_censored_accounts: totalExcluded}, 'lb_w1_v1', 'percent');
      snapshot = {schema_version: 1, generated_at: generatedAt, queries, numbers};
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }

  mkdirSync(dirname(numbersPath), {recursive: true});
  writeFileSync(numbersPath, `${JSON.stringify(snapshot, null, 2)}\n`);
  writeFileSync(reportPath, renderReport(snapshot));
  console.log(`Built ${numbersPath} and ${reportPath} from read-only PostgreSQL queries.`);
}

void build().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
