// apps/api/src/licensePolicy.ts
import type {EventStore} from './app';

type Query = NonNullable<EventStore['query']>;

export interface LicensePolicyResult {
  allowPlayback: boolean;
  allowLogging: boolean;
  note: string;
}

/**
 * Tra cứu chính sách bản quyền cho một nhà cung cấp và loại giấy phép / URL giấy phép.
 * Đọc trực tiếp từ bảng app.license_policy.
 */
export async function checkLicensePolicy(
  query: Query,
  provider: string,
  licenseType?: string | null,
  licenseUrl?: string | null
): Promise<LicensePolicyResult> {
  const typePattern = licenseType ? `%${licenseType.trim()}%` : '';
  const urlPattern = licenseUrl ? `%${licenseUrl.trim()}%` : '';

  const { rows } = await query(
    `SELECT allow_playback, allow_logging, note
     FROM app.license_policy
     WHERE provider = $1
       AND (
         ($2 <> '' AND license_pattern ILIKE $2) OR
         ($3 <> '' AND license_pattern ILIKE $3) OR
         ($2 <> '' AND $2 ILIKE license_pattern) OR
         ($3 <> '' AND $3 ILIKE license_pattern)
       )
     ORDER BY allow_playback DESC, allow_logging DESC
     LIMIT 1`,
    [provider, typePattern, urlPattern]
  );

  if (rows.length > 0) {
    return {
      allowPlayback: Boolean(rows[0].allow_playback),
      allowLogging: Boolean(rows[0].allow_logging),
      note: rows[0].note ?? ''
    };
  }

  return {
    allowPlayback: false,
    allowLogging: false,
    note: 'Không tìm thấy chính sách bản quyền phù hợp trong app.license_policy'
  };
}

/**
 * Lấy danh sách toàn bộ chính sách bản quyền đã duyệt.
 */
export async function getLicensePolicies(query: Query): Promise<Array<{
  provider: string;
  license_pattern: string;
  allow_playback: boolean;
  allow_logging: boolean;
  note: string;
  reviewed_at: string;
}>> {
  const { rows } = await query(
    'SELECT provider, license_pattern, allow_playback, allow_logging, note, reviewed_at FROM app.license_policy ORDER BY provider, license_pattern'
  );
  return rows;
}
