import { describe, expect, it } from 'vitest';
import { runCatalogHealthCheck } from '../scripts/check-catalog-health';

describe('Catalog Health Check System', () => {
  it('scans the catalog, categorizes in-app vs external youtube, and produces zero severe errors', () => {
    const report = runCatalogHealthCheck();

    expect(report.total_tracks_scanned).toBeGreaterThan(100);
    expect(report.unique_tracks).toBeGreaterThan(100);
    expect(report.in_app_streamable_count).toBeGreaterThan(0);
    expect(report.external_youtube_count).toBeGreaterThanOrEqual(115);

    // Severe errors (broken ID formats, blocked topic channel IDs) must be 0
    const severeErrors = report.issues.filter((i) => i.severity === 'error');
    expect(severeErrors).toHaveLength(0);

    // Verified topic channels like YT1PnluF_qQ should not exist as active embed targets
    expect(report.issues_by_type.embed_blocked_topic_channel).toBe(0);
    expect(report.issues_by_type.invalid_id_format).toBe(0);

    // Timestamp must be valid ISO date
    expect(Number.isFinite(Date.parse(report.checked_at))).toBe(true);
  });
});
