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
  volume: controlledVolume,
  muted: controlledMuted,
  onVolumeChange: controlledVolumeChange,
  onToggleMute: controlledToggleMute,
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
  volume?: number;
  muted?: boolean;
  onVolumeChange?: (volume: number) => void;
  onToggleMute?: () => void;
  shuffle?: boolean;
  onToggleShuffle?: () => void;
  repeat?: keyof typeof repeatLabels;
  onCycleRepeat?: () => void;
  shortcutsEnabled?: boolean;
}) {
  const state = useSyncExternalStore(player.subscribe, player.getSnapshot);
  const [internalVolume, setInternalVolume] = useState(() => {
    try {
      const stored = localStorage.getItem('swmusic.volume');
      if (stored !== null) {
        const v = parseFloat(stored);
        if (Number.isFinite(v)) return Math.max(0, Math.min(1, v));
      }
    } catch {}
    return 1;
  });
  const [internalMuted, setInternalMuted] = useState(() => {
    try {
      return localStorage.getItem('swmusic.muted') === 'true';
    } catch {}
    return false;
  });
  const [scrubbingVolume, setScrubbingVolume] = useState(false);

  const isControlled = controlledVolume !== undefined;
  const currentVolume = isControlled ? controlledVolume : internalVolume;
  const currentMuted = controlledMuted !== undefined ? controlledMuted : internalMuted;
  const audibleVolume = currentMuted ? 0 : currentVolume;

  const isYouTube = Boolean(youtube?.video);
  const hasActiveTrack = Boolean(isYouTube || state.track);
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
    const clamped = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 1));
    if (controlledVolumeChange) {
      controlledVolumeChange(clamped);
      return;
    }
    setInternalVolume(clamped);
    const isMute = clamped === 0;
    setInternalMuted(isMute);
    try {
      localStorage.setItem('swmusic.volume', String(clamped));
      localStorage.setItem('swmusic.muted', String(isMute));
    } catch {}
    const audible = isMute ? 0 : clamped;
    player.volume(audible);
    onYouTubeVolume?.(audible);
  };

  const toggleMute = () => {
    if (controlledToggleMute) {
      controlledToggleMute();
      return;
    }
    if (currentMuted) {
      const restoredVolume = currentVolume || 0.5;
      setInternalVolume(restoredVolume);
      setInternalMuted(false);
      try {
        localStorage.setItem('swmusic.volume', String(restoredVolume));
        localStorage.setItem('swmusic.muted', 'false');
      } catch {}
      player.volume(restoredVolume);
      onYouTubeVolume?.(restoredVolume);
    } else {
      setInternalMuted(true);
      try {
        localStorage.setItem('swmusic.muted', 'true');
      } catch {}
      player.volume(0);
      onYouTubeVolume?.(0);
    }
  };

  const handleVolumeShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.metaKey || event.shiftKey
      || document.querySelector('dialog[open]')) return;
    const target = event.target;
    if (target instanceof Element && target.closest('input, textarea, select, button, a, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="slider"]')) return;

    if (event.ctrlKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
      event.preventDefault();
      const step = event.key === 'ArrowUp' ? 0.1 : -0.1;
      const nextVal = Math.min(1, Math.max(0, Math.round((audibleVolume + step) * 100) / 100));
      handleVolumeChange(nextVal);
    } else if (!event.ctrlKey && !event.repeat && event.key.toLowerCase() === 'm') {
      event.preventDefault();
      toggleMute();
    }
  });

  useEffect(() => {
    if (!shortcutsEnabled) return;
    const onKeyDown = (event: KeyboardEvent) => handleVolumeShortcut(event);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsEnabled]);

  return (
    <footer className={`player-bar${hasActiveTrack ? '' : ' player-bar--empty'}`} aria-label="Trình phát nhạc">
      {/* Left: Track Information */}
      <div className="player-track-info">
        <div className="player-track-summary">
          {artwork ? (
            <span className="player-thumb">
              <img
                key={artwork}
                src={artwork}
                alt=""
                className={`player-thumb-img${isYouTube || artwork.includes('i.ytimg.com') ? ' is-yt' : ''}`}
                onError={(e) => {
                  const thumbWrap = e.currentTarget.parentElement;
                  if (thumbWrap) thumbWrap.style.display = 'none';
                }}
              />
            </span>
          ) : (
            <span className="player-thumb player-thumb-placeholder" aria-hidden="true">
              <Disc3 size={22} />
            </span>
          )}

          <div className="player-meta">
            <strong title={title}>{title ?? 'Chọn một bài để nghe'}</strong>
            <span title={artist}>{artist ?? 'Khám phá âm nhạc độc lập.'}</span>
            {isYouTube ? (
              <span className="attribution-badge player-source-tag">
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
          {onToggleShuffle && (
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
          {onCycleRepeat && (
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

        <div className="volume-control" data-scrubbing={scrubbingVolume ? 'true' : undefined}>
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
            data-scrubbing={scrubbingVolume ? 'true' : undefined}
            style={{'--range-progress': `${audibleVolume * 100}%`} as CSSProperties}
            onPointerDown={(event) => {
              if (!event.isPrimary || event.button !== 0) return;
              setScrubbingVolume(true);
              try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
            }}
            onPointerUp={() => setScrubbingVolume(false)}
            onPointerCancel={() => setScrubbingVolume(false)}
            onLostPointerCapture={() => setScrubbingVolume(false)}
            onChange={(e) => handleVolumeChange(Number(e.target.value))}
          />
        </div>
      </div>

      {phaseMessage && <p className="player-phase" role="status">{phaseMessage}</p>}
      {isYouTube && youtube?.error && !phaseMessage && (
        <div className="player-error" role="alert">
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
              className="player-error-action"
              onClick={onTogglePlayback}
            >
              Thử lại
            </button>
          )}
          {next && (
            <button
              type="button"
              className="player-error-action"
              onClick={next}
            >
              Bài tiếp theo
            </button>
          )}
        </div>
      )}
      {!isYouTube && state.error && !phaseMessage && <p className="player-error" role="alert">{state.error}</p>}
      <div className="mini-player-progress" aria-hidden="true">
        <span style={{ transform: `scaleX(${duration > 0 ? Math.min(1, Math.max(0, position / duration)) : 0})` }} />
      </div>
    </footer>
  );
}
