import { useEffect, useRef, useSyncExternalStore, useState } from 'react';
import {
  ChevronDown,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Heart,
  Disc3,
  Mic2,
  ListMusic,
  LoaderCircle,
  Shuffle,
  Repeat,
  Repeat1,
  MoreHorizontal,
} from 'lucide-react';
import { player } from '../player/engine';
import { SyncedLyricsView } from './SyncedLyricsView';
import { SeekBar } from './SeekBar';
import type { Track } from '@swmusic/contracts';
import type { RepeatMode } from '../player/queueTransport';
import { AttributionBadge } from './AttributionBadge';

interface NowPlayingSheetProps {
  isOpen: boolean;
  onClose: () => void;
  next?: () => void;
  prev?: () => void;
  onTogglePlayback: () => void;
  liked: boolean;
  onFavorite?: () => void;
  currentTrack?: (Track & { localFile?: File }) | null;
  playing?: boolean;
  position?: number;
  duration?: number;
  onSeek?: (seconds: number) => void;
  nextTrack?: Track | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  shuffle?: boolean;
  onToggleShuffle?: () => void;
  repeat?: RepeatMode;
  onCycleRepeat?: () => void;
  sourceLabel?: string;
  onOpenLyrics?: () => void;
  onOpenQueue?: () => void;
}

const repeatLabels: Record<RepeatMode, string> = {
  off: 'Lặp lại · Tắt',
  all: 'Lặp lại · Cả hàng đợi',
  one: 'Lặp lại · Một bài',
};

export function NowPlayingSheet({
  isOpen,
  onClose,
  next,
  prev,
  onTogglePlayback,
  liked,
  onFavorite,
  currentTrack,
  playing: propPlaying,
  position: propPosition,
  duration: propDuration,
  onSeek: propOnSeek,
  loading = false,
  error = null,
  onRetry,
  shuffle = false,
  onToggleShuffle,
  repeat = 'off',
  onCycleRepeat,
  sourceLabel,
  onOpenLyrics,
  onOpenQueue,
}: NowPlayingSheetProps) {
  const state = useSyncExternalStore(player.subscribe, player.getSnapshot);
  const [showLyrics, setShowLyrics] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  const activeTrack = currentTrack !== undefined ? currentTrack : state.track;
  const isPlaying = propPlaying !== undefined ? propPlaying : state.playing;
  const currentPos = propPosition !== undefined ? propPosition : state.position;
  const currentDuration = propDuration !== undefined ? propDuration : state.duration;
  const handleSeek = propOnSeek ?? ((seconds: number) => player.seek(seconds));

  useEffect(() => {
    const sheet = dialog.current;
    if (!isOpen || !sheet) return;
    const opener = document.activeElement;
    sheet.showModal();
    return () => {
      if (sheet.open) sheet.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const providerName = activeTrack?.provider === 'youtube'
    ? 'YouTube'
    : (activeTrack as { localFile?: File } | null)?.localFile
      ? 'Nhạc trên máy'
      : activeTrack?.provider === 'jamendo'
        ? 'Jamendo'
        : activeTrack?.provider === 'incompetech'
          ? 'Incompetech'
          : activeTrack
            ? 'SW Music'
            : '';

  const playingFromText = sourceLabel
    ? `Đang phát từ ${sourceLabel}`
    : providerName
      ? `Đang phát từ ${providerName}`
      : 'Đang phát';

  return (
    <dialog
      ref={dialog}
      className="mobile-now-playing-sheet open"
      aria-label="Đang phát nhạc"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="sheet-header">
        <button
          type="button"
          className="ctrl-btn sheet-header-btn"
          onClick={onClose}
          aria-label="Thu nhỏ trình phát"
        >
          <ChevronDown size={24} aria-hidden="true" />
        </button>

        <span className="sheet-source">{playingFromText}</span>

        <button
          type="button"
          className="ctrl-btn sheet-header-btn"
          onClick={onOpenQueue ?? onClose}
          aria-label={onOpenQueue ? 'Mở hàng đợi' : 'Đóng trình phát'}
        >
          <MoreHorizontal size={20} aria-hidden="true" />
        </button>
      </div>

      <div className="sheet-body">
        {activeTrack?.artwork_url ? (
          <div className="sheet-artwork-wrap">
            <img
              src={activeTrack.artwork_url}
              alt={activeTrack.title}
              className={`sheet-artwork${activeTrack.provider === 'youtube' || activeTrack.artwork_url.includes('i.ytimg.com') ? ' is-yt-crop' : ''}`}
            />
          </div>
        ) : (
          <div className="sheet-artwork-wrap sheet-artwork-placeholder">
            <Disc3 size={76} color="var(--text-muted)" aria-hidden="true" />
          </div>
        )}

        <div className="sheet-meta">
          <div className="sheet-meta-text">
            <h2 className="sheet-title">{activeTrack?.title ?? 'Chưa chọn bài'}</h2>
            <p className="sheet-artist">{activeTrack?.artist ?? 'SW Music'}</p>
          </div>

          {onFavorite && (
            <button
              type="button"
              className={`track-action-btn sheet-fav-btn${liked ? ' active' : ''}`}
              onClick={onFavorite}
              aria-label={liked ? 'Bỏ yêu thích' : 'Yêu thích'}
            >
              <Heart
                size={22}
                fill={liked ? 'var(--accent)' : 'none'}
                color={liked ? 'var(--accent)' : 'currentColor'}
                aria-hidden="true"
              />
            </button>
          )}
        </div>

        <SeekBar
          key={activeTrack?.id}
          position={currentPos}
          duration={currentDuration}
          disabled={!activeTrack || currentDuration <= 0}
          onSeek={handleSeek}
        />

        <div className="sheet-controls">
          <button
            type="button"
            className="ctrl-btn player-mode-btn"
            aria-label="Xáo trộn"
            aria-pressed={shuffle}
            data-active={shuffle}
            disabled={!onToggleShuffle}
            onClick={onToggleShuffle}
          >
            <Shuffle size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ctrl-btn"
            aria-label="Bài trước"
            onClick={prev}
            disabled={!activeTrack || !prev}
          >
            <SkipBack size={26} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ctrl-btn ctrl-btn-play"
            aria-label={loading ? 'Đang tải' : isPlaying ? 'Tạm dừng' : 'Phát'}
            disabled={!activeTrack || loading}
            onClick={onTogglePlayback}
          >
            {loading ? (
              <LoaderCircle size={28} className="animate-spin" aria-hidden="true" />
            ) : isPlaying ? (
              <Pause size={28} aria-hidden="true" />
            ) : (
              <Play size={28} style={{ marginLeft: '3px' }} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            className="ctrl-btn"
            aria-label="Bài tiếp theo"
            onClick={next}
            disabled={!activeTrack || !next}
          >
            <SkipForward size={26} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="ctrl-btn player-mode-btn"
            aria-label={repeatLabels[repeat]}
            data-active={repeat !== 'off'}
            disabled={!onCycleRepeat}
            onClick={onCycleRepeat}
          >
            {repeat === 'one' ? <Repeat1 size={20} aria-hidden="true" /> : <Repeat size={20} aria-hidden="true" />}
          </button>
        </div>

        {error && (
          <div className="sheet-error-banner" role="alert">
            <span>{error}</span>
            {onRetry && (
              <button type="button" className="sheet-error-retry" onClick={onRetry}>
                Thử lại
              </button>
            )}
          </div>
        )}
      </div>

      <div className="sheet-footer-actions">
        <button
          type="button"
          className="sheet-utility-btn"
          onClick={() => {
            if (onOpenLyrics) {
              onOpenLyrics();
            } else {
              setShowLyrics((prevState) => !prevState);
            }
          }}
        >
          <Mic2 size={17} aria-hidden="true" />
          <span>Lời bài hát</span>
        </button>

        {activeTrack && activeTrack.provider !== 'youtube' && <AttributionBadge track={activeTrack} />}

        <button
          type="button"
          className="sheet-utility-btn"
          onClick={() => onOpenQueue?.()}
        >
          <ListMusic size={17} aria-hidden="true" />
          <span>Hàng đợi</span>
        </button>
      </div>

      {!onOpenLyrics && showLyrics && (
        <div className="sheet-inline-lyrics">
          <SyncedLyricsView track={activeTrack} position={currentPos} duration={currentDuration} />
        </div>
      )}
    </dialog>
  );
}
