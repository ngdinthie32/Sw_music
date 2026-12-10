import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  AlignJustify,
  ArrowUpDown,
  Check,
  CheckCircle,
  ChevronDown,
  Disc3,
  Library,
  List,
  ListPlus,
  Music,
  Pause,
  Play,
  Plus,
  Search,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import type { PlaybackContext } from '@swmusic/contracts';
import { normalizeMusicQuery } from '../data/openCatalog';
import {
  addLocalTracks,
  listLocalTracks,
  removeLocalTrack,
  resolveLocalTrackDisplay,
  type LocalTrack,
} from '../player/localLibrary';
import { usePlaybackProgressSelector } from '../player/playbackProgressStore';
import { EqualizerBars } from './EqualizerBars';
import { DetailHeroTracksSkeleton } from './PageSkeletons';
import { computeFloatingMenuCoords } from './PlaylistArtwork';
import { StickyScrollHeader } from './StickyScrollHeader';
import type { ToastInput } from './YouTubePlaylistsPage';
import './youtube-playlists.css';

const LOCAL_LIBRARY_ADAPTIVE_RGB = '18, 108, 102';

type LocalSortOption = 'recent' | 'title' | 'artist' | 'duration';
type LocalViewMode = 'list' | 'compact';

const LOCAL_SORT_OPTIONS: ReadonlyArray<{ id: LocalSortOption; label: string }> = [
  { id: 'recent', label: 'Mới thêm gần đây' },
  { id: 'title', label: 'Tiêu đề' },
  { id: 'artist', label: 'Nghệ sĩ' },
  { id: 'duration', label: 'Thời lượng' },
];

const supportsPopover = typeof HTMLElement !== 'undefined'
  && Object.hasOwn(HTMLElement.prototype, 'popover')
  && !/jsdom|happy-dom/i.test(navigator.userAgent ?? '');

function formatTrackDuration(durationMs: number): string {
  const totalSeconds = Math.max(0, Math.round((durationMs || 0) / 1000));
  if (!totalSeconds) return '—';
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatTotalDuration(totalMs: number): string {
  if (totalMs <= 0) return '';
  const minutes = Math.max(1, Math.round(totalMs / 60000));
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return mins > 0 ? `${hours} giờ ${mins} phút` : `${hours} giờ`;
  }
  return `${minutes} phút`;
}

export function LocalLibraryPage({
  tracks,
  onChange,
  activeId,
  playing,
  loading,
  loadError,
  onTogglePlayback,
  onPlayTrack,
  onAddToQueue,
  onTrackRemoved,
  onNotify,
}: {
  tracks: LocalTrack[];
  onChange: (tracks: LocalTrack[]) => void;
  activeId?: string;
  playing: boolean;
  loading: boolean;
  loadError: string;
  onTogglePlayback: () => void;
  onPlayTrack: (track: LocalTrack, context: PlaybackContext, queue: LocalTrack[]) => void;
  onAddToQueue: (track: LocalTrack, context: PlaybackContext) => void;
  onTrackRemoved: (track: LocalTrack) => void;
  onNotify?: (notice: ToastInput) => void;
}) {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<LocalSortOption>('recent');
  const [viewMode, setViewMode] = useState<LocalViewMode>('list');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const [localToast, setLocalToast] = useState<string>('');
  const [sortMenu, setSortMenu] = useState<{
    anchorRect: { left: number; right: number; top: number; bottom: number };
    triggerEl: HTMLButtonElement | null;
  } | null>(null);
  const [menuCoords, setMenuCoords] = useState<{ left: number; top: number }>({ left: 8, top: 8 });

  const heroSentinelRef = useRef<HTMLDivElement>(null);
  const sortMenuRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);
  const busy = loading || working;

  const activeLiveDurationSec = usePlaybackProgressSelector(
    (snap) => (activeId ? Math.round(snap.duration) : 0),
  );

  const notify = useCallback((message: string) => {
    if (onNotify) {
      onNotify(message);
      return;
    }
    setLocalToast(message);
  }, [onNotify]);

  useEffect(() => {
    if (!localToast) return;
    const timer = window.setTimeout(() => setLocalToast(''), 3500);
    return () => window.clearTimeout(timer);
  }, [localToast]);

  const closeSortMenu = useCallback((restoreFocus = false) => {
    const triggerEl = sortMenu?.triggerEl;
    if (supportsPopover && sortMenuRef.current?.matches(':popover-open')) {
      try { sortMenuRef.current.hidePopover(); } catch {}
    }
    setSortMenu(null);
    if (restoreFocus && triggerEl && triggerEl.isConnected) {
      queueMicrotask(() => triggerEl.focus({ preventScroll: true }));
    }
  }, [sortMenu?.triggerEl]);

  useLayoutEffect(() => {
    if (!sortMenu) return;
    const el = sortMenuRef.current;
    if (!el) return;
    if (supportsPopover && !el.matches(':popover-open')) {
      try { el.showPopover(); } catch {}
    }
    setMenuCoords(computeFloatingMenuCoords(el, sortMenu, 210, 176));
  }, [sortMenu]);

  useEffect(() => {
    if (!sortMenu) return;
    const el = sortMenuRef.current;
    if (el && !el.contains(document.activeElement)) {
      el.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true });
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (sortMenuRef.current?.contains(target)) return;
      if (sortMenu.triggerEl?.contains(target)) return;
      closeSortMenu(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeSortMenu(true);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [closeSortMenu, sortMenu]);

  const enrichedEntries = useMemo(() => {
    return tracks.map((track, originalIndex) => {
      const meta = resolveLocalTrackDisplay(track.title, track.artist);
      const isCurrent = activeId === track.id;
      const effectiveDurationMs = track.duration_ms > 0
        ? track.duration_ms
        : (isCurrent && activeLiveDurationSec > 0 ? activeLiveDurationSec * 1000 : 0);
      const playbackTrack: LocalTrack = (
        meta.title !== track.title
        || meta.artist !== track.artist
        || effectiveDurationMs !== track.duration_ms
      )
        ? { ...track, title: meta.title, artist: meta.artist, duration_ms: effectiveDurationMs }
        : track;
      return {
        track,
        playbackTrack,
        originalIndex,
        displayTitle: meta.title,
        displayArtist: meta.artist,
        durationMs: effectiveDurationMs,
      };
    });
  }, [activeId, activeLiveDurationSec, tracks]);

  const displayedEntries = useMemo(() => {
    const rawSearch = query.trim().toLocaleLowerCase('vi');
    const normSearch = normalizeMusicQuery(query);
    const filtered = rawSearch
      ? enrichedEntries.filter((entry) => {
          const haystackRaw = `${entry.displayTitle} ${entry.displayArtist} ${entry.track.album ?? ''}`.toLocaleLowerCase('vi');
          if (haystackRaw.includes(rawSearch)) return true;
          return normSearch ? normalizeMusicQuery(haystackRaw).includes(normSearch) : false;
        })
      : enrichedEntries;

    const sorted = [...filtered];
    if (sortBy === 'recent') {
      sorted.sort((a, b) => ((b.track.addedAt || 0) - (a.track.addedAt || 0)) || (b.originalIndex - a.originalIndex));
    } else if (sortBy === 'title') {
      sorted.sort((a, b) => a.displayTitle.localeCompare(b.displayTitle, 'vi', { sensitivity: 'base' }) || a.originalIndex - b.originalIndex);
    } else if (sortBy === 'artist') {
      sorted.sort((a, b) => a.displayArtist.localeCompare(b.displayArtist, 'vi', { sensitivity: 'base' }) || a.displayTitle.localeCompare(b.displayTitle, 'vi', { sensitivity: 'base' }));
    } else if (sortBy === 'duration') {
      sorted.sort((a, b) => a.durationMs - b.durationMs || a.originalIndex - b.originalIndex);
    }
    return sorted;
  }, [enrichedEntries, query, sortBy]);

  const displayedPlaybackTracks = useMemo(
    () => displayedEntries.map((entry) => entry.playbackTrack),
    [displayedEntries],
  );
  const allPlaybackTracks = useMemo(
    () => enrichedEntries.map((entry) => entry.playbackTrack),
    [enrichedEntries],
  );
  const totalDurationMs = useMemo(
    () => enrichedEntries.reduce((sum, entry) => sum + entry.durationMs, 0),
    [enrichedEntries],
  );
  const totalMinutesText = formatTotalDuration(totalDurationMs);
  const isLibraryActive = Boolean(activeId && tracks.some((track) => track.id === activeId));
  const isLibraryPlaying = isLibraryActive && playing;
  const sortLabel = LOCAL_SORT_OPTIONS.find((opt) => opt.id === sortBy)?.label ?? 'Mới thêm gần đây';

  async function importFiles(files: File[]) {
    if (!files.length || busy) return;
    setWorking(true);
    setError('');
    try {
      const result = await addLocalTracks(files);
      onChange(await listLocalTracks());
      if (result.added) {
        notify(`Đã thêm ${result.added} tệp nhạc vào Nhạc trên máy.`);
      }
      if (result.skipped) {
        setError(`${result.skipped} tệp bị bỏ qua vì trống, sai định dạng hoặc thiếu tệp nhạc trùng tên.`);
      }
    } catch {
      setError('Không lưu được tệp. Kiểm tra dung lượng còn trống của trình duyệt rồi thử lại.');
    } finally {
      setWorking(false);
    }
  }

  async function remove(track: LocalTrack, displayTitle: string) {
    setWorking(true);
    setError('');
    try {
      await removeLocalTrack(track.id);
      onTrackRemoved(track);
      onChange(await listLocalTracks());
      notify(`Đã xóa “${displayTitle}” khỏi Nhạc trên máy.`);
    } catch {
      setError('Không xóa được tệp khỏi thư viện. Hãy thử lại.');
    } finally {
      setWorking(false);
    }
  }

  function handlePlayAllToggle() {
    if (isLibraryActive) {
      onTogglePlayback();
      return;
    }
    const queue = displayedPlaybackTracks.length > 0 ? displayedPlaybackTracks : allPlaybackTracks;
    const first = queue[0];
    if (first) {
      onPlayTrack(first, { context_type: 'list', context_id: 'local_library', rank: 1 }, queue);
    }
  }

  function handleShufflePlay() {
    const base = displayedPlaybackTracks.length > 1 ? displayedPlaybackTracks : allPlaybackTracks;
    if (!base.length) return;
    const shuffled = [...base];
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    onPlayTrack(shuffled[0], { context_type: 'list', context_id: 'local_library', rank: 1 }, shuffled);
  }

  function toggleSortMenu(event: ReactMouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    if (sortMenu) {
      closeSortMenu(false);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setSortMenu({
      anchorRect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
      triggerEl: event.currentTarget,
    });
  }

  function handleSortMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeSortMenu(true);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = [...(sortMenuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement as HTMLButtonElement);
    const nextIdx = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : idx < 0
          ? 0
          : (idx + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
    event.preventDefault();
    event.stopPropagation();
    items[nextIdx]?.focus({ preventScroll: true });
  }

  return (
    <section
      className={`local-library sw-adaptive-page${isDragOver ? ' is-drag-over' : ''}`}
      aria-labelledby="local-library-title"
      style={{ '--adaptive-rgb': LOCAL_LIBRARY_ADAPTIVE_RGB } as CSSProperties}
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        dragDepthRef.current += 1;
        setIsDragOver(true);
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        if (!isDragOver) setIsDragOver(true);
      }}
      onDragLeave={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return;
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setIsDragOver(false);
      }}
      onDrop={(event) => {
        dragDepthRef.current = 0;
        setIsDragOver(false);
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        void importFiles(Array.from(event.dataTransfer.files));
      }}
    >
      <div className="sw-hero-wash" aria-hidden="true" />
      <StickyScrollHeader
        title="Nhạc trên máy"
        adaptiveRgb={LOCAL_LIBRARY_ADAPTIVE_RGB}
        playing={isLibraryPlaying}
        canPlay={tracks.length > 0}
        sentinelRef={heroSentinelRef}
        onPlayToggle={handlePlayAllToggle}
      />

      <header className="pl-hero">
        <div className="pl-hero-cover pl-local-cover" aria-hidden="true">
          <Library size={68} strokeWidth={1.8} color="#ffffff" />
        </div>
        <div className="pl-hero-info">
          <span className="pl-hero-label">THƯ VIỆN CỤC BỘ</span>
          <h1 id="local-library-title" className="pl-hero-title">Nhạc trên máy</h1>
          <p className="pl-hero-desc">
            Phát trực tiếp tệp âm thanh cá nhân và lời bài hát .lrc đồng bộ ngay trên trình duyệt.
          </p>
          <p className="pl-hero-meta">
            {tracks.length > 0 ? (
              <>
                {tracks.length} bài hát
                {totalMinutesText && <> · {totalMinutesText}</>}
              </>
            ) : (
              'Lưu trữ cục bộ trên thiết bị'
            )}
          </p>
        </div>
      </header>

      <div className="pl-hero-actions">
        {tracks.length > 0 && (
          <button
            type="button"
            className="btn-primary"
            disabled={busy}
            onClick={handlePlayAllToggle}
          >
            {isLibraryPlaying ? (
              <>
                <Pause size={16} fill="currentColor" aria-hidden="true" />
                <span>Tạm dừng</span>
              </>
            ) : (
              <>
                <Play size={16} fill="currentColor" aria-hidden="true" />
                <span>Phát tất cả</span>
              </>
            )}
          </button>
        )}
        {tracks.length > 1 && (
          <button
            type="button"
            className="btn-secondary"
            disabled={busy}
            onClick={handleShufflePlay}
          >
            <Shuffle size={16} aria-hidden="true" />
            <span>Trộn bài</span>
          </button>
        )}
        <label className={`${tracks.length > 0 ? 'btn-secondary ' : 'btn-primary '}local-import${busy ? ' is-busy' : ''}`}>
          <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
          <span>Thêm tệp nhạc</span>
          <input
            type="file"
            aria-label="Thêm tệp nhạc"
            accept="audio/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.opus,.aiff,.m4b,.lrc"
            multiple
            disabled={busy}
            onChange={(event) => {
              const files = Array.from(event.currentTarget.files ?? []);
              event.currentTarget.value = '';
              void importFiles(files);
            }}
          />
        </label>
      </div>

      <div ref={heroSentinelRef} className="sw-sticky-sentinel" aria-hidden="true" />

      {(error || loadError) && (
        <p className="local-error-banner" role="alert">
          {error || loadError}
        </p>
      )}

      {loading && tracks.length === 0 ? (
        <DetailHeroTracksSkeleton rows={5} label="Đang tải thư viện" />
      ) : tracks.length > 0 ? (
        <>
          <div className="pl-toolbar">
            <div className="pl-track-filter">
              <Search size={14} aria-hidden="true" />
              <input
                type="search"
                value={query}
                aria-label="Tìm trong nhạc trên máy"
                placeholder="Tìm trong nhạc trên máy..."
                onChange={(event) => setQuery(event.currentTarget.value)}
              />
              {query && (
                <button
                  type="button"
                  className="pl-inline-clear"
                  aria-label="Xóa lọc nhạc trên máy"
                  onClick={() => setQuery('')}
                >
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="pl-toolbar-controls">
              <button
                type="button"
                className="btn-secondary pl-tool-btn"
                aria-haspopup="menu"
                aria-expanded={Boolean(sortMenu)}
                aria-label="Sắp xếp theo"
                onClick={toggleSortMenu}
              >
                <ArrowUpDown size={14} aria-hidden="true" />
                <span>{sortLabel}</span>
                <ChevronDown size={14} aria-hidden="true" />
              </button>

              <div className="pl-view-switch" data-mode={viewMode} role="group" aria-label="Kiểu xem">
                <button
                  type="button"
                  className="pl-view-btn"
                  aria-pressed={viewMode === 'list'}
                  onClick={() => setViewMode('list')}
                >
                  <List size={14} aria-hidden="true" />
                  <span>Danh sách</span>
                </button>
                <button
                  type="button"
                  className="pl-view-btn"
                  aria-pressed={viewMode === 'compact'}
                  onClick={() => setViewMode('compact')}
                >
                  <AlignJustify size={14} aria-hidden="true" />
                  <span>Thu gọn</span>
                </button>
              </div>
            </div>
          </div>

          {displayedEntries.length > 0 ? (
            <div key={viewMode} className="pl-tracks-view">
              <div
                className={`pl-tracks-header is-local-table${viewMode === 'compact' ? ' is-compact' : ''}`}
                aria-hidden="true"
              >
                <span className="pl-track-index">#</span>
                <span className="pl-header-title">Tiêu đề</span>
                {viewMode === 'compact' && <span className="pl-header-artist">Nghệ sĩ</span>}
                <span className="pl-track-duration">Thời lượng</span>
                <span className="pl-header-actions" />
              </div>

              <ol
                className={`pl-tracks${viewMode === 'compact' ? ' is-compact' : ''}`}
                aria-label="Danh sách nhạc trên máy"
              >
                {displayedEntries.map(({ track, playbackTrack, displayTitle, displayArtist, durationMs }, visibleIndex) => {
                  const current = activeId === track.id;
                  const audible = current && playing;
                  const durationText = formatTrackDuration(durationMs);
                  const context: PlaybackContext = {
                    context_type: 'list',
                    context_id: 'local_library',
                    rank: Math.min(visibleIndex + 1, 1000),
                  };
                  const playOrToggle = () => (
                    current ? onTogglePlayback() : onPlayTrack(playbackTrack, context, displayedPlaybackTracks)
                  );

                  return (
                    <li
                      key={track.id}
                      className={`pl-track-row sp-row is-local-table${viewMode === 'compact' ? ' is-compact' : ''}${current ? ' is-playing' : ''}`}
                      data-playing={audible ? 'true' : undefined}
                      data-current={current ? 'true' : undefined}
                    >
                      <span className="pl-track-index">
                        {current ? (
                          <EqualizerBars playing={audible} className="track-index-eq" />
                        ) : (
                          <span className="pl-track-num" aria-hidden="true">{visibleIndex + 1}</span>
                        )}
                        <button
                          type="button"
                          className="track-index-play"
                          aria-label={`${audible ? 'Tạm dừng' : 'Phát'} ${displayTitle}`}
                          onClick={playOrToggle}
                        >
                          {audible ? (
                            <Pause size={14} fill="currentColor" aria-hidden="true" />
                          ) : (
                            <Play size={14} fill="currentColor" aria-hidden="true" />
                          )}
                        </button>
                      </span>

                      <button type="button" className="pl-track-main" onClick={playOrToggle}>
                        {viewMode === 'list' && (
                          <span className="pl-track-thumb" aria-hidden="true">
                            {track.artwork_url ? (
                              <img src={track.artwork_url} alt="" loading="lazy" />
                            ) : (
                              <Music size={16} />
                            )}
                          </span>
                        )}
                        <span className={`pl-track-info${viewMode === 'compact' ? ' is-compact' : ''}`}>
                          <strong title={displayTitle}>{displayTitle}</strong>
                          <small>
                            {displayArtist}
                            {viewMode === 'list' && track.album ? ` · ${track.album}` : ''}
                          </small>
                        </span>
                      </button>

                      <span className="pl-track-duration">{durationText}</span>

                      <span className="pl-row-actions">
                        <button
                          type="button"
                          className="track-action-btn"
                          disabled={busy}
                          onClick={() => onAddToQueue(playbackTrack, context)}
                          aria-label={`Thêm ${displayTitle} vào hàng đợi`}
                          title="Thêm vào hàng đợi"
                        >
                          <ListPlus size={16} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="track-action-btn is-danger-hover"
                          disabled={busy}
                          onClick={() => void remove(track, displayTitle)}
                          aria-label={`Xóa khỏi thư viện: ${displayTitle}`}
                          title="Xóa khỏi thư viện"
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
          ) : (
            <div className="pl-filter-empty">
              <p>Không tìm thấy bài phù hợp với “{query.trim()}”.</p>
              <button type="button" className="btn-secondary" onClick={() => setQuery('')}>
                Xóa bộ lọc
              </button>
            </div>
          )}
        </>
      ) : (
        <div className={`local-dropzone${isDragOver ? ' is-drag-over' : ''}`}>
          <span className="local-dropzone-icon" aria-hidden="true">
            <Disc3 size={30} strokeWidth={1.6} />
          </span>
          <h2 className="local-dropzone-title">Thêm tệp nhạc để bắt đầu nghe.</h2>
          <p className="local-dropzone-desc">
            Kéo thả tệp <strong>.mp3, .flac, .wav, .m4a</strong> cùng tệp lời <strong>.lrc</strong> trùng tên vào đây hoặc bấm <strong>Thêm tệp nhạc</strong> ở trên.
          </p>
        </div>
      )}

      {sortMenu && (
        <div
          ref={sortMenuRef}
          className="sp-ctx-menu"
          role="menu"
          {...(supportsPopover ? { popover: 'auto' as const } : {})}
          aria-label="Sắp xếp nhạc trên máy"
          style={{ left: `${menuCoords.left}px`, top: `${menuCoords.top}px` }}
          onToggle={(event) => {
            if ((event as unknown as { newState?: string }).newState === 'closed') {
              setSortMenu(null);
            }
          }}
          onKeyDown={handleSortMenuKeyDown}
        >
          {LOCAL_SORT_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              className="sp-ctx-item"
              role="menuitemradio"
              aria-checked={sortBy === option.id}
              onClick={() => {
                setSortBy(option.id);
                closeSortMenu(true);
              }}
            >
              <span>{option.label}</span>
              {sortBy === option.id && <Check size={14} className="sp-sub-check" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}

      {localToast && (
        <div className="toast-notice" role="status" aria-live="polite">
          <CheckCircle size={16} className="toast-icon" aria-hidden="true" />
          <span className="toast-message">{localToast}</span>
        </div>
      )}
    </section>
  );
}
