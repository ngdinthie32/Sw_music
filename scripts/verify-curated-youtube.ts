import { OFFICIAL_YOUTUBE_ID_MAP, resolveOfficialYouTubeId } from '../packages/contracts/src/youtube';
import { ALL_CURATED_SHELVES } from '../apps/web/src/data/curatedTracks';
import { CURATED_ALBUMS } from '../apps/web/src/data/curatedAlbums';

interface VideoCheckItem {
  source: string;
  originalId: string;
  resolvedId: string;
  declaredTitle: string;
  declaredArtist: string;
}

const items: VideoCheckItem[] = [];
const seenIds = new Set<string>();

// 1. Curated Tracks
for (const shelf of ALL_CURATED_SHELVES) {
  for (const track of shelf.tracks) {
    if (track.youtube_id) {
      items.push({
        source: `curatedTrack (${shelf.id})`,
        originalId: track.youtube_id,
        resolvedId: resolveOfficialYouTubeId(track.youtube_id),
        declaredTitle: track.title,
        declaredArtist: track.artist
      });
    }
  }
}

// 2. Curated Albums
for (const album of CURATED_ALBUMS) {
  for (const track of album.tracks) {
    if (track.provider === 'youtube' && track.provider_track_id) {
      items.push({
        source: `curatedAlbum (${album.release_id} / #${track.track_number})`,
        originalId: track.provider_track_id,
        resolvedId: resolveOfficialYouTubeId(track.provider_track_id),
        declaredTitle: track.title,
        declaredArtist: track.artist
      });
    }
  }
}

// 3. Directly in OFFICIAL_YOUTUBE_ID_MAP values
for (const [key, mappedId] of Object.entries(OFFICIAL_YOUTUBE_ID_MAP)) {
  items.push({
    source: `OFFICIAL_YOUTUBE_ID_MAP target [${key}]`,
    originalId: key,
    resolvedId: mappedId,
    declaredTitle: `[Mapped: ${key}]`,
    declaredArtist: ''
  });
}

console.log(`Checking ${items.length} YouTube catalog items...`);

async function checkOEmbed(item: VideoCheckItem) {
  const url = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${item.resolvedId}&format=json`;
  try {
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      return { item, status: res.status, error: `HTTP ${res.status}` };
    }
    const data = await res.json() as { title?: string; author_name?: string };
    return { item, status: 200, title: data.title ?? '', author: data.author_name ?? '' };
  } catch (err) {
    return { item, status: 0, error: (err as Error).message };
  }
}

async function run() {
  const failed: any[] = [];
  const suspicious: any[] = [];
  const valid: any[] = [];

  // Batch concurrent checks
  const batchSize = 10;
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const results = await Promise.all(batch.map(checkOEmbed));
    for (const r of results) {
      if (r.status !== 200) {
        failed.push(r);
        console.error(`❌ [${r.status}] ${r.item.resolvedId} (Orig: ${r.item.originalId}) - ${r.item.declaredTitle} - ${r.item.source}: ${r.error}`);
      } else {
        // Check title similarity or non-music keywords
        const actualLower = (r.title ?? '').toLowerCase();
        const declLower = r.item.declaredTitle.toLowerCase();
        // Just report for review
        valid.push(r);
      }
    }
  }

  console.log(`\n=== SUMMARY ===`);
  console.log(`Total: ${items.length}`);
  console.log(`Valid: ${valid.length}`);
  console.log(`Failed (Dead / Embed-Disabled): ${failed.length}`);

  const failedShelves = failed.filter(f => f.item.source.startsWith('curatedTrack'));
  const failedAlbums = failed.filter(f => f.item.source.startsWith('curatedAlbum'));
  const failedMap = failed.filter(f => f.item.source.startsWith('OFFICIAL_YOUTUBE_ID_MAP'));

  console.log(`\n-- Failed Curated Tracks (${failedShelves.length}) --`);
  for (const f of failedShelves) {
    console.log(`[${f.status}] ${f.item.resolvedId} - ${f.item.declaredTitle} (${f.item.declaredArtist}) - ${f.error}`);
  }

  console.log(`\n-- Failed Mapped IDs (${failedMap.length}) --`);
  for (const f of failedMap) {
    console.log(`[${f.status}] ${f.item.resolvedId} - ${f.item.declaredTitle} - ${f.error}`);
  }

  console.log(`\n-- Failed Curated Album Tracks (${failedAlbums.length}) --`);
  for (const f of failedAlbums) {
    console.log(`[${f.status}] ${f.item.resolvedId} - ${f.item.source} - ${f.item.declaredTitle} (${f.item.declaredArtist})`);
  }
}

run();
