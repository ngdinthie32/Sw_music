import {createHash, createHmac} from 'node:crypto';
import {createReadStream, globSync, realpathSync, statSync} from 'node:fs';
import {mkdir, open, rename, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';

export const publicSamplePath = path.resolve('data/extracts/listenbrainz_public.listens');
export const publicManifestPath = path.resolve('data/extracts/listenbrainz_public.manifest.json');
export const publicDatasetId = 'lb_public_dump_v1';
export const officialSource = 'https://listenbrainz.org/data/';
const maxSampleRows = 250_000;
const maxWindowDays = 366;
const dayMs = 86_400_000;
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

type DumpListen = {
  listened_at: number;
  user_name: string;
  track_metadata: {
    track_name: string;
    artist_name: string;
    release_name?: string;
    mbid_mapping?: {recording_mbid?: string; artist_mbids?: string[]};
    additional_info?: {recording_mbid?: string; artist_mbids?: string[]};
  };
};

function parseListen(line: string): DumpListen | undefined {
  try {
    const record: DumpListen = JSON.parse(line);
    if (!Number.isSafeInteger(record?.listened_at) || record.listened_at <= 0 ||
      typeof record.user_name !== 'string' || !record.user_name.trim() ||
      typeof record.track_metadata?.track_name !== 'string' || !record.track_metadata.track_name.trim() ||
      typeof record.track_metadata.artist_name !== 'string' || !record.track_metadata.artist_name.trim()) return;
    return record;
  } catch {
    return;
  }
}

function validatedDate(value: string | undefined, variable: string): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw new Error(`${variable} must be a UTC calendar date (YYYY-MM-DD).`);
  }
  if (variable === 'LB_WINDOW_START') {
    const utcDay = new Date(`${value}T00:00:00Z`).getUTCDay();
    if (utcDay !== 1) {
      throw new Error('LB_WINDOW_START must be a Monday (YYYY-MM-DD) in UTC.');
    }
  }
  return value;
}

function activityBand(count: number) {
  return count < 10 ? 'low' : count < 100 ? 'medium' : 'high';
}

export async function preparePublicSample(inputDirectory: string, env = process.env) {
  const dumpName = env.LB_DUMP_NAME?.trim();
  if (!dumpName || !/^listenbrainz-listens-dump-\d+-\d{8}-\d{6}-full$/.test(dumpName)) {
    throw new Error('LB_DUMP_NAME must identify the official full listens dump directory.');
  }
  const observationStart = validatedDate(env.LB_WINDOW_START, 'LB_WINDOW_START');
  const observationEnd = validatedDate(env.LB_WINDOW_END, 'LB_WINDOW_END');
  const downloadedAt = validatedDate(env.LB_DOWNLOADED_AT, 'LB_DOWNLOADED_AT');
  const start = Date.parse(observationStart);
  const end = Date.parse(observationEnd);
  if (end - start < 35 * dayMs || end - start > maxWindowDays * dayMs ||
      Date.parse(downloadedAt) < end || Date.parse(downloadedAt) > Date.now()) {
    throw new Error('Use a complete 35–366 day observation interval preceding the download date.');
  }
  const seed = env.LB_SAMPLE_SEED ?? '42';
  const rate = Number(env.LB_SAMPLE_RATE ?? '0.01');
  if (!/^\d{1,10}$/.test(seed) || rate <= 0 || rate > 1 || !Number.isFinite(rate)) {
    throw new Error('Use an integer LB_SAMPLE_SEED and an LB_SAMPLE_RATE in (0, 1].');
  }
  const keyHex = env.LB_PSEUDONYM_KEY;
  if (!keyHex || !/^[a-f\d]{64}$/i.test(keyHex)) {
    throw new Error('Set LB_PSEUDONYM_KEY to a private 32-byte hex key.');
  }
  const key = Buffer.from(keyHex, 'hex');
  const dumpDirectory = realpathSync(inputDirectory);
  const rawDirectory = realpathSync('data/raw');
  const location = path.relative(rawDirectory, dumpDirectory);
  if (!location || path.isAbsolute(location) || location === '..' || location.startsWith(`..${path.sep}`)) {
    throw new Error('Extract the archive under ignored data/raw and pass the extracted listens directory.');
  }
  const monthOf = (date: Date) => `${date.getUTCFullYear()}/${date.getUTCMonth() + 1}.listens`;
  const month = new Date(start);
  month.setUTCDate(1);
  const files: Array<{relative: string; absolute: string}> = [];
  const available = new Set(globSync('*/*.listens', {cwd: dumpDirectory}).map((name) => name.replaceAll('\\', '/')));
  while (month.getTime() < end) {
    const relative = monthOf(month);
    if (!available.has(relative)) throw new Error(`Missing monthly dump member ${relative}.`);
    const absolute = realpathSync(path.join(dumpDirectory, relative));
    const memberPath = path.relative(dumpDirectory, absolute);
    if (path.isAbsolute(memberPath) || memberPath === '..' || memberPath.startsWith(`..${path.sep}`) ||
      !statSync(absolute).isFile()) throw new Error('Unexpected dump member path.');
    files.push({relative, absolute});
    month.setUTCMonth(month.getUTCMonth() + 1);
  }

  const pseudonym = (name: string) => `lb_${createHmac('sha256', key)
    .update(JSON.stringify([publicDatasetId, dumpName, name.trim().toLowerCase()])).digest('hex').slice(0, 32)}`;
  const counts = new Map<string, number>();
  const strata = {low: {population: 0, selected: 0}, medium: {population: 0, selected: 0}, high: {population: 0, selected: 0}};
  const inputHash = createHash('sha256');
  let rejectedInputLines = 0;
  for (const {relative, absolute} of files) {
    inputHash.update(`\0${relative}\0`);
    for await (const line of createInterface({input: createReadStream(absolute), crlfDelay: Infinity})) {
      inputHash.update(line).update('\n');
      const record = parseListen(line);
      if (!record) { rejectedInputLines++; continue; }
      const timestamp = record.listened_at * 1000;
      if (timestamp < start || timestamp >= end) continue;
      const user = pseudonym(record.user_name);
      counts.set(user, (counts.get(user) ?? 0) + 1);
    }
  }
  const selected = new Set<string>();
  let projectedRows = 0;
  for (const [user, count] of counts) {
    const band = activityBand(count);
    strata[band].population++;
    const draw = createHmac('sha256', key).update(JSON.stringify([seed, band, user])).digest().readUInt32BE() / 2 ** 32;
    if (draw >= rate) continue;
    selected.add(user);
    strata[band].selected++;
    projectedRows += count;
  }
  if (!projectedRows || projectedRows > maxSampleRows) {
    throw new Error(`Selected ${projectedRows} candidate rows. Adjust LB_SAMPLE_RATE to stay between 1 and ${maxSampleRows}.`);
  }

  const secondInputHash = createHash('sha256');
  const outputHash = createHash('sha256');
  const seen = new Set<string>();
  const temporary = `${publicSamplePath}.${process.pid}.tmp`;
  const temporaryManifest = `${publicManifestPath}.${process.pid}.tmp`;
  await mkdir(path.dirname(publicSamplePath), {recursive: true});
  let duplicateRows = 0;
  try {
    const output = await open(temporary, 'wx', 0o600);
    try {
      let batch = '';
      for (const {relative, absolute} of files) {
        secondInputHash.update(`\0${relative}\0`);
        for await (const line of createInterface({input: createReadStream(absolute), crlfDelay: Infinity})) {
          secondInputHash.update(line).update('\n');
          const record = parseListen(line);
          if (!record) continue;
          const timestamp = record.listened_at * 1000;
          if (timestamp < start || timestamp >= end) continue;
          const user = pseudonym(record.user_name);
          if (!selected.has(user)) continue;
          const {track_metadata: metadata} = record;
          const trackName = metadata.track_name.trim();
          const artistName = metadata.artist_name.trim();
          const releaseName = typeof metadata.release_name === 'string' ? metadata.release_name.trim() : undefined;
          const recMbid = [metadata.mbid_mapping?.recording_mbid, metadata.additional_info?.recording_mbid]
            .find((value) => typeof value === 'string' && uuid.test(value))?.toLowerCase();
          const rawArtistIds = metadata.mbid_mapping?.artist_mbids ?? metadata.additional_info?.artist_mbids;
          const artistIds = Array.isArray(rawArtistIds)
            ? rawArtistIds.filter((value) => typeof value === 'string' && uuid.test(value)).map((value) => value.toLowerCase())
            : [];
          const dedupKey = JSON.stringify([user, record.listened_at, recMbid || `${artistName.toLowerCase()}::${trackName.toLowerCase()}`]);
          if (seen.has(dedupKey)) { duplicateRows++; continue; }
          seen.add(dedupKey);
          const sanitized = JSON.stringify({
            listened_at: record.listened_at,
            pseudonymous_user_key: user,
            track_metadata: {artist_name: artistName, track_name: trackName, release_name: releaseName,
              mbid_mapping: {recording_mbid: recMbid, artist_mbids: artistIds}}
          }) + '\n';
          outputHash.update(sanitized);
          batch += sanitized;
          if (batch.length >= 64 * 1024) {
            await output.writeFile(batch);
            batch = '';
          }
        }
      }
      await output.writeFile(batch);
    } finally {
      await output.close();
    }
    const dumpChecksum = inputHash.digest('hex');
    if (dumpChecksum !== secondInputHash.digest('hex')) throw new Error('Dump members changed during sampling. Retry with an immutable input.');
    const manifest = {
      version: 1,
      dataset_id: publicDatasetId,
      source_url: officialSource,
      source_license: 'CC0 1.0 Universal',
      dump_name: dumpName,
      dump_date: dumpName.split('-')[4].replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'),
      downloaded_at: downloadedAt,
      input_files: files.map((file) => file.relative),
      input_sha256_lf: dumpChecksum,
      sample_sha256: outputHash.digest('hex'),
      observation_start: observationStart,
      observation_end_exclusive: observationEnd,
      sampling_method: 'account_prf_by_activity_band_v1',
      seed, rate, strata,
      selected_accounts: selected.size,
      sample_rows: seen.size,
      duplicate_sample_rows: duplicateRows,
      rejected_input_lines: rejectedInputLines,
      washout_days: 14,
      portfolio_sample_ready: selected.size >= 500 && seen.size >= 100_000
    };
    await writeFile(temporaryManifest, JSON.stringify(manifest, null, 2) + '\n', {mode: 0o600, flag: 'wx'});
    await rename(temporary, publicSamplePath);
    await rename(temporaryManifest, publicManifestPath);
    console.log(`Prepared ${manifest.sample_rows} listens from ${manifest.selected_accounts} accounts. Portfolio threshold met: ${manifest.portfolio_sample_ready}.`);
    return manifest;
  } finally {
    await rm(temporary, {force: true});
    await rm(temporaryManifest, {force: true});
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const inputDirectory = process.argv[2];
  if (!inputDirectory) throw new Error('Pass the path to the extracted monthly listens directory.');
  await preparePublicSample(inputDirectory);
}
