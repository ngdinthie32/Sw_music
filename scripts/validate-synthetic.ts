import {mkdir, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import pg from 'pg';

type Playback = {
  user_key: string; provider: string; context_id: string;
  is_started: boolean; is_completed: boolean; is_hard_skip: boolean;
  ttfa_ms: number | null;
};
type Effect = {name: string; true_effect: number; estimate: number | null; lower_95: number | null;
  upper_95: number | null; n_treatment: number; n_control: number; clusters: number;
  covers_ground_truth: boolean | null; significant_05: boolean | null; unit: string};
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const mean = (values: number[]) => sum(values) / values.length;

function difference(rows: Playback[], name: string, target: number, unit: string,
  group: (row: Playback) => boolean | undefined, value: (row: Playback) => number): Effect {
  const treated = rows.filter((row) => group(row) === true);
  const control = rows.filter((row) => group(row) === false);
  const clusters = new Map<string, number>();
  if (treated.length && control.length) {
    const m1 = mean(treated.map(value));
    const m0 = mean(control.map(value));
    for (const row of rows) {
      const arm = group(row);
      if (arm === undefined) continue;
      const residual = arm ? (value(row) - m1) / treated.length : -(value(row) - m0) / control.length;
      clusters.set(row.user_key, (clusters.get(row.user_key) ?? 0) + residual);
    }
    const estimate = m1 - m0;
    const variance = clusters.size > 1 ? clusters.size / (clusters.size - 1) * sum([...clusters.values()].map((x) => x * x)) : NaN;
    const margin = 1.96 * Math.sqrt(variance);
    const lower = estimate - margin;
    const upper = estimate + margin;
    return {name, true_effect: target, estimate, lower_95: lower, upper_95: upper,
      n_treatment: treated.length, n_control: control.length, clusters: clusters.size,
      covers_ground_truth: lower <= target && upper >= target, significant_05: lower > 0 || upper < 0, unit};
  }
  return {name, true_effect: target, estimate: null, lower_95: null, upper_95: null, n_treatment: treated.length,
    n_control: control.length, clusters: clusters.size, covers_ground_truth: null, significant_05: null, unit};
}

function skipSlope(rows: Playback[], target: number): Effect {
  const groups = [rows.filter((row) => row.context_id.includes(':control:')),
    rows.filter((row) => row.context_id.includes(':treatment:'))];
  const slopes = groups.map((group) => {
    const xMean = mean(group.map((row) => row.ttfa_ms! / 1000));
    const yMean = mean(group.map((row) => Number(row.is_hard_skip)));
    return {group, xMean, yMean};
  });
  let denominator = 0;
  let numerator = 0;
  for (const {group, xMean, yMean} of slopes) for (const row of group) {
    const dx = row.ttfa_ms! / 1000 - xMean;
    denominator += dx * dx;
    numerator += dx * (Number(row.is_hard_skip) - yMean);
  }
  const estimate = numerator / denominator;
  const scores = new Map<string, number>();
  for (const {group, xMean, yMean} of slopes) for (const row of group) {
    const dx = row.ttfa_ms! / 1000 - xMean;
    const residual = Number(row.is_hard_skip) - yMean - estimate * dx;
    scores.set(row.user_key, (scores.get(row.user_key) ?? 0) + dx * residual / denominator);
  }
  const variance = scores.size / (scores.size - 1) * sum([...scores.values()].map((x) => x * x));
  const margin = 1.96 * Math.sqrt(variance);
  return {name: 'early_skip_probability_per_second_ttfa', true_effect: target, estimate,
    lower_95: estimate - margin, upper_95: estimate + margin,
    n_treatment: rows.length, n_control: 0, clusters: scores.size,
    covers_ground_truth: estimate - margin <= target && estimate + margin >= target,
    significant_05: estimate - margin > 0 || estimate + margin < 0, unit: 'probability_per_second'};
}

function prng(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function repeatedExperiment(p0: number, uplift: number, nPerArm: number, seed: number) {
  const random = prng(seed);
  let covered = 0;
  let rejected = 0;
  const repetitions = 200;
  for (let replicate = 0; replicate < repetitions; replicate++) {
    let control = 0, treatment = 0;
    for (let index = 0; index < nPerArm; index++) {
      control += Number(random() < p0);
      treatment += Number(random() < p0 + uplift);
    }
    const pc = control / nPerArm, pt = treatment / nPerArm;
    const effect = pt - pc;
    const margin = 1.96 * Math.sqrt(pc * (1 - pc) / nPerArm + pt * (1 - pt) / nPerArm);
    covered += Number(effect - margin <= uplift && effect + margin >= uplift);
    rejected += Number(effect - margin > 0 || effect + margin < 0);
  }
  return {repetitions, n_per_arm: nPerArm, true_effect: uplift, coverage_95: covered / repetitions,
    rejection_rate_05: rejected / repetitions, seed,
    process: 'independent Bernoulli method simulation, separate from raw-event reducer validation'};
}

export async function validateSynthetic() {
  const pool = new pg.Pool({connectionString: process.env.DATABASE_URL ?? 'postgresql://swmusic:swmusic_local_only@127.0.0.1:54329/swmusic'});
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const datasetId = process.argv[2] ?? 'lb_synthetic_seeded';
    const {rows: [manifest]} = await client.query(`SELECT run_id, generator_version, config, output_sha256,
      ground_truth, observed_dq FROM dw.synthetic_run_manifests WHERE dataset_id = $1 AND is_active`, [datasetId]);
    if (!manifest) throw new Error('No active reducer-backed synthetic run is available.');
    const {rows} = await client.query<Playback>(`SELECT pseudonymous_user_key AS user_key, provider, context_id,
      is_started, is_completed, is_hard_skip, ttfa_ms FROM dw.fact_playback
      WHERE data_origin = 'synthetic' AND context_id LIKE $1 AND is_finalized
      ORDER BY play_id`, [`synthetic:${manifest.run_id}:%`]);
    const started = rows.filter((row) => row.is_started && row.ttfa_ms !== null);
    const conf = manifest.config;
    const effects = [
      difference(started, 'completion_treatment_uplift', conf.treatmentCompletionUplift, 'probability',
        (row) => row.context_id.includes(':treatment:'), (row) => Number(row.is_completed)),
      difference(started, 'jamendo_ttfa_shift', conf.jamendoTtfaShiftMs, 'ms',
        (row) => row.provider === 'jamendo' ? true : row.provider === 'audius' ? false : undefined, (row) => row.ttfa_ms!),
      skipSlope(started, conf.earlySkipProbabilityPerSecondTtfa),
      difference(started, 'negative_local_ttfa_shift', conf.localTtfaShiftMs, 'ms',
        (row) => row.provider === 'local' ? true : row.provider === 'audius' ? false : undefined, (row) => row.ttfa_ms!),
      difference(started, 'negative_random_tag_completion', 0, 'probability',
        (row) => row.context_id.endsWith(':y'), (row) => Number(row.is_completed))
    ];
    const p0 = conf.controlCompletionRate;
    const p1 = p0 + conf.treatmentCompletionUplift;
    const pBar = (p0 + p1) / 2;
    const nRequired = Math.ceil((1.96 * Math.sqrt(2 * pBar * (1 - pBar)) +
      0.841621 * Math.sqrt(p0 * (1 - p0) + p1 * (1 - p1))) ** 2 / (p1 - p0) ** 2);
    const actualPerArm = Math.floor(conf.users / 2);
    const formulaSample = repeatedExperiment(p0, p1 - p0, nRequired, conf.seed);
    const planted = repeatedExperiment(p0, p1 - p0, actualPerArm, conf.seed);
    const negative = repeatedExperiment(p0, 0, actualPerArm, conf.seed + 1);
    const report = {
      report_version: 1, data_origin: 'synthetic', run_at: new Date().toISOString(),
      dataset_id: datasetId, run_id: manifest.run_id, generator_version: manifest.generator_version,
      source_output_sha256: manifest.output_sha256, analyzed_fact_count: rows.length,
      query_id: 'synthetic_reducer_effects_v1', filters: {data_origin: 'synthetic', run_id: manifest.run_id,
        effect_eligibility: 'is_started AND is_finalized AND ttfa_ms IS NOT NULL'},
      method: 'two-sided normal 95% confidence intervals with standard errors clustered by synthetic user',
      effects,
      power: {alpha: 0.05, target_power: 0.8, planned_completion_uplift: p1 - p0,
        required_independent_units_per_arm: nRequired,
        design_independent_units_per_arm: actualPerArm,
        assumption: 'independent user outcomes, balanced two-arm allocation, normal two-proportion approximation'},
      method_simulations: {formula_minimum_sample: formulaSample, planted_effect: planted, negative_control: negative,
        acceptance: {coverage_95: [0.9, 0.99], minimum_power: 0.8, maximum_false_positive_rate: 0.07},
        passes: planted.coverage_95 >= 0.9 && planted.coverage_95 <= 0.99 &&
          negative.coverage_95 >= 0.9 && negative.coverage_95 <= 0.99 &&
          planted.rejection_rate_05 >= 0.8 && negative.rejection_rate_05 <= 0.07},
      raw_reducer_dq: manifest.observed_dq,
      limits: ['User assignment in raw simulation is deterministic and balanced.',
        'Confidence-interval calibration repeats an independent Bernoulli method simulation, not 200 complete ETL runs.',
        'Provider latency contrasts compare group means. The planted value is an additive shift.',
        'These results validate a controlled method and contain no SW Music beta product result.']
    };
    await client.query('COMMIT');
    await mkdir('reports', {recursive: true});
    await writeFile('reports/synthetic-validation.json', JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({report: 'reports/synthetic-validation.json',
      source_sha256: report.source_output_sha256, facts: rows.length,
      effects: effects.map(({name, estimate, lower_95, upper_95, covers_ground_truth, significant_05}) =>
        ({name, estimate, lower_95, upper_95, covers_ground_truth, significant_05})),
      simulation_passes: report.method_simulations.passes,
      audit_sha256: createHash('sha256').update(JSON.stringify(effects)).digest('hex')}, null, 2));
    return report;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await validateSynthetic();
