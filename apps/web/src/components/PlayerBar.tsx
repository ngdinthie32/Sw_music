import {useEffect, useEffectEvent, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent} from 'react';
import {Link, useInRouterContext} from 'react-router-dom';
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
  ChevronUp,
  Mic2,
  ListMusic,
  ArrowUpRight,
  SquarePlay,
  Maximize2,
  PictureInPicture2,
  Radio,
} from 'lucide-react';
import {useAdaptiveArtworkRgb} from '../player/artworkColor';
import {getPrimaryArtistHref} from '../player/artistDirectory';
import {player} from '../player/engine';
import {useDiscretePlayerState, usePlaybackProgress} from '../player/playbackProgressStore';
import {cleanMusicTitle, toYouTubeTrack} from '../player/trackSources';
import {SeekBar} from './SeekBar';
import {AttributionBadge} from './AttributionBadge';
import {CrossfadeArtwork, isFourByThreeYouTubeThumb, resolveHighResTrackArtwork} from './CrossfadeArtwork';
import {MarqueeText} from './MarqueeText';
import {stripRedundantArtistPrefix} from './useUnifiedSearch';
import type {YouTubePlayback} from './YouTubeEmbedPlayer';

function PlayerSeekSection({
  isYouTube,
  mediaId,
  disabled = false,
  onYouTubeSeek,
}: {
  isYouTube: boolean;
  mediaId?: string;
  disabled?: boolean;
  onYouTubeSeek?: (seconds: number) => void;
}) {
  const {position, duration} = usePlaybackProgress();
  return (
    <SeekBar
      key={mediaId}
      position={position}
      duration={duration}
      disabled={disabled || !mediaId || duration <= 0}
      onSeek={(seconds) => {
        if (disabled) return;
        if (isYouTube) {
          onYouTubeSeek?.(seconds);
        } else {
          player.seek(seconds);
        }
      }}
    />
  );
}

function MiniPlayerProgressBar() {
  const {position, duration} = usePlaybackProgress();
  return (
    <div className="mini-player-progress" aria-hidden="true">
      <span style={{transform: `scaleX(${duration > 0 ? Math.min(1, Math.max(0, position / duration)) : 0})`}} />
    </div>
  );
}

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
  nowPlayingOpen = false,
  onToggleNowPlaying,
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
  cinemaOpen = false,
  onToggleCinema,
  pipSupported = false,
  pipOpen = false,
  onTogglePip,
  jamOpen = false,
  jamActive = false,
  jamListenerLocked = false,
  onToggleJam,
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
  nowPlayingOpen?: boolean;
  onToggleNowPlaying?: () => void;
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
  cinemaOpen?: boolean;
  onToggleCinema?: () => void;
  pipSupported?: boolean;
  pipOpen?: boolean;
  onTogglePip?: () => void;
  jamOpen?: boolean;
  jamActive?: boolean;
  jamListenerLocked?: boolean;
  onToggleJam?: () => void;
}) {
  const inRouter = useInRouterContext();
  const state = useDiscretePlayerState();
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

  const rawTitle = isYouTube ? youtube?.video.title : state.track?.title;
  const artist = isYouTube ? (youtube?.video.artist || 'YouTube') : state.track?.artist;
  const title = rawTitle
    ? stripRedundantArtistPrefix(cleanMusicTitle(rawTitle) || rawTitle, artist)
    : undefined;
  const { url: resolvedYtArtwork, isYt: resolvedYtIsThumb } = useMemo(() => {
    if (!isYouTube || !youtube?.video) return { url: null, isYt: false };
    if (
      youtube.video.artwork_url
      && !/i\.ytimg\.com\/vi\/[^/]+\/(?:mq|hq|default)default\.jpg/i.test(youtube.video.artwork_url)
    ) {
      return {
        url: youtube.video.artwork_url,
        isYt: isFourByThreeYouTubeThumb(youtube.video.artwork_url, false),
      };
    }
    const highRes = resolveHighResTrackArtwork(toYouTubeTrack(youtube.video));
    if (highRes.url) return highRes;
    const fallback =
      youtube.video.artwork_url
      || (youtube.video.id ? `https://i.ytimg.com/vi/${youtube.video.id}/hqdefault.jpg` : null);
    return {
      url: fallback,
      isYt: isFourByThreeYouTubeThumb(fallback, true),
    };
  }, [isYouTube, youtube?.video]);
  const artwork = isYouTube ? (resolvedYtArtwork ?? undefined) : state.track?.artwork_url;
  const isYtArtworkCrop = isYouTube
    ? isFourByThreeYouTubeThumb(artwork, resolvedYtIsThumb)
    : isFourByThreeYouTubeThumb(artwork, false);
  const mediaId = isYouTube ? youtube?.video.id : state.track?.id;
  const miniRgb = useAdaptiveArtworkRgb(artwork ?? undefined, mediaId || 'mini-player');
  const summaryRef = useRef<HTMLDivElement>(null);
  const miniSwipeRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    dx: number;
    dy: number;
    swiping: boolean;
  } | null>(null);
  const suppressOpenClickRef = useRef(false);
  const phaseMessage = checkingAvailability
    ? 'Đang kiểm tra nguồn phát…'
    : isLoading
      ? 'Đang tải nhạc…'
      : isBuffering
        ? 'Đang đệm…'
        : jamListenerLocked
          ? 'Đồng bộ cùng Chủ phòng'
          : '';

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
    if (target instanceof Element && target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [role="slider"]')) return;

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

  const handleMiniPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
    suppressOpenClickRef.current = false;
    miniSwipeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      dx: 0,
      dy: 0,
      swiping: false,
    };
  };

  const handleMiniPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const swipe = miniSwipeRef.current;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    const dx = event.clientX - swipe.startX;
    const dy = event.clientY - swipe.startY;
    swipe.dx = dx;
    swipe.dy = dy;
    if (!swipe.swiping && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.25) {
      swipe.swiping = true;
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
      if (summaryRef.current) summaryRef.current.style.transition = 'none';
    }
    if (swipe.swiping && summaryRef.current) {
      const clamped = Math.max(-44, Math.min(44, dx * 0.42));
      summaryRef.current.style.transform = `translate3d(${clamped.toFixed(1)}px, 0, 0)`;
    }
  };

  const finishMiniSwipe = (triggerChange: boolean) => {
    const swipe = miniSwipeRef.current;
    miniSwipeRef.current = null;
    if (summaryRef.current) {
      summaryRef.current.style.transition = '';
      summaryRef.current.style.transform = '';
    }
    if (!swipe) return;
    if (Math.abs(swipe.dx) >= 8 || Math.abs(swipe.dy) >= 8) {
      suppressOpenClickRef.current = true;
    }
    if (!triggerChange || !swipe.swiping || jamListenerLocked) return;
    if (swipe.dx <= -48 && next) {
      next();
    } else if (swipe.dx >= 48 && prev) {
      prev();
    }
  };

  return (
    <footer
      className={`player-bar${hasActiveTrack ? '' : ' player-bar--empty'}`}
      data-jam-locked={jamListenerLocked ? 'true' : undefined}
      style={{'--mini-rgb': miniRgb} as CSSProperties}
      aria-label="Trình phát nhạc"
    >
      {/* Left: Track Information */}
      <div className="player-track-info">
        <div ref={summaryRef} className="player-track-summary">
          <CrossfadeArtwork
            src={artwork}
            alt=""
            isYouTube={isYtArtworkCrop}
            className={`player-thumb${artwork ? '' : ' player-thumb-placeholder'}`}
            imgClassName="player-thumb-img"
            fallbackIconSize={22}
          />

          <div className="player-meta">
            <MarqueeText as="strong" text={title ?? 'Chọn một bài để nghe'} title={title} />
            <span title={artist}>
              {hasActiveTrack && inRouter && getPrimaryArtistHref(artist) ? (
                <Link to={getPrimaryArtistHref(artist)!} className="sw-artist-link">
                  {artist}
                </Link>
              ) : (
                artist ?? 'Khám phá âm nhạc độc lập.'
              )}
            </span>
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
              onPointerDown={handleMiniPointerDown}
              onPointerMove={handleMiniPointerMove}
              onPointerUp={() => finishMiniSwipe(true)}
              onPointerCancel={() => finishMiniSwipe(false)}
              onClick={(event) => {
                if (suppressOpenClickRef.current) {
                  suppressOpenClickRef.current = false;
                  event.preventDefault();
                  return;
                }
                onOpenMobileSheet();
              }}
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
            data-tooltip={liked ? 'Bỏ yêu thích' : 'Yêu thích'}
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
              data-tooltip={jamListenerLocked ? 'Đồng bộ cùng Chủ phòng' : (shuffle ? 'Tắt phát ngẫu nhiên' : 'Phát ngẫu nhiên')}
              disabled={jamListenerLocked}
              onClick={onToggleShuffle}
            >
              <Shuffle size={17} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            className="ctrl-btn"
            aria-label="Bài trước"
            data-tooltip={jamListenerLocked ? 'Đồng bộ cùng Chủ phòng' : 'Bài trước'}
            disabled={jamListenerLocked || !prev || (!state.track && !isYouTube)}
            onClick={prev}
          >
            <SkipBack size={18} />
          </button>
          <button
            type="button"
            className={`ctrl-btn ctrl-btn-play${isLoading ? ' is-loading' : ''}`}
            aria-label={isLoading ? 'Dừng tải' : playing ? 'Tạm dừng' : 'Phát'}
            data-tooltip={jamListenerLocked ? 'Đồng bộ cùng Chủ phòng' : (isLoading ? 'Đang tải' : playing ? 'Tạm dừng' : 'Phát')}
            data-loading={isLoading ? 'true' : undefined}
            disabled={jamListenerLocked || (!state.track && !isYouTube && !canStartQueued) || checkingAvailability}
            onClick={onTogglePlayback}
          >
            {playing ? <Pause size={20} /> : <Play size={20} style={{marginLeft: '2px'}} />}
          </button>
          <button
            type="button"
            className="ctrl-btn"
            aria-label="Bài tiếp theo"
            data-tooltip={jamListenerLocked ? 'Đồng bộ cùng Chủ phòng' : 'Bài tiếp theo'}
            disabled={jamListenerLocked || !next}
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
              data-tooltip={jamListenerLocked ? 'Đồng bộ cùng Chủ phòng' : repeatLabels[repeat]}
              disabled={jamListenerLocked}
              onClick={onCycleRepeat}
            >
              {repeat === 'one' ? <Repeat1 size={17} aria-hidden="true" /> : <Repeat size={17} aria-hidden="true" />}
            </button>
          )}
        </div>

        <PlayerSeekSection
          isYouTube={isYouTube}
          mediaId={mediaId}
          disabled={jamListenerLocked}
          onYouTubeSeek={onYouTubeSeek}
        />
      </div>

      {/* Right: Actions & Volume */}
      <div className="player-right">
        {onToggleNowPlaying && (
          <button
            type="button"
            className="ctrl-btn player-now-playing-toggle"
            onClick={onToggleNowPlaying}
            aria-label="Chế độ đang phát"
            aria-expanded={nowPlayingOpen}
            aria-controls={nowPlayingOpen ? 'desktop-now-playing' : undefined}
            data-tooltip="Chế độ đang phát"
          >
            <SquarePlay size={18} aria-hidden="true" />
          </button>
        )}

        {onToggleLyrics && (
          <button
            type="button"
            className="ctrl-btn player-lyrics-toggle"
            onClick={onToggleLyrics}
            aria-label="Lời bài hát"
            aria-expanded={lyricsOpen}
            aria-controls={lyricsOpen ? 'desktop-lyrics' : undefined}
            data-tooltip="Lời bài hát"
          >
            <Mic2 size={18} />
          </button>
        )}

        <button
          type="button"
          className="ctrl-btn player-queue-toggle"
          aria-label="Hàng đợi"
          data-tooltip="Hàng đợi"
          aria-expanded={queueOpen}
          aria-controls={queueOpen ? 'playback-queue' : undefined}
          onClick={onToggleQueue}
        >
          <ListMusic size={20} aria-hidden="true" />
          {queueCount > 0 && <span className="player-queue-count" aria-hidden="true">{queueCount}</span>}
        </button>

        {onToggleJam && (
          <button
            type="button"
            className="ctrl-btn player-jam-toggle"
            aria-label="Nghe chung (Live Jam)"
            aria-expanded={jamOpen}
            aria-controls={jamOpen ? 'sw-jam-panel' : undefined}
            data-active={jamActive || jamOpen ? 'true' : undefined}
            data-tooltip={jamActive ? 'Đang trong phòng Nghe chung' : 'Nghe chung (Live Jam)'}
            onClick={onToggleJam}
          >
            <Radio size={18} aria-hidden="true" />
          </button>
        )}

        <div className="volume-control" data-scrubbing={scrubbingVolume ? 'true' : undefined}>
          <button
            type="button"
            className="ctrl-btn"
            onClick={toggleMute}
            aria-label={audibleVolume === 0 ? 'Bật âm' : 'Tắt âm'}
            data-tooltip={audibleVolume === 0 ? 'Bật tiếng' : 'Tắt tiếng'}
            data-tooltip-align="end"
          >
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

        {pipSupported && onTogglePip && (
          <button
            type="button"
            className="ctrl-btn player-pip-toggle"
            aria-label={pipOpen ? 'Đóng trình phát nổi' : 'Trình phát nổi'}
            aria-pressed={pipOpen}
            data-active={pipOpen ? 'true' : undefined}
            data-tooltip={pipOpen ? 'Đóng trình phát nổi' : 'Trình phát nổi'}
            data-tooltip-align="end"
            disabled={!hasActiveTrack && !pipOpen}
            onClick={onTogglePip}
          >
            <PictureInPicture2 size={18} aria-hidden="true" />
          </button>
        )}

        {onToggleCinema && (
          <button
            type="button"
            className="ctrl-btn player-cinema-toggle"
            aria-label="Chế độ sân khấu (F / F11)"
            aria-expanded={cinemaOpen}
            data-active={cinemaOpen ? 'true' : undefined}
            data-tooltip="Chế độ sân khấu (F / F11)"
            data-tooltip-align="end"
            disabled={!hasActiveTrack && !cinemaOpen}
            onClick={onToggleCinema}
          >
            <Maximize2 size={17} aria-hidden="true" />
          </button>
        )}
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
          {next && !jamListenerLocked && (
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
      <MiniPlayerProgressBar />
    </footer>
  );
}
