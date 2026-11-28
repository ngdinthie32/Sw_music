import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import { Link, useInRouterContext } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Clock,
  Disc3,
  Heart,
  Link2,
  ListMusic,
  ListPlus,
  Mic2,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  User,
} from 'lucide-react';
import { resolveOfficialYouTubeId, type Track } from '@swmusic/contracts';
import { CURATED_ALBUMS } from '../data/curatedAlbums';
import { useAdaptiveArtworkRgb } from '../player/artworkColor';
import { getPrimaryArtistHref } from '../player/artistDirectory';
import { player } from '../player/engine';
import { lyricsStore, useTrackLyricsState } from '../player/lyricsStore';
import {
  addTrackToPersonalPlaylist,
  createInstantPersonalPlaylist,
  isTrackInPersonalPlaylist,
  type UserPlaylist,
} from '../player/personalPlaylists';
import { playbackProgressStore, useDiscretePlayerState, usePlaybackProgress } from '../player/playbackProgressStore';
import { buildTrackShareUrl, formatShareTimestamp, isShareableTrack } from '../player/shareLinks';
import { cleanMusicTitle } from '../player/trackSources';
import type { RepeatMode } from '../player/queueTransport';
import { AttributionBadge } from './AttributionBadge';
import { CrossfadeArtwork } from './CrossfadeArtwork';
import { MarqueeText } from './MarqueeText';
import { SeekBar } from './SeekBar';
import { SyncedLyricsView } from './SyncedLyricsView';

function resolveTrackArt(track: Track | null | undefined): { url?: string; isYt: boolean } {
  if (!track) return { url: undefined, isYt: false };
  const isYt = track.provider === 'youtube'
    || Boolean(track.youtube_id)
    || track.id.startsWith('yt-')
    || Boolean(track.artwork_url?.includes('i.ytimg.com'));
  if (track.artwork_url) return { url: track.artwork_url, isYt };
  const ytId = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : '');
  if (ytId) return { url: `https://i.ytimg.com/vi/${resolveOfficialYouTubeId(ytId)}/hqdefault.jpg`, isYt: true };
  return { url: undefined, isYt };
}

function NowPlayingProgress({
  mediaId,
  propPosition,
  propDuration,
  hasTrack,
  onSeek,
}: {
  mediaId?: string;
  propPosition?: number;
  propDuration?: number;
  hasTrack: boolean;
  onSeek: (seconds: number) => void;
}) {
  const storeProgress = usePlaybackProgress();
  const resolvedPos = propPosition !== undefined ? propPosition : storeProgress.position;
  const resolvedDur = propDuration !== undefined ? propDuration : storeProgress.duration;
  return (
    <SeekBar
      key={mediaId}
      position={resolvedPos}
      duration={resolvedDur}
      disabled={!hasTrack || resolvedDur <= 0}
      onSeek={onSeek}
    />
  );
}

function SheetLyricsPreviewCard({
  track,
  propPosition,
  propDuration,
  onOpenLyrics,
}: {
  track: (Track & { localFile?: File }) | null;
  propPosition?: number;
  propDuration?: number;
  onOpenLyrics: () => void;
}) {
  const { entry, offsetSec } = useTrackLyricsState(track);
  const storeProgress = usePlaybackProgress();
  const position = propPosition !== undefined ? propPosition : storeProgress.position;
  const duration = propDuration !== undefined ? propDuration : storeProgress.duration;
  const effectiveDuration = duration > 0
    ? duration
    : (track?.duration_ms ? Math.round(track.duration_ms / 1000) : 0);

  useEffect(() => {
    if (!track) return;
    void lyricsStore.ensureLyrics(track, effectiveDuration);
  }, [track?.id, track?.title, track?.artist]);

  const effectiveTime = position + offsetSec;
  const activeIndex = entry.status === 'synced'
    ? entry.lines.reduce((acc, line, idx) => (line.time <= effectiveTime ? idx : acc), -1)
    : -1;

  const syncedWindow = useMemo(() => {
    if (entry.status !== 'synced' || entry.lines.length === 0) return [];
    const total = entry.lines.length;
    const focus = Math.max(0, activeIndex);
    const start = Math.max(0, Math.min(focus - 1, Math.max(0, total - 4)));
    return entry.lines.slice(start, start + 4).map((line, i) => ({
      key: `${line.time}-${start + i}`,
      text: line.text,
      active: activeIndex >= 0 ? start + i === activeIndex : i === 0,
    }));
  }, [activeIndex, entry.lines, entry.status]);

  const plainWindow = useMemo(() => {
    if (entry.status !== 'plain' || entry.plainLines.length === 0) return [];
    return entry.plainLines.slice(0, 4).map((text, i) => ({
      key: `plain-${i}`,
      text,
      active: i === 0,
    }));
  }, [entry.plainLines, entry.status]);

  const previewLines = syncedWindow.length > 0 ? syncedWindow : plainWindow;
  const isLoading = Boolean(track && (entry.status === 'loading' || entry.status === 'idle'));

  return (
    <section className="np-card sheet-lyrics-card" aria-label="Xem trước lời bài hát">
      <div className="np-card-head">
        <span className="np-card-label">Lời bài hát</span>
        <button type="button" className="sheet-lyrics-expand-btn" onClick={onOpenLyrics}>
          Mở rộng
        </button>
      </div>

      {!track ? (
        <p className="np-card-empty sheet-card-empty">Chọn một bài hát để xem lời đồng bộ.</p>
      ) : isLoading ? (
        <div className="sheet-lyrics-skeleton" role="status" aria-busy="true" aria-label="Đang tải lời bài hát">
          <span className="sw-skeleton sheet-lyrics-sk-line" style={{ width: '78%' }} />
          <span className="sw-skeleton sheet-lyrics-sk-line" style={{ width: '92%' }} />
          <span className="sw-skeleton sheet-lyrics-sk-line" style={{ width: '64%' }} />
        </div>
      ) : previewLines.length > 0 ? (
        <button
          type="button"
          className="sheet-lyrics-preview-body"
          onClick={onOpenLyrics}
          aria-label="Mở toàn bộ lời bài hát"
        >
          {previewLines.map((line) => (
            <span
              key={line.key}
              className={`sheet-lyrics-preview-line${line.active ? ' is-active' : ''}`}
            >
              {line.text}
            </span>
          ))}
        </button>
      ) : (
        <div className="sheet-lyrics-fallback">
          <p className="np-card-empty sheet-card-empty">
            {entry.status === 'instrumental'
              ? 'Bản nhạc không lời.'
              : entry.status === 'error'
                ? 'Tạm thời chưa kết nối được nguồn lời bài hát.'
                : 'Chưa tìm thấy lời tự động cho bài hát này.'}
          </p>
          <button type="button" className="sheet-lyrics-manual-btn" onClick={onOpenLyrics}>
            Tìm lời thủ công
          </button>
        </div>
      )}
    </section>
  );
}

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
  onPlayNextTrack?: () => void;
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
  jamActive?: boolean;
  onOpenJam?: () => void;
  onOpenShareStudio?: () => void;
  userId?: string | null;
  playlists?: UserPlaylist[];
  onRequireAuth?: () => void;
  onOpenPlaylists?: (playlistId?: string) => void;
  onOpenAlbum?: (albumId: string) => void;
  onOpenArtist?: (artistHref: string) => void;
  onDismissSheets?: () => void;
  onNotify?: (message: string) => void;
  onPlaylistChanged?: () => void;
}

function SheetCopyTimestampItem({
  track,
  propPosition,
  onCopyAtTime,
}: {
  track: Track | null | undefined;
  propPosition?: number;
  onCopyAtTime: (seconds: number, label: string) => void;
}) {
  const storeProgress = usePlaybackProgress();
  const currentSec = propPosition !== undefined ? propPosition : storeProgress.position;
  const label = formatShareTimestamp(currentSec);
  const shareable = isShareableTrack(track);
  if (!shareable) return null;

  return (
    <button
      type="button"
      className="sheet-action-item"
      onClick={() => onCopyAtTime(currentSec, label)}
    >
      <Clock size={20} aria-hidden="true" />
      <span>Sao chép liên kết tại mốc hiện tại ({label})</span>
    </button>
  );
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
  nextTrack = null,
  onPlayNextTrack,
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
  jamActive = false,
  onOpenJam,
  onOpenShareStudio,
  userId = null,
  playlists = [],
  onRequireAuth,
  onOpenPlaylists,
  onOpenAlbum,
  onOpenArtist,
  onDismissSheets,
  onNotify,
  onPlaylistChanged,
}: NowPlayingSheetProps) {
  const inRouter = useInRouterContext();
  const state = useDiscretePlayerState();
  const [showLyrics, setShowLyrics] = useState(false);
  const [actionMenuOpen, setActionMenuOpen] = useState(false);
  const [playlistPickerOpen, setPlaylistPickerOpen] = useState(false);
  const artSwipeRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    locked: 'x' | 'y' | null;
    dx: number;
  } | null>(null);

  const activeTrack = currentTrack !== undefined ? currentTrack : state.track;
  const isPlaying = propPlaying !== undefined ? propPlaying : state.playing;
  const handleSeek = propOnSeek ?? ((seconds: number) => player.seek(seconds));

  const { url: resolvedCoverUrl, isYt: isYtTrack } = resolveTrackArt(activeTrack);
  const sheetRgb = useAdaptiveArtworkRgb(resolvedCoverUrl, activeTrack?.id ?? 'now-playing');

  const matchedAlbum = useMemo(() => {
    if (!activeTrack) return null;
    const rawYt = activeTrack.youtube_id
      || (activeTrack.id.startsWith('yt-') ? activeTrack.id.slice(3) : (activeTrack.provider === 'youtube' ? activeTrack.id : ''));
    const normYt = rawYt ? resolveOfficialYouTubeId(rawYt) : '';
    if (normYt) {
      const byYt = CURATED_ALBUMS.find((album) =>
        album.tracks.some((t) => t.provider_track_id && resolveOfficialYouTubeId(t.provider_track_id) === normYt),
      );
      if (byYt) return byYt;
    }
    if (activeTrack.album) {
      const normName = activeTrack.album.trim().toLowerCase();
      return CURATED_ALBUMS.find((album) => album.release_title.trim().toLowerCase() === normName) ?? null;
    }
    return null;
  }, [activeTrack]);

  useEffect(() => {
    if (!isOpen) {
      setActionMenuOpen(false);
      setPlaylistPickerOpen(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!actionMenuOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (playlistPickerOpen) {
        setPlaylistPickerOpen(false);
      } else {
        setActionMenuOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [actionMenuOpen, playlistPickerOpen]);

  if (!isOpen) return null;

  const displayTitle = activeTrack
    ? (cleanMusicTitle(activeTrack.title) || activeTrack.title)
    : 'Chưa chọn bài';
  const displayArtist = activeTrack?.artist ?? 'SW Music';
  const nextArt = resolveTrackArt(nextTrack);
  const nextDisplayTitle = nextTrack ? (cleanMusicTitle(nextTrack.title) || nextTrack.title) : '';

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

  const closeActionMenu = () => {
    setActionMenuOpen(false);
    setPlaylistPickerOpen(false);
  };

  const handleOpenLyricsLayer = () => {
    if (onOpenLyrics) {
      onOpenLyrics();
    } else {
      setShowLyrics((prevState) => !prevState);
    }
  };

  const handleArtPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
    artSwipeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      locked: null,
      dx: 0,
    };
  };

  const handleArtPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const swipe = artSwipeRef.current;
    if (!swipe || swipe.pointerId !== event.pointerId) return;
    const dx = event.clientX - swipe.startX;
    const dy = event.clientY - swipe.startY;
    if (swipe.locked === null) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        swipe.locked = 'x';
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
        event.currentTarget.style.transition = 'none';
      } else if (Math.abs(dy) > 10 && Math.abs(dy) >= Math.abs(dx)) {
        swipe.locked = 'y';
        return;
      }
    }
    if (swipe.locked === 'x') {
      swipe.dx = dx;
      const reduced = typeof window !== 'undefined'
        && typeof window.matchMedia === 'function'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!reduced) {
        const restScale = isPlaying ? 1 : 0.92;
        event.currentTarget.style.transform = `translate3d(${(dx * 0.38).toFixed(1)}px, 0, 0) scale(${restScale})`;
      }
    }
  };

  const finishArtSwipe = (el: HTMLDivElement, triggerChange: boolean) => {
    const swipe = artSwipeRef.current;
    artSwipeRef.current = null;
    el.style.transition = '';
    el.style.transform = '';
    if (!triggerChange || swipe?.locked !== 'x') return;
    if (swipe.dx <= -56 && next) {
      next();
    } else if (swipe.dx >= 56 && prev) {
      prev();
    }
  };

  const handleCopyTrackLink = async (startSec?: number, timeLabel?: string) => {
    const deepShareUrl = buildTrackShareUrl(activeTrack, startSec);
    const rawYt = activeTrack?.youtube_id
      || (activeTrack?.id.startsWith('yt-') ? activeTrack.id.slice(3) : '');
    const shareUrl = deepShareUrl
      || (rawYt
        ? `https://www.youtube.com/watch?v=${resolveOfficialYouTubeId(rawYt)}`
        : activeTrack?.source_url || (typeof window !== 'undefined' ? window.location.href : ''));
    try {
      if (shareUrl && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(shareUrl);
      }
    } catch {}
    closeActionMenu();
    onNotify?.(
      timeLabel
        ? `Đã sao chép liên kết tại mốc ${timeLabel}.`
        : 'Đã sao chép liên kết.',
    );
  };

  const artistHref = activeTrack ? getPrimaryArtistHref(activeTrack.artist) : null;

  const handleSelectAddToPlaylist = () => {
    if (!userId) {
      closeActionMenu();
      if (onRequireAuth) {
        onRequireAuth();
      } else {
        onOpenPlaylists?.();
      }
      return;
    }
    setPlaylistPickerOpen(true);
  };

  const handleAddTrackToPlaylist = (pl: UserPlaylist) => {
    if (!userId || !activeTrack) return;
    const res = addTrackToPersonalPlaylist(userId, pl.id, activeTrack);
    closeActionMenu();
    if (res.status === 'added') {
      onPlaylistChanged?.();
      onNotify?.(`Đã thêm vào “${pl.name}”.`);
    } else if (res.status === 'duplicate') {
      onNotify?.(`Bài hát đã có trong “${pl.name}”.`);
    } else {
      onNotify?.('Không thể thêm bài hát này vào danh sách phát.');
    }
  };

  const handleCreatePlaylistWithCurrent = () => {
    if (!userId || !activeTrack) return;
    const created = createInstantPersonalPlaylist(userId, activeTrack);
    closeActionMenu();
    if (created) {
      onPlaylistChanged?.();
      onNotify?.(`Đã tạo danh sách phát “${created.name}”.`);
    } else {
      onOpenPlaylists?.();
    }
  };

  return (
    <section
      className="mobile-now-playing-sheet open"
      role="dialog"
      aria-modal="true"
      aria-label="Đang phát nhạc"
      style={{ '--sheet-rgb': sheetRgb } as CSSProperties}
    >
      <div className="sheet-stage">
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
            onClick={() => setActionMenuOpen(true)}
            aria-label="Tùy chọn bài đang phát"
            aria-expanded={actionMenuOpen}
            aria-haspopup="dialog"
          >
            <MoreHorizontal size={22} aria-hidden="true" />
          </button>
        </div>

        <div className="sheet-body">
          <div
            className={`sheet-artwork-wrap${isPlaying ? ' is-playing' : ' is-paused'}`}
            data-playing={isPlaying ? 'true' : 'false'}
            onPointerDown={handleArtPointerDown}
            onPointerMove={handleArtPointerMove}
            onPointerUp={(event) => finishArtSwipe(event.currentTarget, true)}
            onPointerCancel={(event) => finishArtSwipe(event.currentTarget, false)}
          >
            <CrossfadeArtwork
              src={resolvedCoverUrl}
              alt={displayTitle}
              isYouTube={isYtTrack}
              className="np-artwork"
              imgClassName="sheet-artwork"
              fallbackIconSize={76}
            />
          </div>

          <div className="sheet-meta">
            <div className="sheet-meta-text">
              <h2 className="sheet-title">
                <MarqueeText text={displayTitle} title={activeTrack?.title} />
              </h2>
              <p className="sheet-artist">
                {artistHref && inRouter ? (
                  <Link
                    to={artistHref}
                    className="sw-artist-link"
                    onClick={() => {
                      if (onDismissSheets) onDismissSheets();
                      else onClose();
                    }}
                  >
                    {displayArtist}
                  </Link>
                ) : (
                  displayArtist
                )}
              </p>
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

          <NowPlayingProgress
            mediaId={activeTrack?.id}
            propPosition={propPosition}
            propDuration={propDuration}
            hasTrack={Boolean(activeTrack)}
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
              className={`ctrl-btn ctrl-btn-play${loading ? ' is-loading' : ''}`}
              aria-label={loading ? 'Đang tải' : isPlaying ? 'Tạm dừng' : 'Phát'}
              data-loading={loading ? 'true' : undefined}
              disabled={!activeTrack || loading}
              onClick={onTogglePlayback}
            >
              {isPlaying ? (
                <Pause size={28} fill="currentColor" aria-hidden="true" />
              ) : (
                <Play size={28} fill="currentColor" className="sw-play-optical" aria-hidden="true" />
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
            onClick={handleOpenLyricsLayer}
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
      </div>

      <div className="sheet-cards">
        <section className="np-card sheet-preview-card" aria-label="Tiếp theo trong hàng đợi">
          <div className="np-card-head">
            <span className="np-card-label">Tiếp theo trong hàng đợi</span>
            <button type="button" className="np-card-link sheet-card-action" onClick={() => onOpenQueue?.()}>
              Mở hàng đợi
            </button>
          </div>

          {nextTrack ? (
            <button
              type="button"
              className="np-next-row sheet-next-row"
              aria-label={`Phát tiếp theo ${nextDisplayTitle} của ${nextTrack.artist}`}
              onClick={() => {
                if (onPlayNextTrack) {
                  onPlayNextTrack();
                } else if (next) {
                  next();
                } else {
                  onOpenQueue?.();
                }
              }}
            >
              <span className="np-next-thumb" aria-hidden="true">
                {nextArt.url ? (
                  <img
                    src={nextArt.url}
                    alt=""
                    loading="lazy"
                    className={nextArt.isYt ? 'is-yt-crop' : undefined}
                  />
                ) : (
                  <Disc3 size={18} />
                )}
              </span>
              <span className="np-next-info">
                <strong>{nextDisplayTitle}</strong>
                <small>{nextTrack.artist}</small>
              </span>
              <span className="sheet-next-play" aria-hidden="true">
                <Play size={16} fill="currentColor" className="sw-play-optical" />
              </span>
            </button>
          ) : (
            <p className="np-card-empty sheet-card-empty">
              Chưa có bài tiếp theo. Mở hàng đợi để chọn thêm nhạc yêu thích.
            </p>
          )}
        </section>

        <SheetLyricsPreviewCard
          track={activeTrack ?? null}
          propPosition={propPosition}
          propDuration={propDuration}
          onOpenLyrics={handleOpenLyricsLayer}
        />
      </div>

      {!onOpenLyrics && showLyrics && (
        <div className="sheet-inline-lyrics">
          <SyncedLyricsView track={activeTrack ?? null} position={propPosition} duration={propDuration} />
        </div>
      )}

      {actionMenuOpen && (
        <div
          className="sheet-action-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) closeActionMenu();
          }}
        >
          <div
            className="sheet-action-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Menu hành động bài đang phát"
          >
            <div className="sheet-action-grab" aria-hidden="true" />
            <div className="sheet-action-head">
              {playlistPickerOpen && (
                <button
                  type="button"
                  className="sheet-action-back"
                  aria-label="Quay lại menu hành động"
                  onClick={() => setPlaylistPickerOpen(false)}
                >
                  <ArrowLeft size={18} aria-hidden="true" />
                </button>
              )}
              <span className="np-next-thumb sheet-action-thumb" aria-hidden="true">
                {resolvedCoverUrl ? (
                  <img
                    src={resolvedCoverUrl}
                    alt=""
                    className={isYtTrack ? 'is-yt-crop' : undefined}
                  />
                ) : (
                  <Disc3 size={20} />
                )}
              </span>
              <div className="np-next-info">
                <strong>{playlistPickerOpen ? 'Chọn danh sách phát' : displayTitle}</strong>
                <small>{displayArtist}</small>
              </div>
            </div>

            {playlistPickerOpen ? (
              <div className="sheet-action-list">
                <button
                  type="button"
                  className="sheet-action-item"
                  onClick={handleCreatePlaylistWithCurrent}
                >
                  <Plus size={20} aria-hidden="true" />
                  <span>Tạo danh sách phát mới</span>
                </button>
                {playlists.map((pl) => {
                  const alreadyIn = activeTrack ? isTrackInPersonalPlaylist(pl, activeTrack) : false;
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      className="sheet-action-item"
                      onClick={() => handleAddTrackToPlaylist(pl)}
                    >
                      {alreadyIn ? (
                        <Check size={20} color="var(--accent)" aria-hidden="true" />
                      ) : (
                        <ListMusic size={20} aria-hidden="true" />
                      )}
                      <span>{pl.name}</span>
                    </button>
                  );
                })}
                {onOpenPlaylists && (
                  <button
                    type="button"
                    className="sheet-action-item"
                    onClick={() => {
                      closeActionMenu();
                      onOpenPlaylists();
                    }}
                  >
                    <ListPlus size={20} aria-hidden="true" />
                    <span>Quản lý danh sách phát</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="sheet-action-list">
                <button
                  type="button"
                  className="sheet-action-item"
                  disabled={!activeTrack || !onFavorite}
                  onClick={() => {
                    closeActionMenu();
                    onFavorite?.();
                  }}
                >
                  <Heart
                    size={20}
                    fill={liked ? 'var(--accent)' : 'none'}
                    color={liked ? 'var(--accent)' : 'currentColor'}
                    aria-hidden="true"
                  />
                  <span>{liked ? 'Đã thích' : 'Thêm vào Bài hát yêu thích'}</span>
                </button>

                <button
                  type="button"
                  className="sheet-action-item"
                  disabled={!activeTrack}
                  onClick={handleSelectAddToPlaylist}
                >
                  <ListPlus size={20} aria-hidden="true" />
                  <span>Thêm vào danh sách phát</span>
                </button>

                {artistHref && (
                  <button
                    type="button"
                    className="sheet-action-item"
                    onClick={() => {
                      closeActionMenu();
                      if (onOpenArtist) {
                        onOpenArtist(artistHref);
                      } else {
                        onClose();
                      }
                    }}
                  >
                    <User size={20} aria-hidden="true" />
                    <span>Xem nghệ sĩ</span>
                  </button>
                )}

                {matchedAlbum && (
                  <button
                    type="button"
                    className="sheet-action-item"
                    onClick={() => {
                      closeActionMenu();
                      onOpenAlbum?.(matchedAlbum.release_id);
                    }}
                  >
                    <Disc3 size={20} aria-hidden="true" />
                    <span>Xem album</span>
                  </button>
                )}

                <button
                  type="button"
                  className="sheet-action-item"
                  onClick={() => {
                    closeActionMenu();
                    onOpenQueue?.();
                  }}
                >
                  <ListMusic size={20} aria-hidden="true" />
                  <span>Mở hàng đợi</span>
                </button>

                <button
                  type="button"
                  className="sheet-action-item"
                  onClick={() => {
                    closeActionMenu();
                    handleOpenLyricsLayer();
                  }}
                >
                  <Mic2 size={20} aria-hidden="true" />
                  <span>Xem lời bài hát</span>
                </button>

                {onOpenJam && (
                  <button
                    type="button"
                    className="sheet-action-item"
                    data-testid="sheet-open-jam"
                    onClick={() => {
                      closeActionMenu();
                      onOpenJam();
                    }}
                  >
                    <Radio size={20} color={jamActive ? 'var(--accent)' : 'currentColor'} aria-hidden="true" />
                    <span>{jamActive ? 'Nghe chung (Live Jam) • Đang mở' : 'Nghe chung (Live Jam)'}</span>
                  </button>
                )}

                {onOpenShareStudio && (
                  <button
                    type="button"
                    className="sheet-action-item"
                    data-testid="sheet-open-share-studio"
                    disabled={!activeTrack}
                    onClick={() => {
                      closeActionMenu();
                      onOpenShareStudio();
                    }}
                  >
                    <Sparkles size={20} aria-hidden="true" />
                    <span>Tạo thẻ lời bài hát / Chia sẻ</span>
                  </button>
                )}

                <button
                  type="button"
                  className="sheet-action-item"
                  disabled={!activeTrack}
                  onClick={() => void handleCopyTrackLink()}
                >
                  <Link2 size={20} aria-hidden="true" />
                  <span>Sao chép liên kết bài hát</span>
                </button>

                <SheetCopyTimestampItem
                  track={activeTrack}
                  propPosition={propPosition ?? playbackProgressStore.getSnapshot().position}
                  onCopyAtTime={(sec, label) => void handleCopyTrackLink(sec, label)}
                />
              </div>
            )}

            <button
              type="button"
              className="sheet-action-close"
              onClick={closeActionMenu}
            >
              Đóng
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
