import {useEffect, useEffectEvent, useSyncExternalStore, useState, type CSSProperties} from 'react';
import {
  Pause,
  Play,
  Shuffle,
  Repeat,
  Repeat1,
  SkipForward,
  SkipBack,
  Volume2,
  VolumeX,
  Heart,
  Disc3,
  ChevronUp,
  Mic2,
  ListMusic,
  LoaderCircle,
  ArrowUpRight,
  Video,
  VideoOff
} from 'lucide-react';
import {player} from '../player/engine';
import {SeekBar} from './SeekBar';
import {AttributionBadge} from './AttributionBadge';
import type {YouTubePlayback} from './YouTubeEmbedPlayer';

const repeatLabels = {
  off: 'Lặp lại · Tắt',
  all: 'Lặp lại · Cả hàng đợi',
  one: 'Lặp lại · Một bài',
};

export function PlayerBar({
  next,
  prev,
  onTogglePlayback,
  checkingAvailability,
  canStartQueued,
  queueCount,
  queueOpen,
  onToggleQueue,
  onOpenMobileSheet,
  onToggleLyrics,
  lyricsOpen,
  liked,
  onFavorite,
  youtube,
  onYouTubeSeek,
  onYouTubeVolume,
  shuffle = false,
  onToggleShuffle,
  repeat = 'off',
  onCycleRepeat,
  shortcutsEnabled = true,
}: {
  next?: () => void;
  prev?: () => void;
  onTogglePlayback: () => void;
  checkingAvailability: boolean;
  canStartQueued: boolean;
  queueCount: number;
  queueOpen: boolean;
  onToggleQueue: () => void;
  onOpenMobileSheet?: () => void;
  onToggleLyrics?: () => void;
  lyricsOpen: boolean;
  liked: boolean;
  onFavorite?: () => void;
  youtube?: YouTubePlayback | null;
  onYouTubeSeek?: (seconds: number) => void;
  onYouTubeVolume?: (volume: number) => void;
  shuffle?: boolean;
  onToggleShuffle?: () => void;
  repeat?: keyof typeof repeatLabels;
  onCycleRepeat?: () => void;
  shortcutsEnabled?: boolean;
}) {
  const state = useSyncExternalStore(player.subscribe, player.getSnapshot);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const audibleVolume = muted ? 0 : volume;

  const isYouTube = Boolean(youtube?.video);
  const isLoading = isYouTube ? Boolean(youtube?.loading) : state.phase === 'loading';
  const isBuffering = isYouTube ? false : state.phase === 'buffering';
  const playing = isYouTube ? Boolean(youtube?.playing) : state.playing;
  const position = isYouTube ? (youtube?.position ?? 0) : state.position;
  const duration = isYouTube ? (youtube?.duration ?? 0) : state.duration;

  const title = isYouTube ? youtube?.video.title : state.track?.title;
  const artist = isYouTube ? (youtube?.video.artist || 'YouTube') : state.track?.artist;
  const artwork = isYouTube
    ? (youtube?.video.id ? `https://i.ytimg.com/vi/${youtube.video.id}/hqdefault.jpg` : undefined)
    : state.track?.artwork_url;
  const mediaId = isYouTube ? youtube?.video.id : state.track?.id;
  const phaseMessage = checkingAvailability ? 'Đang kiểm tra nguồn phát…' : isLoading ? 'Đang tải nhạc…' : isBuffering ? 'Đang đệm…' : '';

  const handleVolumeChange = (v: number) => {
    setVolume(v);
    setMuted(v === 0);
    if (isYouTube) {
      onYouTubeVolume?.(v);
    } else {
      player.volume(v);
    }
  };

  const toggleMute = () => {
    if (muted) {
      const restoredVolume = volume || 0.5;
      setVolume(restoredVolume);
      setMuted(false);
      if (isYouTube) onYouTubeVolume?.(restoredVolume);
      else player.volume(restoredVolume);
    } else {
      setMuted(true);
      if (isYouTube) onYouTubeVolume?.(0);
      else player.volume(0);
    }
  };

  const handleVolumeShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.metaKey || event.shiftKey
      || document.querySelector('dialog[open]')) return;
    const target = event.target;
    if (target instanceof Element && target.closest('input, textarea, select, button, a, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="slider"]')) return;

    if (event.ctrlKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const step = event.key === 'ArrowUp' ? 5 : -5;
      const percent = Math.round(audibleVolume * 100) + step;
      handleVolumeChange(Math.min(100, Math.max(0, percent)) / 100);
    } else if (!event.ctrlKey && !event.repeat && event.key.toLowerCase() === 'm') {
      event.preventDefault();
      toggleMute();
    }
  });

  useEffect(() => {
    if (!shortcutsEnabled || isYouTube) return;
    const onKeyDown = (event: KeyboardEvent) => handleVolumeShortcut(event);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsEnabled, isYouTube]);

  return (
    <footer className="player-bar" aria-label="Trình phát nhạc">
      {/* Left: Track Information */}
      <div className="player-track-info">
        <div className="player-track-summary">
          {artwork ? (
            <img
              key={artwork}
              src={artwork}
              alt=""
              className="player-thumb"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          ) : (
            <span className="player-thumb player-thumb-placeholder" aria-hidden="true">
              <Disc3 size={22} />
            </span>
          )}

          <div className="player-meta">
            <strong title={title}>{title ?? 'Chọn một bài để nghe'}</strong>
            <span title={artist}>{artist ?? 'Khám phá âm nhạc độc lập.'}</span>
            {isYouTube ? (
              <span className="attribution-badge" style={{ fontSize: '10px', color: 'var(--accent)', fontWeight: 600 }}>
                YouTube
              </span>
            ) : (
              state.track && <AttributionBadge track={state.track} />
            )}
          </div>

          {onOpenMobileSheet && (
            <button
              type="button"
              className="player-track-open"
              onClick={onOpenMobileSheet}
              aria-label="Mở màn hình đang phát"
            >
              <ChevronUp size={16} aria-hidden="true" />
            </button>
          )}
        </div>

        {onFavorite && (
          <button
            type="button"
            className={`track-action-btn ${liked ? 'active' : ''}`}
            onClick={onFavorite}
            aria-label={liked ? 'Bỏ yêu thích' : 'Yêu thích'}
          >
            <Heart size={18} fill={liked ? 'var(--accent)' : 'none'} color={liked ? 'var(--accent)' : 'currentColor'} />
          </button>
        )}
      </div>

      {/* Center: Playback Controls & Scrubber */}
      <div className="player-center">
        <div className="player-controls">
          {!isYouTube && onToggleShuffle && (
            <button
              type="button"
              className="ctrl-btn player-mode-btn"
              aria-label="Xáo trộn"
              aria-pressed={shuffle}
              data-active={shuffle}
              title={shuffle ? 'Tắt xáo trộn' : 'Bật xáo trộn'}
              onClick={onToggleShuffle}
            >
              <Shuffle size={17} aria-hidden="true" />
            </button>
          )}
          <button 
            type="button" 
            className="ctrl-btn" 
            aria-label="Bài trước" 
            disabled={!prev || (!state.track && !isYouTube)}
            onClick={prev}
          >
            <SkipBack size={18} />
          </button>
          <button
            type="button"
            className="ctrl-btn ctrl-btn-play"
            aria-label={isLoading ? 'Dừng tải' : playing ? 'Tạm dừng' : 'Phát'}
            disabled={(!state.track && !isYouTube && !canStartQueued) || checkingAvailability}
            onClick={onTogglePlayback}
          >
            {isLoading ? <LoaderCircle size={20} className="player-loading-icon" aria-hidden="true" /> : playing ? <Pause size={20} /> : <Play size={20} style={{marginLeft: '2px'}} />}
          </button>
          <button 
            type="button" 
            className="ctrl-btn" 
            aria-label="Bài tiếp theo" 
            disabled={!next}
            onClick={next}
          >
            <SkipForward size={18} />
          </button>
          {!isYouTube && onCycleRepeat && (
            <button
              type="button"
              className="ctrl-btn player-mode-btn"
              aria-label={repeatLabels[repeat]}
              data-active={repeat !== 'off'}
              title={repeatLabels[repeat]}
              onClick={onCycleRepeat}
            >
              {repeat === 'one' ? <Repeat1 size={17} aria-hidden="true" /> : <Repeat size={17} aria-hidden="true" />}
            </button>
          )}
        </div>

        <SeekBar
          key={mediaId}
          position={position}
          duration={duration}
          disabled={!mediaId || duration <= 0}
          onSeek={(seconds) => {
            if (isYouTube) {
              onYouTubeSeek?.(seconds);
            } else {
              player.seek(seconds);
            }
          }}
        />
      </div>

      {/* Right: Actions & Volume */}
      <div className="player-right">
        {onToggleLyrics && (
          <button
            type="button"
            className="ctrl-btn player-lyrics-toggle"
            onClick={onToggleLyrics}
            aria-label="Lời bài hát"
            aria-expanded={lyricsOpen}
            aria-controls={lyricsOpen ? 'desktop-lyrics' : undefined}
            title="Lời bài hát"
          >
            <Mic2 size={18} />
          </button>
        )}

        <button
          type="button"
          className="ctrl-btn player-queue-toggle"
          aria-label="Hàng đợi"
          title="Hàng đợi"
          aria-expanded={queueOpen}
          aria-controls={queueOpen ? 'playback-queue' : undefined}
          onClick={onToggleQueue}
        >
          <ListMusic size={20} aria-hidden="true" />
          {queueCount > 0 && <span className="player-queue-count" aria-hidden="true">{queueCount}</span>}
        </button>

        <div className="volume-control">
          <button type="button" className="ctrl-btn" onClick={toggleMute} aria-label={audibleVolume === 0 ? 'Bật âm' : 'Tắt âm'}>
            {audibleVolume === 0 ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <input
            className="volume-slider"
            aria-label="Âm lượng"
            type="range"
            min="0"
            max="1"
            step="0.05"
            value={audibleVolume}
            style={{'--range-progress': `${audibleVolume * 100}%`} as CSSProperties}
            onChange={(e) => handleVolumeChange(Number(e.target.value))}
          />
        </div>
      </div>

      {phaseMessage && <p className="player-phase" role="status">{phaseMessage}</p>}
      {isYouTube && youtube?.error && !phaseMessage && (
        <div className="player-error" role="alert" style={{display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'center'}}>
          <span>{youtube.error}</span>
          {youtube.blockedUrl && (
            <a
              href={youtube.blockedUrl}
              target="_blank"
              rel="noopener noreferrer"
              style={{color: 'var(--accent)', textDecoration: 'underline', display: 'inline-flex', alignItems: 'center', gap: '2px', fontSize: '11px', fontWeight: 600}}
            >
              Mở trên YouTube <ArrowUpRight size={12} aria-hidden="true" />
            </a>
          )}
          {youtube.errorCode === 5 && (
            <button
              type="button"
              onClick={onTogglePlayback}
              style={{background: 'rgba(255,255,255,0.1)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: '4px', padding: '2px 8px', fontSize: '11px', cursor: 'pointer'}}
            >
              Thử lại
            </button>
          )}
          {next && (
            <button
              type="button"
              onClick={next}
              style={{background: 'rgba(255,255,255,0.1)', border: '1px solid var(--border)', color: 'var(--text)', borderRadius: '4px', padding: '2px 8px', fontSize: '11px', cursor: 'pointer'}}
            >
              Bài tiếp theo
            </button>
          )}
        </div>
      )}
      {!isYouTube && state.error && !phaseMessage && <p className="player-error" role="alert">{state.error}</p>}
    </footer>
  );
}
