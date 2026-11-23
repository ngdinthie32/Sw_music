// scripts/seed-license-policy.ts
import pg from 'pg';

const { Pool } = pg;

export async function seedLicensePolicy(connectionString?: string) {
  const pool = new Pool({
    connectionString:
      connectionString ??
      process.env.DATABASE_URL ??
      'postgresql://swmusic:swmusic_local_only@127.0.0.1:54329/swmusic',
    connectionTimeoutMillis: 3000
  });

  try {
    console.log('--- SEEDING PROVIDER CHECKS & LICENSE POLICIES ---');
    await pool.query('BEGIN');

    // 1. Seed app.provider_checks
    const providers = [
      {
        provider: 'audius',
        terms_url: 'https://audius.co/terms-of-use',
        notes: 'Audius open decentralized music streaming protocol. Public API rate-limited per IP.',
        allowed_for_app: true,
        analytics_allowed: true
      },
      {
        provider: 'jamendo',
        terms_url: 'https://www.jamendo.com/legal/terms-of-use',
        notes: 'Jamendo developer API for Creative Commons independent music. Full MP3 audio streaming.',
        allowed_for_app: true,
        analytics_allowed: true
      },
      {
        provider: 'local',
        terms_url: 'https://localhost/local-terms',
        notes: 'User-provided personal local files via browser File System / IndexedDB.',
        allowed_for_app: true,
        analytics_allowed: true
      }
    ];

    for (const p of providers) {
      await pool.query(
        `INSERT INTO app.provider_checks (
          provider, terms_url, checked_at, notes, allowed_for_app, analytics_allowed
        ) VALUES ($1, $2, NOW(), $3, $4, $5)
        ON CONFLICT (provider) DO UPDATE SET
          terms_url = EXCLUDED.terms_url,
          checked_at = EXCLUDED.checked_at,
          notes = EXCLUDED.notes,
          allowed_for_app = EXCLUDED.allowed_for_app,
          analytics_allowed = EXCLUDED.analytics_allowed`,
        [p.provider, p.terms_url, p.notes, p.allowed_for_app, p.analytics_allowed]
      );
    }
    console.log(`✓ Seeded ${providers.length} provider checks.`);

    // 2. Seed app.license_policy
    const policies = [
      {
        provider: 'audius',
        license_pattern: '%Audius%',
        allow_playback: true,
        allow_logging: true,
        note: 'Audius Standard License - in-app streaming and usage telemetry permitted.'
      },
      {
        provider: 'audius',
        license_pattern: '%terms-of-use%',
        allow_playback: true,
        allow_logging: true,
        note: 'Audius Terms of Use compliance.'
      },
      {
        provider: 'jamendo',
        license_pattern: '%creativecommons.org%',
        allow_playback: true,
        allow_logging: true,
        note: 'Creative Commons free distribution license via Jamendo API.'
      },
      {
        provider: 'jamendo',
        license_pattern: '%CC BY%',
        allow_playback: true,
        allow_logging: true,
        note: 'CC BY Attribution - in-app playback and app telemetry allowed with proper attribution.'
      },
      {
        provider: 'jamendo',
        license_pattern: '%Jamendo%',
        allow_playback: true,
        allow_logging: true,
        note: 'Jamendo standard developer platform catalog.'
      },
      {
        provider: 'local',
        license_pattern: 'user-provided',
        allow_playback: true,
        allow_logging: true,
        note: 'User-provided personal music. Telemetry uses opaque random UUIDs in dev only.'
      }
    ];

    for (const pol of policies) {
      await pool.query(
        `INSERT INTO app.license_policy (
          provider, license_pattern, allow_playback, allow_logging, note, reviewed_at
        ) VALUES ($1, $2, $3, $4, $5, NOW())
        ON CONFLICT (provider, license_pattern) DO UPDATE SET
          allow_playback = EXCLUDED.allow_playback,
          allow_logging = EXCLUDED.allow_logging,
          note = EXCLUDED.note,
          reviewed_at = EXCLUDED.reviewed_at`,
        [pol.provider, pol.license_pattern, pol.allow_playback, pol.allow_logging, pol.note]
      );
    }
    console.log(`✓ Seeded ${policies.length} license policies.`);

    await pool.query('COMMIT');
    console.log('--- PROVIDER & LICENSE POLICY SEED COMPLETED ---\n');
  } catch (error) {
    await pool.query('ROLLBACK');
    console.error('Failed to seed license policy:', error);
    throw error;
  } finally {
    await pool.end();
  }
}

// Chạy trực tiếp nếu script được gọi qua node
if (process.argv[1]?.endsWith('seed-license-policy.ts') || process.argv[1]?.endsWith('seed-license-policy.js')) {
  void seedLicensePolicy();
}
