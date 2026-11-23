import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { ALL_CURATED_SHELVES } from '../apps/web/src/data/curatedTracks';
import { openCatalogShelves } from '../apps/web/src/data/openCatalog';
import { OFFICIAL_YOUTUBE_ID_MAP, youtubeVideoIdPattern } from '../packages/contracts/src/youtube';
import type { Track } from '@swmusic/contracts';

export type CatalogIssueType =
  | 'embed_blocked_topic_channel'
  | 'legacy_id_redirected'
  | 'invalid_id_format'
  | 'missing_artwork'
  | 'duplicate_id'
  | 'duplicate_title_artist';

export interface CatalogIssue {
  track_id: string;
  provider: string;
  title: string;
  artist: string;
  issue_type: CatalogIssueType;
  severity: 'error' | 'warning' | 'info';
  reason: string;
  recommended_fix?: string;
  last_checked_at: string;
}

export interface CatalogHealthSummary {
  checked_at: string;
  total_tracks_scanned: number;
  unique_tracks: number;
  in_app_streamable_count: number;
  external_youtube_count: number;
  healthy_tracks_count: number;
  issues_count: number;
  issues_by_type: Record<CatalogIssueType, number>;
  issues: CatalogIssue[];
}

export function runCatalogHealthCheck(): CatalogHealthSummary {
  const checkedAt = new Date().toISOString();
  const allShelves = [
    ...ALL_CURATED_SHELVES.map((s) => ({ ...s, source: 'curated' as const })),
    ...openCatalogShelves.map((s) => ({ ...s, source: 'open' as const }))
  ];

  const scannedTracks: Track[] = allShelves.flatMap((s) => s.tracks);
  const seenIds = new Map<string, Track>();
  const seenTitles = new Map<string, Track>();
  const issues: CatalogIssue[] = [];

  for (const track of scannedTracks) {
    const key = `${track.provider || 'unknown'}:${track.id}`;
    const normTitleArtist = `${track.title.trim().toLowerCase()} - ${track.artist.trim().toLowerCase()}`;

    // 1. Check duplicate ID
    if (seenIds.has(key)) {
      issues.push({
        track_id: track.id,
        provider: track.provider || 'unknown',
        title: track.title,
        artist: track.artist,
        issue_type: 'duplicate_id',
        severity: 'warning',
        reason: `Trùng lặp mã track ID: ${key} đã xuất hiện trong danh mục`,
        recommended_fix: 'Xóa hoặc gộp mục trùng lặp trong danh mục kệ',
        last_checked_at: checkedAt
      });
    } else {
      seenIds.set(key, track);
    }

    // 2. Check duplicate normalized title + artist within same provider
    const titleKey = `${track.provider}:${normTitleArtist}`;
    if (seenTitles.has(titleKey) && !seenIds.has(key)) {
      issues.push({
        track_id: track.id,
        provider: track.provider || 'unknown',
        title: track.title,
        artist: track.artist,
        issue_type: 'duplicate_title_artist',
        severity: 'info',
        reason: `Ca khúc cùng tên và nghệ sĩ đã có bản thu khác trong danh mục: “${track.title}” - ${track.artist}`,
        recommended_fix: 'Kiểm tra xem đây là bản thu âm khác (live/acoustic) hay bản trùng lặp cần dọn dẹp',
        last_checked_at: checkedAt
      });
    } else {
      seenTitles.set(titleKey, track);
    }

    // 3. YouTube specific ID and embed health checks
    if (track.provider === 'youtube') {
      const ytId = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : track.id);
      if (!ytId || !youtubeVideoIdPattern.test(ytId)) {
        issues.push({
          track_id: track.id,
          provider: 'youtube',
          title: track.title,
          artist: track.artist,
          issue_type: 'invalid_id_format',
          severity: 'error',
          reason: `Mã YouTube ID “${ytId}” không đúng chuẩn 11 ký tự Base64URL`,
          recommended_fix: 'Cập nhật lại YouTube video ID 11 ký tự hợp lệ',
          last_checked_at: checkedAt
        });
      }

      // Check if ID is mapped in redirect table
      if (OFFICIAL_YOUTUBE_ID_MAP[ytId]) {
        issues.push({
          track_id: track.id,
          provider: 'youtube',
          title: track.title,
          artist: track.artist,
          issue_type: 'legacy_id_redirected',
          severity: 'info',
          reason: `ID “${ytId}” được tự động chuyển hướng sang bản official “${OFFICIAL_YOUTUBE_ID_MAP[ytId]}”`,
          recommended_fix: 'Cập nhật trực tiếp ID đích vào file curatedTracks.ts để giảm độ trễ mapping',
          last_checked_at: checkedAt
        });
      }

      // Check known blocked Topic channel pattern
      if (ytId === 'YT1PnluF_qQ') {
        issues.push({
          track_id: track.id,
          provider: 'youtube',
          title: track.title,
          artist: track.artist,
          issue_type: 'embed_blocked_topic_channel',
          severity: 'error',
          reason: 'Video thuộc kênh Topic (YouTube Music) bị cấm nhúng iframe (Error 150/101)',
          recommended_fix: 'Thay thế bằng bản official MV hoặc live concert cho phép nhúng (rSqOhVonfiY)',
          last_checked_at: checkedAt
        });
      }
    }

    // 4. Artwork check
    if (!track.artwork_url || track.artwork_url.trim() === '') {
      issues.push({
        track_id: track.id,
        provider: track.provider || 'unknown',
        title: track.title,
        artist: track.artist,
        issue_type: 'missing_artwork',
        severity: 'warning',
        reason: 'Thiếu đường dẫn ảnh bìa bài hát (artwork_url rỗng hoặc null)',
        recommended_fix: 'Cung cấp URL ảnh bìa album hoặc thumbnail YouTube',
        last_checked_at: checkedAt
      });
    } else {
      try {
        const parsed = new URL(track.artwork_url);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          issues.push({
            track_id: track.id,
            provider: track.provider || 'unknown',
            title: track.title,
            artist: track.artist,
            issue_type: 'missing_artwork',
            severity: 'error',
            reason: `Giao thức ảnh không hợp lệ: ${parsed.protocol}`,
            recommended_fix: 'Đổi sang link https://',
            last_checked_at: checkedAt
          });
        }
      } catch {
        issues.push({
          track_id: track.id,
          provider: track.provider || 'unknown',
          title: track.title,
          artist: track.artist,
          issue_type: 'missing_artwork',
          severity: 'error',
          reason: `URL ảnh bìa không thể phân tích: ${track.artwork_url}`,
          recommended_fix: 'Sửa đường dẫn ảnh bìa hợp lệ',
          last_checked_at: checkedAt
        });
      }
    }
  }

  const issuesByType: Record<CatalogIssueType, number> = {
    embed_blocked_topic_channel: 0,
    legacy_id_redirected: 0,
    invalid_id_format: 0,
    missing_artwork: 0,
    duplicate_id: 0,
    duplicate_title_artist: 0
  };

  for (const issue of issues) {
    issuesByType[issue.issue_type] = (issuesByType[issue.issue_type] || 0) + 1;
  }

  const uniqueTracksList = [...seenIds.values()];
  const inAppCount = uniqueTracksList.filter((t) => t.streamable === true).length;
  const externalYtCount = uniqueTracksList.filter((t) => t.provider === 'youtube').length;
  const errorCount = issues.filter((i) => i.severity === 'error').length;
  const healthyCount = uniqueTracksList.length - errorCount;

  return {
    checked_at: checkedAt,
    total_tracks_scanned: scannedTracks.length,
    unique_tracks: uniqueTracksList.length,
    in_app_streamable_count: inAppCount,
    external_youtube_count: externalYtCount,
    healthy_tracks_count: healthyCount,
    issues_count: issues.length,
    issues_by_type: issuesByType,
    issues
  };
}

export function renderCatalogHealthMarkdown(summary: CatalogHealthSummary): string {
  const errorIssues = summary.issues.filter((i) => i.severity === 'error');
  const warningIssues = summary.issues.filter((i) => i.severity === 'warning');
  const infoIssues = summary.issues.filter((i) => i.severity === 'info');

  return `# SW Music · Báo cáo sức khỏe danh mục (Catalog Health Report)

*Thời điểm kiểm tra:* \`${summary.checked_at}\`

## 1. Tổng quan tình trạng danh mục

| Chỉ số | Số lượng | Tỷ lệ | Ghi chú |
|---|---|---|---|
| **Tổng số lượt bài quét** | **${summary.total_tracks_scanned}** | 100% | Quét qua toàn bộ kệ biên tập & kệ mở |
| **Số bài độc nhất (Unique Tracks)** | **${summary.unique_tracks}** | 100% | Khử trùng lặp theo \`provider:id\` |
| **Nguồn phát trong app (In-App Streamable)** | **${summary.in_app_streamable_count}** | ${(100 * summary.in_app_streamable_count / summary.unique_tracks).toFixed(1)}% | Incompetech, Audius, Jamendo có stream URL |
| **Nguồn ngoài YouTube (External Link / Embed)** | **${summary.external_youtube_count}** | ${(100 * summary.external_youtube_count / summary.unique_tracks).toFixed(1)}% | Nhúng qua YouTube IFrame Player API |
| **Bài đạt chuẩn sức khỏe (Healthy Tracks)** | **${summary.healthy_tracks_count}** | ${(100 * summary.healthy_tracks_count / summary.unique_tracks).toFixed(1)}% | Không có lỗi nghiêm trọng (ID sai / Embed block) |
| **Tổng số mục cần lưu ý (Issues/Warnings)** | **${summary.issues_count}** | — | Gồm ${errorIssues.length} lỗi, ${warningIssues.length} cảnh báo, ${infoIssues.length} thông tin |

---

## 2. Phân loại vấn đề phát hiện

* **Chặn phát nhúng (Topic Channel Error 150/101):** \`${summary.issues_by_type.embed_blocked_topic_channel}\`
* **Mã ID YouTube không đúng định dạng:** \`${summary.issues_by_type.invalid_id_format}\`
* **Chuyển hướng ID cũ sang bản Official:** \`${summary.issues_by_type.legacy_id_redirected}\`
* **Lỗi ảnh bìa / Thiếu artwork:** \`${summary.issues_by_type.missing_artwork}\`
* **Trùng lặp mã ID:** \`${summary.issues_by_type.duplicate_id}\`
* **Trùng lặp tên bài & nghệ sĩ:** \`${summary.issues_by_type.duplicate_title_artist}\`

---

## 3. Danh sách chi tiết các mục cần xử lý

${summary.issues.length === 0 ? '✅ **Không phát hiện vấn đề nào trong danh mục hiện tại. Toàn bộ bài hát đều đạt chuẩn sức khỏe.**' : summary.issues.map((issue, idx) => `### ${idx + 1}. [${issue.severity.toUpperCase()}] ${issue.title} - ${issue.artist} (\`${issue.track_id}\`)
- **Phân loại:** \`${issue.issue_type}\` (${issue.provider})
- **Lý do:** ${issue.reason}
- **Khuyến nghị xử lý:** ${issue.recommended_fix ?? 'Không có'}
- **Ngày kiểm tra:** \`${issue.last_checked_at}\`
`).join('\n')}

---
*Báo cáo được tạo tự động bởi \`scripts/check-catalog-health.ts\`.*
`;
}

if (import.meta.main) {
  const summary = runCatalogHealthCheck();
  mkdirSync('reports', { recursive: true });
  mkdirSync('docs', { recursive: true });

  writeFileSync('reports/catalog_health_report.json', JSON.stringify(summary, null, 2), 'utf8');
  writeFileSync('docs/CATALOG_HEALTH_REPORT.md', renderCatalogHealthMarkdown(summary), 'utf8');

  console.log(`\n========================================`);
  console.log(`SW Music · Catalog Health Check Summary`);
  console.log(`========================================`);
  console.log(`- Scanned: ${summary.total_tracks_scanned} tracks (${summary.unique_tracks} unique)`);
  console.log(`- In-App Audio: ${summary.in_app_streamable_count} | External YouTube: ${summary.external_youtube_count}`);
  console.log(`- Healthy: ${summary.healthy_tracks_count} / ${summary.unique_tracks} (${(100 * summary.healthy_tracks_count / summary.unique_tracks).toFixed(1)}%)`);
  console.log(`- Issues Found: ${summary.issues_count} (Errors: ${summary.issues.filter(i => i.severity === 'error').length}, Warnings: ${summary.issues.filter(i => i.severity === 'warning').length}, Info: ${summary.issues.filter(i => i.severity === 'info').length})`);
  console.log(`\nOutputs written to:`);
  console.log(`  -> reports/catalog_health_report.json`);
  console.log(`  -> docs/CATALOG_HEALTH_REPORT.md\n`);
}
