// scripts/generate-synthetic-data.ts
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {buildSyntheticPlayback, reduceSyntheticPlayback, syntheticConfig, syntheticUuid} from './synthetic-playback';

// Deterministic Mulberry32 PRNG
function createPrng(seed: number) {
  let a = seed >>> 0;
  return function next(): number {
    let t = (a += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface TrackInfo {
  recordingKey: string;
  trackName: string;
  artistKey: string;
  artistName: string;
  releaseName: string;
  recordingMbid: string;
  artistMbid: string;
  genre: string;
  durationMs: number;
}

// 15 Fictional artists with distinct styles
const ARTISTS = [
  { name: 'Aurora Pulse', genre: 'Electronic', mbid: '8f01a001-e234-4001-a001-000000000001' },
  { name: 'Lo-Fi Raindrops', genre: 'Lo-Fi', mbid: '8f01a002-e234-4001-a002-000000000002' },
  { name: 'Midnight Highway', genre: 'Synthwave', mbid: '8f01a003-e234-4001-a003-000000000003' },
  { name: 'Velvet Echoes', genre: 'Indie Pop', mbid: '8f01a004-e234-4001-a004-000000000004' },
  { name: 'Neon Horizon', genre: 'Cyberpunk', mbid: '8f01a005-e234-4001-a005-000000000005' },
  { name: 'Acoustic Solitude', genre: 'Folk', mbid: '8f01a006-e234-4001-a006-000000000006' },
  { name: 'Cosmic Drift', genre: 'Ambient', mbid: '8f01a007-e234-4001-a007-000000000007' },
  { name: 'Urban Shadows', genre: 'Hip-Hop', mbid: '8f01a008-e234-4001-a008-000000000008' },
  { name: 'Blue Nocturne', genre: 'Jazz', mbid: '8f01a009-e234-4001-a009-000000000009' },
  { name: 'Electric Blossom', genre: 'Pop', mbid: '8f01a010-e234-4001-a010-000000000010' },
  { name: 'Deep Valley', genre: 'Country', mbid: '8f01a011-e234-4001-a011-000000000011' },
  { name: 'Solar Flare', genre: 'Rock', mbid: '8f01a012-e234-4001-a012-000000000012' },
  { name: 'Silver Strings', genre: 'Classical', mbid: '8f01a013-e234-4001-a013-000000000013' },
  { name: 'Retrograde Wave', genre: 'Chillwave', mbid: '8f01a014-e234-4001-a014-000000000014' },
  { name: 'Subtle Harmony', genre: 'Acoustic', mbid: '8f01a015-e234-4001-a015-000000000015' }
];

function generateCatalog(prng: () => number, count = 100): TrackInfo[] {
  const tracks: TrackInfo[] = [];
  const trackSuffixes = [
    'Night', 'Dreams', 'Whisper', 'Drive', 'Memories', 'Echo', 'Reflections', 'Sunrise',
    'Shadows', 'Illusion', 'Path', 'Breeze', 'Horizon', 'Stars', 'Waves', 'Journey'
  ];

  for (let i = 0; i < count; i++) {
    const artist = ARTISTS[i % ARTISTS.length];
    const suffix = trackSuffixes[Math.floor(prng() * trackSuffixes.length)];
    const trackNum = Math.floor(i / ARTISTS.length) + 1;
    const trackName = `${artist.genre} ${suffix} Pt. ${trackNum}`;
    const releaseName = `${artist.name} Collection Vol. ${Math.ceil(trackNum / 3)}`;
    const recordingMbid = syntheticUuid('synthetic-catalog', i);
    const durationMs = 150000 + Math.floor(prng() * 120000); // 2.5 - 4.5 minutes

    tracks.push({
      recordingKey: recordingMbid,
      trackName,
      artistKey: artist.mbid,
      artistName: artist.name,
      releaseName,
      recordingMbid,
      artistMbid: artist.mbid,
      genre: artist.genre,
      durationMs
    });
  }
  return tracks;
}

// Power-law sampling (Zipf-like distribution)
function samplePowerLaw(prng: () => number, length: number, exponent = 0.85): number {
  const r = prng();
  // Using inverse transform of continuous approximation
  const index = Math.floor(length * Math.pow(r, 1 / (1 - exponent)));
  return Math.max(0, Math.min(length - 1, index));
}

export async function generateSyntheticData(options: {
  seed?: number;
  numUsers?: number;
  outputListensPath?: string;
  datasetId?: string;
  importToDb?: boolean;
} = {}) {
  const seed = options.seed ?? syntheticConfig.seed;
  const numUsers = options.numUsers ?? syntheticConfig.users;
  const datasetId = options.datasetId ?? 'lb_synthetic_seeded';
  const outputPath = options.outputListensPath ?? path.resolve('data/extracts/synthetic_listens.listens');
  const importToDb = options.importToDb ?? true;

  console.log(`=== SW MUSIC DETERMINISTIC SYNTHETIC DATA GENERATOR ===`);
  console.log(`Seed: ${seed} | Users: ${numUsers} | Dataset ID: ${datasetId}`);

  const prng = createPrng(seed);
  const catalog = generateCatalog(prng, 100);

  const dayMs = 86400 * 1000;
  const windowStartMs = Date.parse(syntheticConfig.observationStart);
  const windowEndMs = windowStartMs + syntheticConfig.observationDays * dayMs;

  // Divide users into 4 onboarding cohorts across the first 4 weeks
  const listens: Array<{
    listened_at: number;
    user_name: string;
    track_metadata: {
      artist_name: string;
      track_name: string;
      release_name: string;
      mbid_mapping: {
        recording_mbid: string;
        artist_mbids: string[];
      };
      additional_info?: {
        listening_from?: string;
      };
    };
  }> = [];

  const personas = ['diverse_explorer', 'repeat_loyalist', 'at_risk_dormant', 'casual_steady'] as const;

  for (let u = 0; u < numUsers; u++) {
    const userName = `synth_user_${String(u + 1).padStart(3, '0')}`;
    const cohortWeek = u % 4; // 0, 1, 2, 3 (weeks 1 to 4)
    const persona = personas[Math.floor(u / 4) % personas.length];

    // User first seen during their cohort week
    const firstSeenOffsetDays = cohortWeek * 7 + (prng() * 5);
    const firstSeenMs = windowStartMs + firstSeenOffsetDays * dayMs;

    // Favorite tracks for repeat loyalists or personas
    const favoriteTracks = [
      catalog[samplePowerLaw(prng, catalog.length)],
      catalog[samplePowerLaw(prng, catalog.length)],
      catalog[samplePowerLaw(prng, catalog.length)]
    ];

    let targetListens = 15;
    let maxListenDayOffset = 55; // stays active up to day 55-60

    if (persona === 'diverse_explorer') {
      targetListens = 20 + Math.floor(prng() * 20); // 20-40 listens
      maxListenDayOffset = 52 + Math.floor(prng() * 8); // active in week 8 (recency <= 7 days)
    } else if (persona === 'repeat_loyalist') {
      targetListens = 25 + Math.floor(prng() * 25); // 25-50 listens
      maxListenDayOffset = 52 + Math.floor(prng() * 8); // active in week 8 (recency <= 7 days)
    } else if (persona === 'at_risk_dormant') {
      targetListens = 8 + Math.floor(prng() * 6); // 8-14 listens
      maxListenDayOffset = Math.min(cohortWeek * 7 + 10, 20); // stops after 10-20 days (recency > 10)
    } else {
      // casual_steady
      targetListens = 6 + Math.floor(prng() * 8); // 6-14 listens
      maxListenDayOffset = 30 + Math.floor(prng() * 25);
    }

    // Determine if this user returns in W1 [first + 7d, first + 14d)
    const returnsInW1 = prng() < syntheticConfig.w1ReturnProbabilities[cohortWeek];

    const userListenTimestamps: number[] = [];

    // First listen
    userListenTimestamps.push(firstSeenMs);

    // Initial onboarding listens (days 0-2)
    const initialCount = 2 + Math.floor(prng() * 3);
    for (let i = 1; i < initialCount; i++) {
      userListenTimestamps.push(firstSeenMs + prng() * 2 * dayMs + i * 3600 * 1000);
    }

    // W1 return listens if applicable
    if (returnsInW1) {
      const w1ReturnDay = 7 + prng() * 6; // between day 7.0 and 13.0
      userListenTimestamps.push(firstSeenMs + w1ReturnDay * dayMs);
      userListenTimestamps.push(firstSeenMs + w1ReturnDay * dayMs + 1800 * 1000);
    }

    // Subsequent listens spread across their active lifetime
    const remaining = targetListens - userListenTimestamps.length;
    for (let i = 0; i < remaining; i++) {
      // Generate routine listening outside W1 so its Bernoulli draw controls the W1 label.
      const historyEnd = Math.min(windowEndMs, Math.max(firstSeenMs + 7 * dayMs, windowStartMs + maxListenDayOffset * dayMs));
      const afterW1Start = firstSeenMs + 14 * dayMs;
      const lateWindow = Math.max(0, historyEnd - afterW1Start);
      const offset = prng() * (7 * dayMs + lateWindow);
      const ts = firstSeenMs + offset + (offset >= 7 * dayMs ? 7 * dayMs : 0);
      userListenTimestamps.push(ts);
    }

    // Sort timestamps
    userListenTimestamps.sort((a, b) => a - b);

    // Generate tracks according to persona
    for (const tsMs of userListenTimestamps) {
      let chosenTrack: TrackInfo;
      if (persona === 'repeat_loyalist') {
        if (prng() < 0.70) {
          chosenTrack = favoriteTracks[Math.floor(prng() * favoriteTracks.length)];
        } else {
          chosenTrack = catalog[samplePowerLaw(prng, catalog.length)];
        }
      } else if (persona === 'diverse_explorer') {
        // Uniform or broad choice to ensure high artist diversity
        chosenTrack = catalog[Math.floor(prng() * catalog.length)];
      } else {
        // Zipf power-law choice
        chosenTrack = catalog[samplePowerLaw(prng, catalog.length)];
      }

      listens.push({
        listened_at: Math.floor(tsMs / 1000),
        user_name: userName,
        track_metadata: {
          artist_name: chosenTrack.artistName,
          track_name: chosenTrack.trackName,
          release_name: chosenTrack.releaseName,
          mbid_mapping: {
            recording_mbid: chosenTrack.recordingMbid,
            artist_mbids: [chosenTrack.artistMbid]
          },
          additional_info: {
            listening_from: 'synthetic_generator'
          }
        }
      });
    }
  }

  // Sort all listens chronologically
  listens.sort((a, b) => a.listened_at - b.listened_at);

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  const generated = listens.map((listen) => JSON.stringify(listen)).join('\n') + '\n';
  fs.writeFileSync(outputPath, generated, 'utf-8');
  const listensSha256 = createHash('sha256').update(generated).digest('hex');
  const playback = buildSyntheticPlayback(datasetId, seed, numUsers, createPrng(seed ^ 0xc87b51d2));

  console.log(`Generated ${listens.length} synthetic listens across ${numUsers} users.`);
  console.log(`Saved to ${outputPath}`);

  if (!importToDb) {
    return {listensCount: listens.length, listensSha256, playbackSha256: playback.outputSha256};
  }

  // Import into PostgreSQL using the standard etl-listenbrainz script with LB_DATA_ORIGIN=synthetic
  console.log(`\nImporting dataset [${datasetId}] into PostgreSQL...`);
  const env = {
    ...process.env,
    LB_DATA_ORIGIN: 'synthetic',
    LB_SOURCE_NAME: `SW Music ${syntheticConfig.generatorVersion} (seed=${seed})`,
    LB_SOURCE_LICENSE: 'Synthetic CC0'
  };

  execFileSync(
    process.execPath,
    ['--env-file-if-exists=.env', '--import', 'tsx', 'scripts/etl-listenbrainz.ts', outputPath, datasetId],
    { stdio: 'inherit', env }
  );

  await reduceSyntheticPlayback(datasetId, playback, listensSha256);

  // Run offline recommender evaluation on the synthetic dataset
  console.log(`\nEvaluating recommender models on synthetic dataset [${datasetId}]...`);
  execFileSync(
    process.execPath,
    ['--env-file-if-exists=.env', '--import', 'tsx', 'scripts/evaluate-recommender.ts', datasetId],
    { stdio: 'inherit', env }
  );

  console.log(`\n=== DETERMINISTIC SYNTHETIC PIPELINE COMPLETE ===\n`);
  return {listensCount: listens.length, listensSha256, playbackSha256: playback.outputSha256};
}

if (process.argv[1]?.endsWith('generate-synthetic-data.ts') || process.argv[1]?.endsWith('generate-synthetic-data.js')) {
  void generateSyntheticData();
}
