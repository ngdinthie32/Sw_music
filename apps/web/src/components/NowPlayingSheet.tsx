import {useEffect, useRef, useSyncExternalStore, useState} from 'react';
import {
  ChevronDown,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Heart,
  Disc3,
  Mic2,
  LoaderCircle
} from 'lucide-react';
import {player} from '../player/engine';
import {SyncedLyricsView} from './SyncedLyricsView';
import {SeekBar} from './SeekBar';
import type {Track} from '@swmusic/contracts';
import {AttributionBadge} from './AttributionBadge';

interface NowPlayingSheetProps {
  isOpen: boolean;
  onClose: () => void;
  next?: () => void;
  prev?: () => void;
  onTogglePlayback: () => void;
  liked: boolean;
  onFavorite?: () => void;
  currentTrack?: (Track & {localFile?: File}) | null;
  playing?: boolean;
  position?: number;
  duration?: number;
  onSeek?: (seconds: number) => void;
  nextTrack?: Track | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}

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
  nextTrack,
  loading = false,
  error = null,
  onRetry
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
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({preventScroll: true});
    };
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <dialog ref={dialog} className="mobile-now-playing-sheet open" aria-label="Đang phát nhạc" onCancel={(event) => {
      event.preventDefault();
      onClose();
    }}>
      <div className="sheet-header">
        <button
          type="button"
          className="ctrl-btn"
          onClick={onClose}
          aria-label="Thu nhỏ trình phát"
        >
          <ChevronDown size={28} />
        </button>

        <span className="sheet-source">
          {activeTrack?.provider === 'youtube'
            ? 'YouTube'
            : (activeTrack as {localFile?: File})?.localFile
              ? 'Nhạc trên máy'
              : activeTrack?.provider === 'jamendo'
                ? 'Jamendo'
                : activeTrack?.provider === 'incompetech'
                  ? 'Incompetech'
                  : activeTrack
                    ? 'Audius'
                    : 'Đang phát'}
        </span>
      </div>

      {activeTrack?.artwork_url ? (
        <div className="sheet-artwork-wrap">
          <img
            src={activeTrack.artwork_url}
            alt={activeTrack.title}
            className={`sheet-artwork${activeTrack.provider === 'youtube' || activeTrack.artwork_url.includes('i.ytimg.com') ? ' is-yt-crop' : ''}`}
          />
        </div>
      ) : (
        <div
          className="sheet-artwork-wrap card-artwork-placeholder"
          style={{display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--surface-card)'}}
        >
          <Disc3 size={80} color="var(--text-muted)" />
        </div>
      )}

      <div className="sheet-meta">
        <div>
          <h2 className="sheet-title">{activeTrack?.title ?? 'Chưa chọn bài'}</h2>
          <p className="sheet-artist">{activeTrack?.artist ?? 'SW Music'}</p>
        </div>

        {onFavorite && <button
          type="button"
          className={`track-action-btn ${liked ? 'active' : ''}`}
          onClick={onFavorite}
          aria-label={liked ? 'Bỏ yêu thích' : 'Yêu thích'}
        >
          <Heart size={24} fill={liked ? 'var(--accent)' : 'none'} color={liked ? 'var(--accent)' : 'currentColor'} />
        </button>}
      </div>

      {/* Scrubber */}
      <SeekBar
        key={activeTrack?.id}
        position={currentPos}
        duration={currentDuration}
        disabled={!activeTrack || currentDuration <= 0}
        onSeek={handleSeek}
      />

      {/* Main Transport Controls */}
      <div className="sheet-controls">
        <button type="button" className="ctrl-btn" aria-label="Bài trước" onClick={prev} disabled={!activeTrack || !prev}>
          <SkipBack size={28} />
        </button>
        <button
          type="button"
          className="ctrl-btn ctrl-btn-play"
          aria-label={loading ? 'Đang tải' : isPlaying ? 'Tạm dừng' : 'Phát'}
          disabled={!activeTrack || loading}
          onClick={onTogglePlayback}
        >
          {loading ? (
            <LoaderCircle size={30} className="animate-spin" />
          ) : isPlaying ? (
            <Pause size={32} />
          ) : (
            <Play size={32} style={{marginLeft: '4px'}} />
          )}
        </button>
        <button type="button" className="ctrl-btn" aria-label="Bài tiếp theo" onClick={next} disabled={!activeTrack || !next}>
          <SkipForward size={28} />
        </button>
      </div>

      {error && (
        <div className="sheet-error-banner" role="alert" style={{
          margin: '10px 16px 0',
          padding: '8px 14px',
          borderRadius: '8px',
          background: 'rgba(255, 78, 78, 0.12)',
          border: '1px solid rgba(255, 78, 78, 0.3)',
          color: '#ff8585',
          fontSize: '12.5px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px'
        }}>
          <span>{error}</span>
          {onRetry && (
            <button type="button" onClick={onRetry} style={{
              background: 'transparent',
              border: '1px solid #ff8585',
              borderRadius: '4px',
              color: '#ff8585',
              padding: '2px 8px',
              fontSize: '11.5px',
              cursor: 'pointer'
            }}>
              Thử lại
            </button>
          )}
        </div>
      )}

      {/* Up Next Preview Card (Frameless Elevation) */}
      {nextTrack && (
        <div className="sheet-next-peek" style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 14px',
          borderRadius: '14px',
          background: 'rgba(255, 255, 255, 0.04)',
          border: '1px solid rgba(255, 255, 255, 0.06)',
          marginTop: '16px'
        }}>
          <div style={{display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0}}>
            {nextTrack.artwork_url ? (
              <img src={nextTrack.artwork_url} alt="" style={{width: '38px', height: '38px', borderRadius: '8px', objectFit: 'cover'}} />
            ) : (
              <div style={{width: '38px', height: '38px', borderRadius: '8px', background: 'rgba(255,255,255,0.08)', display: 'grid', placeItems: 'center'}}>
                <Disc3 size={18} color="var(--text-muted)" />
              </div>
            )}
            <div style={{minWidth: 0}}>
              <span style={{fontSize: '10px', textTransform: 'uppercase', fontWeight: 700, color: 'var(--accent)', letterSpacing: '0.04em'}}>
                Tiếp theo trong hàng đợi
              </span>
              <p style={{margin: '1px 0 0', fontSize: '13px', fontWeight: 600, color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}}>
                {nextTrack.title} — {nextTrack.artist}
              </p>
            </div>
          </div>
          {next && (
            <button
              type="button"
              onClick={next}
              style={{
                background: 'rgba(255, 255, 255, 0.08)',
                border: 'none',
                color: '#fff',
                fontSize: '11.5px',
                fontWeight: 600,
                padding: '5px 12px',
                borderRadius: '999px',
                cursor: 'pointer',
                whiteSpace: 'nowrap'
              }}
            >
              Phát ngay
            </button>
          )}
        </div>
      )}

      {/* Bottom Actions */}
      <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 'auto', paddingTop: '20px'}}>
        <button
          type="button"
          className="chip"
          style={{display: 'inline-flex', alignItems: 'center', gap: '6px'}}
          onClick={() => setShowLyrics(!showLyrics)}
        >
          <Mic2 size={16} />
          <span>{showLyrics ? 'Ẩn lời bài hát' : 'Lời bài hát'}</span>
        </button>

        {activeTrack && <AttributionBadge track={activeTrack} />}
      </div>

      {showLyrics && (
        <div style={{marginTop: '20px'}}>
          <SyncedLyricsView track={activeTrack} position={currentPos} duration={currentDuration} />
        </div>
      )}
    </dialog>
  );
}
