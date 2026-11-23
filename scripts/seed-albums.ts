// scripts/seed-albums.ts
import pg from 'pg';

const { Pool } = pg;

interface SeedTrack {
  recording_id: string;
  title: string;
  artist: string;
  duration_ms: number;
  disc_number: number;
  track_number: number;
  play_count: number;
}

interface SeedAlbum {
  release_id: string;
  title: string;
  artist: string;
  type: 'album' | 'ep' | 'single';
  release_date: string;
  cover_url: string;
  dominant_color_hex: string;
  tracks: SeedTrack[];
}

const SEED_ALBUMS: SeedAlbum[] = [
  {
    release_id: 'e8b5a001-7b02-4c22-b06f-123456789001',
    title: 'Night Owl Sessions',
    artist: 'Luna Horizon',
    type: 'album',
    release_date: '2024-05-15',
    cover_url:
      'https://val009.open-audio-validator.com/content/baeaaaiqsec2dfwddoq6lbbz3gor245unna6k242acos4sqntuw4n25dn6dpsc/480x480.jpg',
    dominant_color_hex: '#7E57C2',
    tracks: [
      {
        recording_id: 'a1000001-7b02-4c22-b06f-123456789001',
        title: 'Stale Cookies Still Taste Pretty Good',
        artist: 'Purrple Cat',
        duration_ms: 186000,
        disc_number: 1,
        track_number: 1,
        play_count: 520
      },
      {
        recording_id: 'a1000001-7b02-4c22-b06f-123456789002',
        title: 'Cold Coffee & Warm Blanket',
        artist: 'Luna Horizon',
        duration_ms: 172000,
        disc_number: 1,
        track_number: 2,
        play_count: 240
      },
      {
        recording_id: 'a1000001-7b02-4c22-b06f-123456789003',
        title: 'Midnight Stroll',
        artist: 'Luna Horizon',
        duration_ms: 194000,
        disc_number: 1,
        track_number: 3,
        play_count: 180
      },
      {
        recording_id: 'a1000001-7b02-4c22-b06f-123456789004',
        title: 'Sleeping In',
        artist: 'Luna Horizon',
        duration_ms: 160000,
        disc_number: 1,
        track_number: 4,
        play_count: 110
      },
      {
        recording_id: 'a1000001-7b02-4c22-b06f-123456789005',
        title: 'Rain On Windowpane',
        artist: 'Luna Horizon',
        duration_ms: 210000,
        disc_number: 1,
        track_number: 5,
        play_count: 95
      }
    ]
  },
  {
    release_id: 'e8b5a002-7b02-4c22-b06f-123456789002',
    title: 'Synthetic Dreams',
    artist: 'Neon Mirage',
    type: 'album',
    release_date: '2024-08-20',
    cover_url:
      'https://val012.open-audio-validator.com/content/baeaaaiqsedfcwrasripxf5oypr7xaj72neg5lv64e4pqqcvsiw4nb2mmmu4iq/480x480.jpg',
    dominant_color_hex: '#1DB954',
    tracks: [
      {
        recording_id: 'a2000002-7b02-4c22-b06f-123456789001',
        title: 'Elastic Illusions',
        artist: 'ShrivL',
        duration_ms: 231000,
        disc_number: 1,
        track_number: 1,
        play_count: 850
      },
      {
        recording_id: 'a2000002-7b02-4c22-b06f-123456789002',
        title: 'Cybernetic Horizon',
        artist: 'Neon Mirage',
        duration_ms: 205000,
        disc_number: 1,
        track_number: 2,
        play_count: 210
      },
      {
        recording_id: 'a2000002-7b02-4c22-b06f-123456789003',
        title: 'Digital Sunset',
        artist: 'Neon Mirage',
        duration_ms: 198000,
        disc_number: 1,
        track_number: 3,
        play_count: 160
      },
      {
        recording_id: 'a2000002-7b02-4c22-b06f-123456789004',
        title: 'Retrograde Pulse',
        artist: 'Neon Mirage',
        duration_ms: 220000,
        disc_number: 1,
        track_number: 4,
        play_count: 140
      }
    ]
  }
];

async function seed() {
  const pool = new Pool({
    connectionString:
      process.env.DATABASE_URL ??
      'postgresql://swmusic:swmusic_local_only@127.0.0.1:54329/swmusic'
  });

  try {
    console.log('--- SEEDING ALBUM AND RECORDING FIXTURES ---');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      for (const album of SEED_ALBUMS) {
        // 1. Upsert Release
        await client.query(
          `INSERT INTO app.releases (
            release_id, release_title, artist_name, release_type, release_date,
            cover_url, dominant_color_hex
          ) VALUES ($1, $2, $3, $4, $5, $6, $7)
          ON CONFLICT (release_id) DO UPDATE SET
            release_title = EXCLUDED.release_title,
            artist_name = EXCLUDED.artist_name,
            cover_url = EXCLUDED.cover_url,
            dominant_color_hex = EXCLUDED.dominant_color_hex`,
          [
            album.release_id,
            album.title,
            album.artist,
            album.type,
            album.release_date,
            album.cover_url,
            album.dominant_color_hex
          ]
        );

        for (const track of album.tracks) {
          // 2. Upsert Recording
          await client.query(
            `INSERT INTO app.recordings (
              recording_id, canonical_title, raw_title, artist_name,
              version_type, duration_ms, play_count, match_status
            ) VALUES ($1, $2, $3, $4, 'original', $5, $6, 'unverified')
            ON CONFLICT (recording_id) DO UPDATE SET
              canonical_title = EXCLUDED.canonical_title,
              raw_title = EXCLUDED.raw_title,
              artist_name = EXCLUDED.artist_name,
              duration_ms = EXCLUDED.duration_ms,
              play_count = EXCLUDED.play_count
            WHERE NOT EXISTS (
              SELECT 1 FROM app.track_sources AS source
              WHERE source.recording_id = recordings.recording_id
                AND source.allowed_for_app
            )`,
            [
              track.recording_id,
              track.title,
              track.title,
              track.artist,
              track.duration_ms,
              track.play_count
            ]
          );

          // 3. Upsert Release Track
          await client.query(
            `INSERT INTO app.release_tracks (
              release_id, recording_id, disc_number, track_number, play_count
            ) VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT (release_id, disc_number, track_number) DO UPDATE SET
              recording_id = EXCLUDED.recording_id,
              play_count = EXCLUDED.play_count`,
            [
              album.release_id,
              track.recording_id,
              track.disc_number,
              track.track_number,
              track.play_count
            ]
          );
        }

        console.log(`Seeded album: "${album.title}" (${album.tracks.length} tracks).`);
      }

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }

    // Kiểm tra kết quả qua view dw.v_album_analytics
    const res = await pool.query('SELECT * FROM dw.v_album_analytics ORDER BY release_date DESC');
    console.log('\n--- KẾT QUẢ TÍNH TOÁN HIT CONCENTRATION RATIO TỪ CSDL ---');
    console.table(
      res.rows.map((row) => ({
        'Album Title': row.release_title,
        Artist: row.artist_name,
        Tracks: row.total_tracks,
        'Total Plays': row.total_album_plays,
        'Top Track': row.top_track_title,
        'Top Track Plays': row.max_track_plays,
        'Hit Concentration (%)': `${row.hit_concentration_ratio_pct}%`,
        'Concentration Tier': row.concentration_tier
      }))
    );
  } finally {
    await pool.end();
  }
}

void seed();
