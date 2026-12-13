import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlignJustify,
  ArrowUpDown,
  ArrowUpRight,
  Check,
  CheckCircle,
  ChevronDown,
  Disc3,
  GripVertical,
  Heart,
  Link2,
  List,
  ListMusic,
  ListPlus,
  ListStart,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { resolveOfficialYouTubeId, type Track } from '@swmusic/contracts';
import { CURATED_ALBUMS } from '../data/curatedAlbums';
import { normalizeMusicQuery } from '../data/openCatalog';
import { buildArtistProfilePath, getPrimaryArtistHref } from '../player/artistDirectory';
import { buildTrackShareUrl, isShareableTrack } from '../player/shareLinks';
import {
  addTrackToPersonalPlaylist,
  createInstantPersonalPlaylist,
  createPersonalPlaylist,
  deletePersonalPlaylist,
  getPersonalPlaylistSelectionKey,
  isTrackInPersonalPlaylist,
  playlistItemToTrack,
  readPersonalPlaylists,
  removeTrackFromPersonalPlaylist,
  reorderPersonalPlaylistTracks,
  restorePersonalPlaylist,
  savePersonalPlaylists,
  subscribePersonalPlaylists,
  updatePersonalPlaylistDetails,
  PERSONAL_PLAYLISTS_SYNC_ERROR_EVENT,
  type PlaylistVideoItem,
  type UserPlaylist,
} from '../player/personalPlaylists';
import { getPlaylistTrackRecommendations } from '../player/personalRecommender';
import { cleanMusicTitle, youtubeWatchUrl, type YouTubeVideo } from '../player/trackSources';
import {
  computeFloatingMenuCoords,
  getPlaylistVideoArtwork,
  isYouTubeVideoItem,
  PlaylistCoverArtwork,
} from './PlaylistArtwork';
import { AddToPlaylistPanel } from './AddToPlaylistPanel';
import { EqualizerBars } from './EqualizerBars';
import { PlaylistEditDialog } from './PlaylistEditDialog';
import { StickyScrollHeader } from './StickyScrollHeader';
import { useAdaptiveArtworkRgb } from '../player/artworkColor';
import './youtube-playlists.css';

export type { PlaylistVideoItem, UserPlaylist };

export const readPlaylists = readPersonalPlaylists;
export const savePlaylists = savePersonalPlaylists;
export const createUserPlaylist = createPersonalPlaylist;
export function addTrackToUserPlaylist(
  userId: string | null | undefined,
  playlistId: string,
  track: Track,
): boolean {
  return addTrackToPersonalPlaylist(userId, playlistId, track).ok;
}

export type ToastInput = string | {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs?: number;
};

export interface YouTubePlaylistsPageProps {
  user?: { id: string; email?: string; displayName?: string } | null;
  favorites?: Track[];
  onOpenAuth?: () => void;
  onPlayTracks?: (tracks: Track[], playlistName: string, startIndex?: number, replaceQueue?: boolean) => void;
  onPlayYouTubeVideo?: (video: YouTubeVideo, queue: YouTubeVideo[], queueName: string, replaceQueue?: boolean) => void;
  onAddPlaylistToQueue?: (playlist: UserPlaylist) => void;
  onPlayNext?: (track: Track) => void;
  onToggleFavorite?: (track: Track) => void;
  onNotify?: (notice: ToastInput) => void;
  isAddPanelOpen?: boolean;
  onToggleAddPanel?: (playlistId?: string) => void;
  onActivePlaylistChange?: (playlistId: string | null) => void;
  onPlaylistDeleted?: () => void;
  activeTrackId?: string | null;
  activeQueueName?: string;
  activePlaying?: boolean;
  onTogglePlayback?: () => void;
}

type SortOption = 'custom' | 'title' | 'artist' | 'recent' | 'duration';
type ViewMode = 'list' | 'compact';

const SORT_OPTIONS: ReadonlyArray<{ id: SortOption; label: string }> = [
  { id: 'custom', label: 'Thứ tự tùy chỉnh' },
  { id: 'title', label: 'Tiêu đề' },
  { id: 'artist', label: 'Nghệ sĩ' },
  { id: 'recent', label: 'Mới thêm gần đây' },
  { id: 'duration', label: 'Thời lượng' },
];

function formatTotalMinutes(videos: readonly PlaylistVideoItem[]): string {
  const totalMs = videos.reduce((sum, item) => sum + (item.duration_ms || 210000), 0);
  const minutes = Math.round(totalMs / 60000);
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return mins > 0 ? `${hours} giờ ${mins} phút` : `${hours} giờ`;
  }
  return `${minutes} phút`;
}

function formatTrackDuration(durationMs?: number): string {
  const totalSeconds = Math.max(0, Math.round((durationMs || 0) / 1000));
  if (!totalSeconds) return '';
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function readSelection(userId: string | null): string {
  const key = getPersonalPlaylistSelectionKey(userId);
  if (!key) return '';
  try {
    return window.sessionStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

function writeSelection(userId: string | null, playlistId: string) {
  const key = getPersonalPlaylistSelectionKey(userId);
  if (!key) return;
  try {
    if (playlistId) window.sessionStorage.setItem(key, playlistId);
    else window.sessionStorage.removeItem(key);
  } catch {
    /* sessionStorage optional */
  }
}

function isTrackFavorited(favorites: readonly Track[], track: Track): boolean {
  if (favorites.some((fav) => fav.id === track.id)) return true;
  const rawYt = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : '');
  const normYt = rawYt ? resolveOfficialYouTubeId(rawYt) : '';
  if (!normYt) return false;
  return favorites.some((fav) => {
    const favYt = fav.youtube_id || (fav.id.startsWith('yt-') ? fav.id.slice(3) : (fav.provider === 'youtube' ? fav.id : ''));
    return favYt ? resolveOfficialYouTubeId(favYt) === normYt : false;
  });
}

function getCandidateTrackThumb(track: Track): { url: string; isYt: boolean } {
  const isYt = track.provider === 'youtube' || Boolean(track.youtube_id) || track.id.startsWith('yt-');
  if (track.artwork_url) {
    return { url: track.artwork_url, isYt: isYt || track.artwork_url.includes('i.ytimg.com') };
  }
  const rawYt = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : '');
  const ytId = rawYt ? resolveOfficialYouTubeId(rawYt) : '';
  if (ytId && /^[a-zA-Z0-9_-]{11}$/.test(ytId)) {
    return { url: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`, isYt: true };
  }
  return { url: '', isYt };
}

type ActiveMenuState =
  | {
    kind: 'row';
    video: PlaylistVideoItem;
    track: Track;
    displayTitle: string;
    anchorRect?: { left: number; right: number; top: number; bottom: number };
    point?: { x: number; y: number };
    triggerEl: HTMLButtonElement | null;
  }
  | {
    kind: 'playlist';
    anchorRect: { left: number; right: number; top: number; bottom: number };
    triggerEl: HTMLButtonElement | null;
  }
  | {
    kind: 'sort';
    anchorRect: { left: number; right: number; top: number; bottom: number };
    triggerEl: HTMLButtonElement | null;
  };

type LocalToastState = {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs: number;
};

const supportsPopover = typeof HTMLElement !== 'undefined'
  && Object.hasOwn(HTMLElement.prototype, 'popover')
  && !/jsdom|happy-dom/i.test(navigator.userAgent ?? '');

export function YouTubePlaylistsPage({
  user = null,
  favorites = [],
  onOpenAuth,
  onPlayTracks,
  onPlayYouTubeVideo,
  onAddPlaylistToQueue,
  onPlayNext,
  onToggleFavorite,
  onNotify,
  isAddPanelOpen = false,
  onToggleAddPanel,
  onActivePlaylistChange,
  onPlaylistDeleted,
  activeTrackId = null,
  activeQueueName,
  activePlaying = false,
  onTogglePlayback,
}: YouTubePlaylistsPageProps) {
  const userId = user?.id ?? null;
  const { id: routePlaylistId } = useParams<{ id?: string }>();
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const urlPlaylistId = routePlaylistId || searchParams.get('id') || '';
  const wantsInlineEdit = searchParams.get('edit') === '1';

  const [playlists, setPlaylists] = useState<UserPlaylist[]>(() => readPersonalPlaylists(userId));
  const [selectedId, setSelectedId] = useState(() => urlPlaylistId || readSelection(userId));
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [isAddSearchOpen, setIsAddSearchOpen] = useState(false);
  const [trackFilter, setTrackFilter] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('custom');
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [recommendSeed, setRecommendSeed] = useState(0);
  const [localToast, setLocalToast] = useState<LocalToastState | null>(null);
  const [localToastPaused, setLocalToastPaused] = useState(false);

  const [activeMenu, setActiveMenu] = useState<ActiveMenuState | null>(null);
  const [menuCoords, setMenuCoords] = useState<{ left: number; top: number }>({ left: 8, top: 8 });
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropSlot, setDropSlot] = useState<number | null>(null);

  const menuRef = useRef<HTMLDivElement>(null);
  const heroTitleBtnRef = useRef<HTMLButtonElement>(null);
  const heroSentinelRef = useRef<HTMLDivElement>(null);
  const dragIndexRef = useRef<number | null>(null);

  useEffect(() => {
    setPlaylists(readPersonalPlaylists(userId));
    setSelectedId(urlPlaylistId || readSelection(userId));
    setIsEditDialogOpen(false);
    setIsAddSearchOpen(false);
    setTrackFilter('');
    setSortBy('custom');
    setActiveMenu(null);
    setDragIndex(null);
    setDropSlot(null);
    setLocalToast(null);
    setLocalToastPaused(false);
    dragIndexRef.current = null;
    if (!userId) return;
    return subscribePersonalPlaylists(userId, setPlaylists);
  }, [userId]);

  useEffect(() => {
    if (!localToast || localToastPaused) return;
    const timer = window.setTimeout(() => setLocalToast(null), localToast.durationMs);
    return () => window.clearTimeout(timer);
  }, [localToast, localToastPaused]);

  const notify = useCallback((input: ToastInput) => {
    if (onNotify) {
      onNotify(input);
      return;
    }
    setLocalToastPaused(false);
    if (typeof input === 'string') {
      setLocalToast({ message: input, durationMs: 3500 });
    } else {
      setLocalToast({
        message: input.message,
        actionLabel: input.actionLabel,
        onAction: input.onAction,
        durationMs: input.durationMs ?? 3500,
      });
    }
  }, [onNotify]);

  useEffect(() => {
    if (!userId) return;
    const onSyncError = (event: Event) => {
      const detail = (event as CustomEvent<{ userId?: string; message?: string } | undefined>).detail;
      if (detail?.userId === userId && detail.message) {
        notify(detail.message);
      }
    };
    window.addEventListener(PERSONAL_PLAYLISTS_SYNC_ERROR_EVENT, onSyncError);
    return () => window.removeEventListener(PERSONAL_PLAYLISTS_SYNC_ERROR_EVENT, onSyncError);
  }, [userId, notify]);

  const closeMenu = useCallback((restoreFocus = false) => {
    const triggerEl = activeMenu?.triggerEl;
    if (supportsPopover && menuRef.current?.matches(':popover-open')) {
      try { menuRef.current.hidePopover(); } catch { }
    }
    setActiveMenu(null);
    if (restoreFocus && triggerEl && triggerEl.isConnected) {
      queueMicrotask(() => triggerEl.focus({ preventScroll: true }));
    }
  }, [activeMenu?.triggerEl]);

  useEffect(() => {
    if (!userId || !urlPlaylistId) return;
    if (playlists.some((item) => item.id === urlPlaylistId) && selectedId !== urlPlaylistId) {
      writeSelection(userId, urlPlaylistId);
      setSelectedId(urlPlaylistId);
      setIsAddSearchOpen(false);
      setTrackFilter('');
      setSortBy('custom');
      closeMenu(false);
    }
  }, [closeMenu, playlists, selectedId, urlPlaylistId, userId]);

  useLayoutEffect(() => {
    if (!activeMenu) return;
    const el = menuRef.current;
    if (!el) return;
    if (supportsPopover && !el.matches(':popover-open')) {
      try { el.showPopover(); } catch { }
    }
    setMenuCoords(computeFloatingMenuCoords(el, activeMenu, 224, 180));
  }, [activeMenu]);

  useEffect(() => {
    if (!activeMenu) return;
    const el = menuRef.current;
    if (el && !el.contains(document.activeElement)) {
      el.querySelector<HTMLElement>('button:not(:disabled), a')?.focus({ preventScroll: true });
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menuRef.current?.contains(target)) return;
      if (activeMenu.triggerEl?.contains(target)) return;
      closeMenu(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [activeMenu, closeMenu]);

  const playlist = useMemo(() => {
    if (!userId || playlists.length === 0) return undefined;
    if (urlPlaylistId) {
      const byUrl = playlists.find(({ id }) => id === urlPlaylistId);
      if (byUrl) return byUrl;
    }
    return playlists.find(({ id }) => id === selectedId) ?? playlists[0];
  }, [playlists, selectedId, urlPlaylistId, userId]);

  useEffect(() => {
    if (!wantsInlineEdit || !userId || !playlist) return;
    if (urlPlaylistId && playlist.id !== urlPlaylistId) return;
    setIsEditDialogOpen(true);
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete('edit');
    const qs = nextParams.toString();
    navigate(`${pathname}${qs ? `?${qs}` : ''}`, { replace: true });
  }, [navigate, pathname, playlist, searchParams, urlPlaylistId, userId, wantsInlineEdit]);

  const displayedEntries = useMemo(() => {
    if (!playlist) return [];
    const indexed = playlist.videos.map((video, originalIndex) => ({
      video,
      originalIndex,
      displayTitle: cleanMusicTitle(video.title || video.label || 'Bài hát'),
      artist: video.artist || 'YouTube',
    }));
    const term = normalizeMusicQuery(trackFilter);
    const filtered = term
      ? indexed.filter((entry) => normalizeMusicQuery(`${entry.displayTitle} ${entry.artist}`).includes(term))
      : indexed;

    if (sortBy === 'custom') return filtered;
    const sorted = [...filtered];
    if (sortBy === 'title') {
      sorted.sort((a, b) => a.displayTitle.localeCompare(b.displayTitle, 'vi', { sensitivity: 'base' }) || a.originalIndex - b.originalIndex);
    } else if (sortBy === 'artist') {
      sorted.sort((a, b) => a.artist.localeCompare(b.artist, 'vi', { sensitivity: 'base' }) || a.displayTitle.localeCompare(b.displayTitle, 'vi', { sensitivity: 'base' }));
    } else if (sortBy === 'recent') {
      sorted.sort((a, b) => ((b.video.added_at ?? b.originalIndex) - (a.video.added_at ?? a.originalIndex)) || (b.originalIndex - a.originalIndex));
    } else if (sortBy === 'duration') {
      sorted.sort((a, b) => (a.video.duration_ms || 0) - (b.video.duration_ms || 0) || a.originalIndex - b.originalIndex);
    }
    return sorted;
  }, [playlist, sortBy, trackFilter]);

  const recommendedTracks = useMemo(
    () => (playlist ? getPlaylistTrackRecommendations(playlist.videos, favorites, recommendSeed, 6) : []),
    [favorites, playlist, recommendSeed],
  );

  const heroArtworkUrl = useMemo(() => {
    if (!playlist) return undefined;
    for (const v of playlist.videos) {
      const art = getPlaylistVideoArtwork(v);
      if (art) return art;
    }
    return undefined;
  }, [playlist]);

  const adaptiveRgb = useAdaptiveArtworkRgb(heroArtworkUrl, playlist?.id ?? playlist?.name ?? 'playlist');

  useEffect(() => {
    onActivePlaylistChange?.(playlist?.id ?? null);
  }, [onActivePlaylistChange, playlist?.id]);

  if (!userId) {
    return (
      <section
        className="personal-playlists sw-adaptive-page pl-guest-page"
        aria-labelledby="personal-playlists-guest-title"
        style={{ '--adaptive-rgb': '74, 58, 154' } as CSSProperties}
      >
        <div className="sw-hero-wash" aria-hidden="true" />
        <header className="pl-hero">
          <div className="pl-hero-cover pl-guest-cover" aria-hidden="true">
            <ListMusic size={68} strokeWidth={1.6} color="#fcfaff" />
          </div>
          <div className="pl-hero-info">
            <span className="pl-hero-label">DANH SÁCH PHÁT</span>
            <h1 id="personal-playlists-guest-title" className="pl-hero-title">Danh sách đã lưu</h1>
            <p className="pl-hero-desc">Bộ sưu tập danh sách phát cá nhân đồng bộ theo tài khoản.</p>
          </div>
        </header>
        <div className="state-container">
          <h2>Tạo danh sách phát của riêng bạn</h2>
          <p>Đăng nhập để tạo và quản lý danh sách phát cá nhân của bạn.</p>
          <button type="button" className="btn-primary pl-guest-login-btn" onClick={onOpenAuth}>
            Đăng nhập
          </button>
        </div>
      </section>
    );
  }

  function selectPlaylist(id: string) {
    writeSelection(userId, id);
    setSelectedId(id);
    setIsEditDialogOpen(false);
    setIsAddSearchOpen(false);
    setTrackFilter('');
    setSortBy('custom');
    closeMenu(false);
    navigate(id ? `/playlists?id=${encodeURIComponent(id)}` : '/playlists');
  }

  function openEditDialog() {
    if (!playlist) return;
    closeMenu(false);
    setIsEditDialogOpen(true);
  }

  function closeEditDialog() {
    setIsEditDialogOpen(false);
    queueMicrotask(() => heroTitleBtnRef.current?.focus({ preventScroll: true }));
  }

  function handleInstantCreate() {
    const created = createInstantPersonalPlaylist(userId);
    if (!created) {
      notify('Không thể tạo danh sách phát mới.');
      return;
    }
    setPlaylists(readPersonalPlaylists(userId));
    selectPlaylist(created.id);
    notify(`Đã tạo danh sách phát “${created.name}”.`);
  }

  function handleEditDetailsSubmit({ name, description }: { name: string; description: string }) {
    if (!playlist) return false;
    const ok = updatePersonalPlaylistDetails(userId, playlist.id, { name, description });
    if (!ok) {
      notify('Không thể cập nhật danh sách phát.');
      return false;
    }
    setPlaylists(readPersonalPlaylists(userId));
    notify(`Đã cập nhật danh sách phát “${name}”.`);
    return true;
  }

  function handleDeletePlaylist() {
    if (!playlist) return;
    const targetIndex = playlists.findIndex((item) => item.id === playlist.id);
    const snapshot: UserPlaylist = {
      id: playlist.id,
      name: playlist.name,
      ...(playlist.description ? { description: playlist.description } : {}),
      videos: playlist.videos.map((v) => ({ ...v })),
    };

    if (deletePersonalPlaylist(userId, playlist.id)) {
      const next = readPersonalPlaylists(userId);
      setPlaylists(next);
      onPlaylistDeleted?.();
      selectPlaylist(next[0]?.id ?? '');
      notify({
        message: `Đã xóa danh sách phát “${snapshot.name}”.`,
        actionLabel: 'Hoàn tác',
        durationMs: 6000,
        onAction: () => {
          const restored = restorePersonalPlaylist(userId, snapshot, targetIndex);
          if (!restored) return;
          setPlaylists(readPersonalPlaylists(userId));
          selectPlaylist(restored.id);
        },
      });
    } else {
      notify('Không thể xóa danh sách phát.');
    }
  }

  function handleAddPlaylistToQueue() {
    if (!playlist || playlist.videos.length === 0) return;
    if (onAddPlaylistToQueue) {
      onAddPlaylistToQueue(playlist);
      return;
    }
    const tracks = playlist.videos.map((v) => playlistItemToTrack(v, playlist.name));
    if (onPlayNext) {
      for (let i = tracks.length - 1; i >= 0; i--) onPlayNext(tracks[i]);
    }
    notify(`Đã thêm ${tracks.length} bài hát từ “${playlist.name}” vào hàng đợi.`);
  }

  function handleAddTrackToCurrentPlaylist(track: Track) {
    if (!playlist) return;
    const result = addTrackToPersonalPlaylist(userId, playlist.id, track);
    const displayTitle = cleanMusicTitle(track.title) || track.title;
    if (result.ok) {
      setPlaylists(readPersonalPlaylists(userId));
      notify(`Đã thêm “${displayTitle}” vào danh sách “${playlist.name}”.`);
    } else if (result.status === 'duplicate') {
      notify(`Bài hát “${displayTitle}” đã có trong danh sách “${playlist.name}”.`);
    } else {
      notify('Không thể thêm bài hát vào danh sách phát.');
    }
  }

  function playAll(startIndex = 0, replaceQueue = true, videosSource?: PlaylistVideoItem[]) {
    if (!playlist) return;
    const sourceList = videosSource ?? (displayedEntries.length > 0 ? displayedEntries.map((e) => e.video) : playlist.videos);
    if (sourceList.length === 0) return;
    const tracks = sourceList.map((v) => playlistItemToTrack(v, playlist.name));
    if (onPlayTracks) {
      onPlayTracks(tracks, playlist.name, startIndex, replaceQueue);
    } else if (onPlayYouTubeVideo) {
      const videos: YouTubeVideo[] = sourceList.map((v) => ({
        id: v.id,
        title: v.title || v.label || 'Bài hát',
        artist: v.artist || 'YouTube',
        artwork_url: v.artwork_url,
      }));
      onPlayYouTubeVideo(videos[startIndex] || videos[0], videos, playlist.name, replaceQueue);
    }
  }

  function openRowMenuFromButton(
    event: ReactMouseEvent<HTMLButtonElement>,
    video: PlaylistVideoItem,
  ) {
    event.stopPropagation();
    if (!playlist) return;
    if (activeMenu?.kind === 'row' && activeMenu.video.id === video.id) {
      closeMenu(false);
      return;
    }
    const track = playlistItemToTrack(video, playlist.name);
    const rect = event.currentTarget.getBoundingClientRect();
    setActiveMenu({
      kind: 'row',
      video,
      track,
      displayTitle: cleanMusicTitle(track.title),
      anchorRect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
      triggerEl: event.currentTarget,
    });
  }

  function openRowMenuAtPoint(event: ReactMouseEvent<HTMLLIElement>, video: PlaylistVideoItem) {
    event.preventDefault();
    event.stopPropagation();
    if (!playlist) return;
    const track = playlistItemToTrack(video, playlist.name);
    const triggerEl = event.currentTarget.querySelector<HTMLButtonElement>('.pl-row-more-btn');
    setActiveMenu({
      kind: 'row',
      video,
      track,
      displayTitle: cleanMusicTitle(track.title),
      point: { x: event.clientX, y: event.clientY },
      triggerEl,
    });
  }

  function toggleAnchoredMenu(kind: 'playlist' | 'sort', event: ReactMouseEvent<HTMLButtonElement>) {
    event.stopPropagation();
    if (activeMenu?.kind === kind) {
      closeMenu(false);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setActiveMenu({
      kind,
      anchorRect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
      triggerEl: event.currentTarget,
    });
  }

  function handleMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeMenu(true);
      return;
    }
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a') ?? [])];
    if (!items.length) return;
    const idx = items.indexOf(document.activeElement as HTMLElement);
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

  function computeInsertSlot(event: DragEvent<HTMLLIElement>, index: number): number {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.height <= 0) return index;
    return event.clientY < rect.top + rect.height / 2 ? index : index + 1;
  }

  function commitDrop(slot: number | null) {
    const fromIndex = dragIndexRef.current;
    dragIndexRef.current = null;
    setDragIndex(null);
    setDropSlot(null);
    if (!playlist || fromIndex === null || slot === null) return;
    let toIndex = slot > fromIndex ? slot - 1 : slot;
    toIndex = Math.max(0, Math.min(toIndex, playlist.videos.length - 1));
    if (fromIndex === toIndex) return;
    if (reorderPersonalPlaylistTracks(userId, playlist.id, fromIndex, toIndex)) {
      setPlaylists(readPersonalPlaylists(userId));
    }
  }

  function renderCandidateTrackRow(track: Track, keyPrefix: string) {
    const displayTitle = cleanMusicTitle(track.title) || track.title;
    const { url, isYt } = getCandidateTrackThumb(track);
    const alreadyIn = playlist ? isTrackInPersonalPlaylist(playlist, track) : false;

    return (
      <li key={`${keyPrefix}:${track.id}`} className="pl-inline-row">
        <span className="pl-inline-thumb" aria-hidden="true">
          {url ? (
            <img src={url} alt="" loading="lazy" className={isYt ? 'is-yt-crop' : undefined} />
          ) : (
            <Disc3 size={16} />
          )}
        </span>
        <span className="pl-inline-info">
          <strong>{displayTitle}</strong>
          <small>{track.artist}</small>
        </span>
        {alreadyIn ? (
          <button type="button" className="btn-secondary pl-inline-add-btn" disabled>
            <Check size={14} aria-hidden="true" />
            <span>Đã thêm</span>
          </button>
        ) : (
          <button
            type="button"
            className="btn-secondary pl-inline-add-btn"
            aria-label={`Thêm ${displayTitle} vào ${playlist?.name ?? 'danh sách'}`}
            onClick={() => handleAddTrackToCurrentPlaylist(track)}
          >
            Thêm
          </button>
        )}
      </li>
    );
  }

  const addOpen = onToggleAddPanel ? isAddPanelOpen : isAddSearchOpen;

  const rowMenu = activeMenu?.kind === 'row' ? activeMenu : null;
  const menuYouTubeUrl = rowMenu ? youtubeWatchUrl(rowMenu.video.id) : null;
  const menuTrackLiked = rowMenu ? isTrackFavorited(favorites, rowMenu.track) : false;
  const sortLabel = SORT_OPTIONS.find((opt) => opt.id === sortBy)?.label ?? 'Thứ tự tùy chỉnh';
  const canReorderCustom = sortBy === 'custom' && !trackFilter.trim() && (playlist?.videos.length ?? 0) > 1;
  const displayedVideos = displayedEntries.map((e) => e.video);
  const isPlaylistActive = Boolean(playlist && activeQueueName === playlist.name);
  const isPlaylistPlaying = isPlaylistActive && activePlaying;
  const normalizedActiveYtId = activeTrackId
    ? resolveOfficialYouTubeId(activeTrackId.startsWith('yt-') ? activeTrackId.slice(3) : activeTrackId)
    : '';

  return (
    <section
      className="personal-playlists sw-adaptive-page"
      aria-labelledby={playlists.length === 0 ? 'personal-playlists-title' : 'personal-playlist-title'}
      style={{ '--adaptive-rgb': playlist ? adaptiveRgb : '74, 58, 154' } as CSSProperties}
    >
      <div className="sw-hero-wash" aria-hidden="true" />
      {playlist && (
        <StickyScrollHeader
          title={playlist.name}
          adaptiveRgb={adaptiveRgb}
          playing={isPlaylistPlaying}
          canPlay={playlist.videos.length > 0}
          sentinelRef={heroSentinelRef}
          onPlayToggle={() => {
            if (isPlaylistActive && onTogglePlayback) {
              onTogglePlayback();
            } else {
              playAll(0, true);
            }
          }}
        />
      )}
      {playlists.length === 0 ? (
        <div className="state-container personal-playlists-empty">
          <span className="pl-empty-playlist-icon" aria-hidden="true">
            <ListMusic size={34} strokeWidth={1.6} />
          </span>
          <h1 id="personal-playlists-title">Chưa có danh sách phát nào</h1>
          <p>Tạo danh sách phát đầu tiên để lưu trữ và nghe lại các bài hát yêu thích của bạn.</p>
          <button
            type="button"
            className="btn-primary"
            onClick={handleInstantCreate}
          >
            <Plus size={16} strokeWidth={2.2} aria-hidden="true" />
            <span>Tạo danh sách mới</span>
          </button>
        </div>
      ) : (
        <div className="personal-playlists-detail">
          <div className="pl-mobile-switcher">
            <select
              aria-label="Chọn danh sách phát"
              value={playlist?.id ?? ''}
              onChange={(event) => selectPlaylist(event.currentTarget.value)}
            >
              {playlists.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.videos.length})
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn-secondary pl-mobile-new-btn"
              aria-label="Tạo danh sách mới"
              title="Tạo danh sách mới"
              onClick={handleInstantCreate}
            >
              <Plus size={16} aria-hidden="true" />
              <span>Mới</span>
            </button>
          </div>

          {playlist && (
            <section aria-labelledby="personal-playlist-title">
              <header className="pl-hero">
                <button
                  type="button"
                  className="pl-hero-cover pl-hero-cover-btn"
                  aria-label="Sửa thông tin chi tiết danh sách phát"
                  title="Sửa thông tin chi tiết"
                  onClick={openEditDialog}
                >
                  <PlaylistCoverArtwork videos={playlist.videos} variant="hero" />
                </button>
                <div className="pl-hero-info">
                  <span className="pl-hero-label">DANH SÁCH PHÁT</span>
                  <h1 id="personal-playlist-title" className="pl-hero-title">
                    <button
                      ref={heroTitleBtnRef}
                      type="button"
                      className="pl-hero-title-btn"
                      title="Chỉnh sửa tên & chi tiết"
                      onClick={openEditDialog}
                    >
                      {playlist.name}
                    </button>
                  </h1>
                  {playlist.description && (
                    <button
                      type="button"
                      className="pl-hero-desc pl-hero-desc-btn"
                      title="Chỉnh sửa mô tả"
                      onClick={openEditDialog}
                    >
                      {playlist.description}
                    </button>
                  )}
                  <p className="pl-hero-meta">
                    {playlist.videos.length} bài hát
                    {playlist.videos.length > 0 && <> · {formatTotalMinutes(playlist.videos)}</>}
                  </p>
                </div>
              </header>

              <div className="pl-hero-actions">
                {playlist.videos.length > 0 && (
                  <button
                    type="button"
                    className="btn-primary personal-playlist-play-btn"
                    onClick={() => playAll(0, true)}
                  >
                    <Play size={16} fill="currentColor" aria-hidden="true" />
                    <span>Phát tất cả</span>
                  </button>
                )}
                <button
                  type="button"
                  className={`btn-secondary pl-toggle-add-btn${addOpen ? ' is-active' : ''}`}
                  aria-expanded={addOpen}
                  aria-pressed={addOpen}
                  onClick={() => {
                    if (onToggleAddPanel) {
                      onToggleAddPanel(playlist.id);
                    } else {
                      setIsAddSearchOpen((prev) => !prev);
                    }
                  }}
                >
                  {addOpen ? (
                    <X size={15} aria-hidden="true" />
                  ) : (
                    <Plus size={15} aria-hidden="true" />
                  )}
                  <span>{addOpen ? 'Đóng thêm bài' : 'Thêm bài'}</span>
                </button>
                <button
                  type="button"
                  className="btn-secondary pl-hero-more-btn"
                  aria-haspopup="menu"
                  aria-expanded={activeMenu?.kind === 'playlist'}
                  aria-label="Tùy chọn danh sách phát"
                  title="Tùy chọn danh sách phát"
                  onClick={(event) => toggleAnchoredMenu('playlist', event)}
                >
                  <MoreHorizontal size={20} strokeWidth={2.2} aria-hidden="true" />
                </button>
              </div>
              <div ref={heroSentinelRef} className="sw-sticky-sentinel" aria-hidden="true" />

              {!onToggleAddPanel && isAddSearchOpen && playlist.videos.length > 0 && (
                <AddToPlaylistPanel
                  embedded
                  userId={userId}
                  playlist={playlist}
                  favorites={favorites}
                  onClose={() => setIsAddSearchOpen(false)}
                  onNotify={notify}
                  onPlaylistUpdated={() => setPlaylists(readPersonalPlaylists(userId))}
                />
              )}

              {playlist.videos.length > 0 ? (
                <>
                  <div className="pl-toolbar">
                    <div className="pl-track-filter">
                      <Search size={14} aria-hidden="true" />
                      <input
                        type="search"
                        value={trackFilter}
                        aria-label="Tìm trong danh sách"
                        placeholder="Tìm trong danh sách..."
                        onChange={(event) => setTrackFilter(event.currentTarget.value)}
                      />
                      {trackFilter && (
                        <button
                          type="button"
                          className="pl-inline-clear"
                          aria-label="Xóa lọc trong danh sách"
                          onClick={() => setTrackFilter('')}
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
                        aria-expanded={activeMenu?.kind === 'sort'}
                        aria-label="Sắp xếp theo"
                        onClick={(event) => toggleAnchoredMenu('sort', event)}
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
                      <div className={`pl-tracks-header${viewMode === 'compact' ? ' is-compact' : ''}`} aria-hidden="true">
                        <span className="pl-track-index">#</span>
                        <span className="pl-header-title">Tiêu đề</span>
                        {viewMode === 'compact' && <span className="pl-header-artist">Nghệ sĩ</span>}
                        <span className="pl-track-duration">Thời lượng</span>
                        <span className="pl-header-more" />
                      </div>
                      <ol
                        className={`pl-tracks${viewMode === 'compact' ? ' is-compact' : ''}`}
                        aria-label={`Bài hát trong ${playlist.name}`}
                      >
                        {displayedEntries.map(({ video, originalIndex, displayTitle, artist }, visibleIndex) => {
                          const artUrl = getPlaylistVideoArtwork(video);
                          const isYt = isYouTubeVideoItem(video);
                          const isDragging = dragIndex === originalIndex;
                          const isDropBefore = canReorderCustom && dropSlot === originalIndex;
                          const isDropAfter = canReorderCustom && dropSlot === playlist.videos.length && originalIndex === playlist.videos.length - 1;
                          const isMenuOpen = rowMenu?.video.id === video.id;
                          const durationText = formatTrackDuration(video.duration_ms);
                          const rowYtId = resolveOfficialYouTubeId(video.youtube_id || video.id);
                          const isCurrentRow = Boolean(
                            activeTrackId && (
                              activeTrackId === video.id
                              || activeTrackId === `yt-${video.id}`
                              || (normalizedActiveYtId && rowYtId === normalizedActiveYtId)
                            )
                          );
                          const isRowPlaying = isCurrentRow && activePlaying;

                          return (
                            <li
                              key={video.id}
                              className={`pl-track-row sp-row${viewMode === 'compact' ? ' is-compact' : ''}${canReorderCustom ? ' is-draggable' : ''}${isDragging ? ' is-dragging' : ''}${isDropBefore ? ' is-drop-before' : ''}${isDropAfter ? ' is-drop-after' : ''}${isCurrentRow ? ' is-playing' : ''}`}
                              data-playing={isRowPlaying ? 'true' : undefined}
                              data-current={isCurrentRow ? 'true' : undefined}
                              data-menu-open={isMenuOpen ? 'true' : undefined}
                              draggable={canReorderCustom}
                              onContextMenu={(event) => openRowMenuAtPoint(event, video)}
                              onDragStart={(event) => {
                                if (!canReorderCustom) return;
                                dragIndexRef.current = originalIndex;
                                setDragIndex(originalIndex);
                                event.dataTransfer.effectAllowed = 'move';
                                try {
                                  event.dataTransfer.setData('text/plain', video.id);
                                } catch { }
                              }}
                              onDragOver={(event) => {
                                if (!canReorderCustom || dragIndexRef.current === null) return;
                                event.preventDefault();
                                event.dataTransfer.dropEffect = 'move';
                                const slot = computeInsertSlot(event, originalIndex);
                                setDropSlot((prev) => (prev === slot ? prev : slot));
                              }}
                              onDrop={(event) => {
                                if (!canReorderCustom || dragIndexRef.current === null) return;
                                event.preventDefault();
                                commitDrop(computeInsertSlot(event, originalIndex));
                              }}
                              onDragEnd={() => {
                                dragIndexRef.current = null;
                                setDragIndex(null);
                                setDropSlot(null);
                              }}
                            >
                              <span className="pl-track-index">
                                {canReorderCustom && (
                                  <span className="pl-drag-handle sp-drag-handle" aria-hidden="true">
                                    <GripVertical size={14} />
                                  </span>
                                )}
                                {isCurrentRow ? (
                                  <EqualizerBars playing={isRowPlaying} className="track-index-eq" />
                                ) : (
                                  <span className="pl-track-num" aria-hidden="true">{visibleIndex + 1}</span>
                                )}
                                <button
                                  type="button"
                                  className="track-index-play"
                                  aria-label={`Phát ${displayTitle}`}
                                  onClick={() => playAll(visibleIndex, true, displayedVideos)}
                                >
                                  <Play size={14} fill="currentColor" aria-hidden="true" />
                                </button>
                              </span>

                              <button
                                type="button"
                                className="pl-track-main"
                                onClick={() => playAll(visibleIndex, true, displayedVideos)}
                              >
                                {viewMode === 'list' && (
                                  <span className="pl-track-thumb" aria-hidden="true">
                                    {artUrl ? (
                                      <img
                                        src={artUrl}
                                        alt=""
                                        loading="lazy"
                                        className={isYt ? 'is-yt-crop' : undefined}
                                      />
                                    ) : (
                                      <Disc3 size={16} />
                                    )}
                                  </span>
                                )}
                                <span className={`pl-track-info${viewMode === 'compact' ? ' is-compact' : ''}`}>
                                  <strong>{displayTitle}</strong>
                                  <small>{artist}</small>
                                </span>
                              </button>

                              {durationText && (
                                <span className="pl-track-duration">{durationText}</span>
                              )}

                              <button
                                type="button"
                                className="pl-row-more-btn sp-more-btn"
                                aria-haspopup="menu"
                                aria-expanded={isMenuOpen}
                                aria-label={`Tùy chọn cho ${displayTitle}`}
                                title="Tùy chọn"
                                onClick={(event) => openRowMenuFromButton(event, video)}
                              >
                                <MoreHorizontal size={16} aria-hidden="true" />
                              </button>
                            </li>
                          );
                        })}
                      </ol>
                    </div>
                  ) : (
                    <div className="pl-filter-empty">
                      <p>Không có bài hát khớp với “{trackFilter.trim()}”.</p>
                      <button type="button" className="btn-secondary" onClick={() => setTrackFilter('')}>
                        Xóa bộ lọc
                      </button>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="pl-empty-playlist">
                    <p>Danh sách này chưa có bài hát nào. Chọn bài từ mục Đề xuất bên dưới hoặc nhấn <strong>Thêm bài</strong> ở trên để tìm kiếm.</p>
                  </div>
                  {!onToggleAddPanel && (
                    <AddToPlaylistPanel
                      embedded
                      userId={userId}
                      playlist={playlist}
                      favorites={favorites}
                      onClose={() => setIsAddSearchOpen(false)}
                      onNotify={notify}
                      onPlaylistUpdated={() => setPlaylists(readPersonalPlaylists(userId))}
                    />
                  )}
                </>
              )}

              {recommendedTracks.length > 0 && (
                <section className="pl-recommend-section" aria-labelledby="pl-recommend-heading">
                  <div className="pl-recommend-header">
                    <div>
                      <h3 id="pl-recommend-heading">Đề xuất</h3>
                      <p>Dựa trên nghệ sĩ và giai điệu phù hợp với danh sách của bạn</p>
                    </div>
                    <button
                      type="button"
                      className="btn-secondary pl-refresh-btn"
                      onClick={() => setRecommendSeed((prev) => prev + 1)}
                    >
                      <RefreshCw size={13} aria-hidden="true" />
                      <span>Làm mới</span>
                    </button>
                  </div>
                  <ul className="pl-inline-list" aria-label="Bài hát đề xuất">
                    {recommendedTracks.map((track) => renderCandidateTrackRow(track, 'rec'))}
                  </ul>
                </section>
              )}
            </section>
          )}
        </div>
      )}

      {activeMenu && playlist && (
        <div
          ref={menuRef}
          className="sp-ctx-menu"
          role="menu"
          {...(supportsPopover ? { popover: 'auto' as const } : {})}
          aria-label={
            activeMenu.kind === 'row'
              ? `Tùy chọn cho ${activeMenu.displayTitle}`
              : activeMenu.kind === 'playlist'
                ? `Tùy chọn cho ${playlist.name}`
                : 'Sắp xếp danh sách'
          }
          style={{ left: `${menuCoords.left}px`, top: `${menuCoords.top}px` }}
          onToggle={(event) => {
            if ((event as unknown as { newState?: string }).newState === 'closed') {
              setActiveMenu(null);
            }
          }}
          onKeyDown={handleMenuKeyDown}
        >
          {activeMenu.kind === 'row' && (() => {
            const rowArtistHref = getPrimaryArtistHref(activeMenu.track.artist) ?? buildArtistProfilePath(activeMenu.track.artist);
            const rawRowYt = activeMenu.track.youtube_id
              || (activeMenu.track.id.startsWith('yt-') ? activeMenu.track.id.slice(3) : activeMenu.video.id);
            const normRowYt = rawRowYt ? resolveOfficialYouTubeId(rawRowYt) : '';
            const rowAlbum = normRowYt
              ? CURATED_ALBUMS.find((album) =>
                  album.tracks.some((t) => t.provider_track_id && resolveOfficialYouTubeId(t.provider_track_id) === normRowYt),
                ) ?? null
              : null;
            const rowShareUrl = isShareableTrack(activeMenu.track) ? buildTrackShareUrl(activeMenu.track, 0) : null;
            return (
              <>
                <button
                  type="button"
                  className="sp-ctx-item"
                  role="menuitem"
                  onClick={() => {
                    onToggleFavorite?.(activeMenu.track);
                    closeMenu(false);
                  }}
                >
                  <Heart
                    size={15}
                    fill={menuTrackLiked ? 'var(--accent)' : 'none'}
                    color={menuTrackLiked ? 'var(--accent)' : 'currentColor'}
                    aria-hidden="true"
                  />
                  <span>{menuTrackLiked ? 'Bỏ khỏi Yêu thích' : 'Thêm vào Yêu thích'}</span>
                </button>

                <button
                  type="button"
                  className="sp-ctx-item"
                  role="menuitem"
                  onClick={() => {
                    onPlayNext?.(activeMenu.track);
                    notify(`Sẽ phát tiếp theo: “${activeMenu.displayTitle}”.`);
                    closeMenu(false);
                  }}
                >
                  <ListStart size={15} aria-hidden="true" />
                  <span>Phát tiếp theo</span>
                </button>

                <button
                  type="button"
                  className="sp-ctx-item is-danger"
                  role="menuitem"
                  onClick={() => {
                    if (removeTrackFromPersonalPlaylist(userId, playlist.id, activeMenu.video.id)) {
                      setPlaylists(readPersonalPlaylists(userId));
                      notify(`Đã xóa “${activeMenu.displayTitle}” khỏi danh sách “${playlist.name}”.`);
                    }
                    closeMenu(false);
                  }}
                >
                  <Trash2 size={15} aria-hidden="true" />
                  <span>Xóa khỏi danh sách</span>
                </button>

                {(rowArtistHref || rowAlbum) && <hr className="sp-ctx-sep" />}

                {rowArtistHref && (
                  <button
                    type="button"
                    className="sp-ctx-item"
                    role="menuitem"
                    onClick={() => {
                      closeMenu(false);
                      navigate(rowArtistHref);
                    }}
                  >
                    <User size={15} aria-hidden="true" />
                    <span>Đi tới nghệ sĩ</span>
                  </button>
                )}

                {rowAlbum && (
                  <button
                    type="button"
                    className="sp-ctx-item"
                    role="menuitem"
                    onClick={() => {
                      closeMenu(false);
                      navigate(`/album/${rowAlbum.release_id}`);
                    }}
                  >
                    <Disc3 size={15} aria-hidden="true" />
                    <span>Đi tới album</span>
                  </button>
                )}

                {(menuYouTubeUrl || rowShareUrl) && <hr className="sp-ctx-sep" />}

                {menuYouTubeUrl && (
                  <a
                    href={menuYouTubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sp-ctx-item"
                    role="menuitem"
                    onClick={() => closeMenu(false)}
                  >
                    <ArrowUpRight size={15} aria-hidden="true" />
                    <span>Mở trên YouTube</span>
                  </a>
                )}

                {rowShareUrl && (
                  <button
                    type="button"
                    className="sp-ctx-item"
                    role="menuitem"
                    onClick={() => {
                      closeMenu(false);
                      void Promise.resolve(navigator.clipboard?.writeText?.(rowShareUrl)).catch(() => {});
                      notify('Đã sao chép liên kết bài hát.');
                    }}
                  >
                    <Link2 size={15} aria-hidden="true" />
                    <span>Sao chép liên kết bài hát</span>
                  </button>
                )}
              </>
            );
          })()}

          {activeMenu.kind === 'playlist' && (
            <>
              {playlist.videos.length > 0 && (
                <button
                  type="button"
                  className="sp-ctx-item"
                  role="menuitem"
                  onClick={() => {
                    closeMenu(false);
                    handleAddPlaylistToQueue();
                  }}
                >
                  <ListPlus size={15} aria-hidden="true" />
                  <span>Thêm vào hàng đợi</span>
                </button>
              )}

              <button
                type="button"
                className="sp-ctx-item"
                role="menuitem"
                onClick={openEditDialog}
              >
                <Pencil size={15} aria-hidden="true" />
                <span>Sửa thông tin chi tiết</span>
              </button>

              <hr className="sp-ctx-sep" />

              <button
                type="button"
                className="sp-ctx-item is-danger"
                role="menuitem"
                onClick={() => {
                  closeMenu(false);
                  handleDeletePlaylist();
                }}
              >
                <Trash2 size={15} aria-hidden="true" />
                <span>Xóa danh sách phát</span>
              </button>
            </>
          )}

          {activeMenu.kind === 'sort' && SORT_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              className="sp-ctx-item"
              role="menuitemradio"
              aria-checked={sortBy === option.id}
              onClick={() => {
                setSortBy(option.id);
                closeMenu(true);
              }}
            >
              <span>{option.label}</span>
              {sortBy === option.id && <Check size={14} className="sp-sub-check" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}

      {isEditDialogOpen && playlist && (
        <PlaylistEditDialog
          playlist={playlist}
          onSave={handleEditDetailsSubmit}
          onClose={closeEditDialog}
          onDelete={handleDeletePlaylist}
        />
      )}

      {localToast && (
        <div
          className={`toast-notice${localToast.actionLabel ? ' has-action' : ''}`}
          role="status"
          aria-live="polite"
          onMouseEnter={() => setLocalToastPaused(true)}
          onMouseLeave={() => setLocalToastPaused(false)}
          onFocusCapture={() => setLocalToastPaused(true)}
          onBlurCapture={() => setLocalToastPaused(false)}
        >
          <CheckCircle size={16} className="toast-icon" aria-hidden="true" />
          <span className="toast-message">{localToast.message}</span>
          {localToast.actionLabel && localToast.onAction && (
            <button
              type="button"
              className="toast-action-btn"
              onClick={() => {
                const action = localToast.onAction;
                setLocalToast(null);
                setLocalToastPaused(false);
                action?.();
              }}
            >
              {localToast.actionLabel}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
