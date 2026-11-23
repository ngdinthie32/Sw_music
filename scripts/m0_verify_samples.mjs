import fs from 'node:fs';
import path from 'node:path';

const API_BASE = 'https://api.audius.co/v1';
const APP_NAME = 'SWMusicM0';

async function fetchGenreTracks(genre, limit = 10) {
  try {
    const url = `${API_BASE}/tracks/trending?genre=${encodeURIComponent(genre)}&limit=${limit}&app_name=${APP_NAME}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    return json.data || [];
  } catch (err) {
    console.error(`Failed to fetch for genre ${genre}:`, err.message);
    return [];
  }
}

async function verifyStream(trackId) {
  try {
    const url = `${API_BASE}/tracks/${encodeURIComponent(trackId)}/stream?app_name=${APP_NAME}`;
    const start = Date.now();
    const res = await fetch(url, { method: 'HEAD', redirect: 'follow' });
    const latency = Date.now() - start;
    const contentType = res.headers.get('content-type') || '';
    const success = res.ok && contentType.includes('audio');
    return { success, status: res.status, contentType, latency };
  } catch (err) {
    return { success: false, status: 0, contentType: '', latency: 0, error: err.message };
  }
}

async function run() {
  console.log('Fetching sample tracks from Audius...');
  const genres = ['Electronic', 'Lo-Fi', 'Hip-Hop', 'Pop', 'Ambient', 'Rock'];
  const allTracks = [];

  for (const g of genres) {
    const tracks = await fetchGenreTracks(g, 8);
    for (const t of tracks) {
      allTracks.push({ ...t, query_genre: g });
    }
  }

  console.log(`Retrieved ${allTracks.length} tracks. Testing streams...`);
  const results = [];

  for (let i = 0; i < allTracks.length; i++) {
    const t = allTracks[i];
    const streamRes = await verifyStream(t.id);
    console.log(`[${i + 1}/${allTracks.length}] ${t.title} (${t.user?.name}) -> HTTP ${streamRes.status} (${streamRes.latency}ms)`);
    results.push({
      track_id: t.id,
      title: `"${(t.title || '').replace(/"/g, '""')}"`,
      artist: `"${(t.user?.name || '').replace(/"/g, '""')}"`,
      genre: t.genre || t.query_genre,
      is_streamable: t.is_streamable ?? true,
      is_stream_gated: t.is_stream_gated ?? false,
      play_success: streamRes.success,
      tested_device: 'Node/HTTP-HEAD',
      latency_ms: streamRes.latency,
      notes: streamRes.success ? `Stream OK (${streamRes.contentType})` : `Failed: HTTP ${streamRes.status}`
    });
  }

  const csvHeader = 'track_id,title,artist,genre,is_streamable,is_stream_gated,play_success,tested_device,latency_ms,notes\n';
  const csvRows = results.map(r => 
    `${r.track_id},${r.title},${r.artist},${r.genre},${r.is_streamable},${r.is_stream_gated},${r.play_success},${r.tested_device},${r.latency_ms},${r.notes}`
  ).join('\n');

  const outDir = path.resolve('data/m0');
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'tracks_sample.csv'), csvHeader + csvRows, 'utf8');

  const successCount = results.filter(r => r.play_success).length;
  console.log(`\nCompleted! ${successCount}/${results.length} tracks streamable. Saved to data/m0/tracks_sample.csv`);
}

run();
