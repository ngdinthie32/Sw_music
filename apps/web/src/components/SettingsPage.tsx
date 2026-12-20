import { BarChart3 } from 'lucide-react';
import { Link } from 'react-router-dom';
import {
  setAutoSkipSilenceEnabled,
  useAutoSkipSilenceEnabled,
} from '../player/mvSkipStore';
import { usePlaybackProfile } from '../config/playbackProfile';
import './settings.css';

export interface SettingsTelemetryState {
  consent?: { enabled: boolean; eligible: boolean; policyVersion: string };
  pending: boolean;
  error?: string;
  refresh: () => void;
  setEnabled: (enabled: boolean) => Promise<void>;
}

export interface SettingsPageProps {
  hasUser: boolean;
  telemetry: SettingsTelemetryState;
  extendedPlayer: boolean;
  onExtendedPlayerChange: (checked: boolean) => void;
  supportLink?: string;
}

export function SettingsPage({
  hasUser,
  telemetry,
  extendedPlayer,
  onExtendedPlayerChange,
  supportLink,
}: SettingsPageProps) {
  const autoSkipSilence = useAutoSkipSilenceEnabled();
  const playbackProfile = usePlaybackProfile();

  return (
    <>
      <h1 style={{ fontSize: '28px', fontWeight: 700, margin: '0 0 20px' }}>
        Cài đặt & Quyền riêng tư
      </h1>
      <section className="settings-panel">
        <h2>Đo lường chất lượng phát</h2>
        <p>
          Nếu bạn đồng ý, SW Music lưu nguồn nhạc, mã bài, thời gian phát và lỗi phát bằng mã đo
          lường riêng của tài khoản. Tắt tùy chọn để ngừng thu thập, hoặc xóa sự kiện đã lưu trong
          mục Tài khoản.
        </p>
        {!hasUser && <p>Đăng nhập để quản lý tùy chọn của tài khoản.</p>}
        {hasUser && telemetry.pending && <p role="status">Đang kiểm tra tùy chọn đo lường…</p>}
        {telemetry.error && (
          <p role="alert">
            {telemetry.error}{' '}
            <button type="button" onClick={telemetry.refresh}>
              Kiểm tra lại
            </button>
          </p>
        )}
        {telemetry.consent && (telemetry.consent.eligible || telemetry.consent.enabled) && (
          <label>
            <input
              type="checkbox"
              checked={telemetry.consent.enabled && !telemetry.error}
              disabled={telemetry.pending || Boolean(telemetry.error)}
              onChange={(event) => {
                void telemetry.setEnabled(event.currentTarget.checked).catch(() => {});
              }}
            />{' '}
            Tôi đồng ý gửi dữ liệu đo lường ({telemetry.consent.policyVersion})
          </label>
        )}
        {telemetry.consent && !telemetry.consent.eligible && (
          <p>Máy chủ hiện tạm dừng đo lường cho tài khoản này.</p>
        )}
        <Link className="chip settings-studio-link" to="/analytics">
          <BarChart3 size={16} aria-hidden="true" /> Analytics Studio
        </Link>
      </section>
      <section className="settings-panel">
        <h2>Trình phát</h2>
        <p>Phát nền và điều khiển từ màn hình khóa phụ thuộc thiết bị và trình duyệt.</p>
        <p>
          Khi nghe audio trực tiếp, dùng <kbd>Space</kbd> để phát hoặc tạm dừng,{' '}
          <kbd>Ctrl + ←</kbd> và <kbd>Ctrl + →</kbd> để đổi bài, <kbd>Ctrl + ↑</kbd> và{' '}
          <kbd>Ctrl + ↓</kbd> để chỉnh âm lượng, <kbd>M</kbd> để bật hoặc tắt tiếng.
        </p>
        <label>
          <input
            type="checkbox"
            checked={extendedPlayer}
            onChange={(event) => onExtendedPlayerChange(event.currentTarget.checked)}
          />{' '}
          Hiện màn hình đang phát và lời bài hát
        </label>
        {playbackProfile.enableMvAutoSkip && (
          <label style={{ display: 'block', marginTop: '10px' }}>
            <input
              type="checkbox"
              checked={autoSkipSilence}
              onChange={(event) => setAutoSkipSilenceEnabled(event.currentTarget.checked)}
            />{' '}
            Tự động bỏ đoạn dạo/kết thừa trên MV
          </label>
        )}
      </section>
      <section className="settings-panel">
        <h2>Liên hệ dự án</h2>
        {supportLink ? (
          <p>
            <a href={supportLink}>Yêu cầu gỡ nội dung hoặc xóa dữ liệu nghe</a>
          </p>
        ) : (
          <p>Địa chỉ tiếp nhận yêu cầu gỡ nội dung và xóa dữ liệu đang chờ cấu hình.</p>
        )}
      </section>
    </>
  );
}
