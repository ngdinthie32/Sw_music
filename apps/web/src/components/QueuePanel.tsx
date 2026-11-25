import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Disc3,
  GripVertical,
  Heart,
  ListMusic,
  ListPlus,
  ListStart,
  MoreHorizontal,
  Play,
  Plus,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { resolveOfficialYouTubeId, type PlaybackContext, type Track } from '@swmusic/contracts';
import { CURATED_ALBUMS, type AlbumDetailData } from '../data/curatedAlbums';
import { normalizeMusicQuery } from '../data/openCatalog';
import { cleanMusicTitle } from '../player/trackSources';
import {
  addTrackToPersonalPlaylist,
  createPersonalPlaylistWithTrack,
  isTrackInPersonalPlaylist,
  isTrackSupportedInPersonalPlaylist,
  readPersonalPlaylists,
  subscribePersonalPlaylists,
  type UserPlaylist,
} from '../player/personalPlaylists';

export type QueueEntry = { id: string; track: Track; context?: PlaybackContext; manual?: boolean };

type MenuSection = 'now' | 'manual' | 'auto' | 'recent';

type OpenMenuState = {
  rowKey: string;
  track: Track;
  section: MenuSection;
  queueId?: string;
  anchorRect?: { left: number; right: number; top: number; bottom: number };
  point?: { x: number; y: number };
  triggerEl?: HTMLButtonElement | null;
};

const supportsPopover = typeof HTMLElement !== 'undefined'
  && Object.hasOwn(HTMLElement.prototype, 'popover')
  && typeof HTMLElement.prototype.showPopover === 'function';
const supportsFocusGroup = typeof HTMLElement !== 'undefined' && 'focusGroup' in HTMLElement.prototype;

export function extractPrimaryArtist(artist?: string): string {
  if (!artist) return '';
  return artist.split(/\s+(?:ft\.?|feat\.?|featuring|x|&)\s+|\s*,\s*/i)[0]?.trim() ?? '';
}

function getTrackYouTubeId(track: Track): string | null {
  const raw = track.youtube_id
    || (track.id.startsWith('yt-') ? track.id.slice(3) : '')
    || (track.provider === 'youtube' ? track.id : '');
  if (!raw) return null;
  return resolveOfficialYouTubeId(raw);
}

function isLocalTrack(track: Track): boolean {
  return track.id.startsWith('local:') || ('localFile' in track && Boolean((track as { localFile?: unknown }).localFile));
}

const curatedAlbumIndex = (() => {
  const byYtId = new Map<string, AlbumDetailData>();
  const byTrackKey = new Map<string, AlbumDetailData>();
  const byAlbumTitle = new Map<string, AlbumDetailData>();

  for (const album of CURATED_ALBUMS) {
    const normAlbum = normalizeMusicQuery(album.release_title);
    const normAlbumArtist = normalizeMusicQuery(extractPrimaryArtist(album.artist_name));
    if (normAlbum) {
      byAlbumTitle.set(`${normAlbum}|${normAlbumArtist}`, album);
      if (!byAlbumTitle.has(normAlbum)) byAlbumTitle.set(normAlbum, album);
    }
    for (const item of album.tracks ?? []) {
      if (item.provider_track_id) {
        const ytId = resolveOfficialYouTubeId(item.provider_track_id);
        if (!byYtId.has(ytId)) byYtId.set(ytId, album);
      }
      const normTitle = normalizeMusicQuery(cleanMusicTitle(item.title));
      const normArtist = normalizeMusicQuery(extractPrimaryArtist(item.artist));
      if (normTitle && normArtist && !byTrackKey.has(`${normTitle}|${normArtist}`)) {
        byTrackKey.set(`${normTitle}|${normArtist}`, album);
      }
    }
  }
  return { byYtId, byTrackKey, byAlbumTitle };
})();

export function findCuratedAlbumForTrack(track: Track): AlbumDetailData | null {
  const ytId = getTrackYouTubeId(track);
  if (ytId) {
    const byYt = curatedAlbumIndex.byYtId.get(ytId);
    if (byYt) return byYt;
  }
  const normTitle = normalizeMusicQuery(cleanMusicTitle(track.title));
  const normArtist = normalizeMusicQuery(extractPrimaryArtist(track.artist));
  if (normTitle && normArtist) {
    const byKey = curatedAlbumIndex.byTrackKey.get(`${normTitle}|${normArtist}`);
    if (byKey) return byKey;
  }
  if (track.album) {
    const normAlbum = normalizeMusicQuery(track.album);
    const byTitleArtist = curatedAlbumIndex.byAlbumTitle.get(`${normAlbum}|${normArtist}`);
    if (byTitleArtist) return byTitleArtist;
    if (normAlbum) {
      const byTitle = curatedAlbumIndex.byAlbumTitle.get(normAlbum);
      if (byTitle) return byTitle;
    }
  }
  return null;
}

function matchesFavoriteTrack(track: Track, favorites: readonly Track[]): boolean {
  if (favorites.some((fav) => fav.id === track.id)) return true;
  const ytId = getTrackYouTubeId(track);
  if (!ytId) return false;
  return favorites.some((fav) => getTrackYouTubeId(fav) === ytId);
}

const TrackThumb = memo(function TrackThumb({ track, playable = false }: { track: Track; playable?: boolean }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="sp-thumb" aria-hidden="true">
      {track.artwork_url && !failed ? (
        <img src={track.artwork_url} alt="" loading="lazy" onError={() => setFailed(true)} />
      ) : <Disc3 size={20} className="sp-thumb-fallback" />}
      {playable && <span className="sp-thumb-hover"><Play size={16} fill="currentColor" /></span>}
    </span>
  );
});

const TrackInfo = memo(function TrackInfo({ track, active = false }: { track: Track; active?: boolean }) {
  const displayTitle = cleanMusicTitle(track.title);
  return (
    <span className="sp-info">
      <span className={`sp-title${active ? ' is-accent' : ''}`} title={track.title}>{displayTitle}</span>
      <span className="sp-artist" title={track.artist}>{track.artist}</span>
    </span>
  );
});

const QueueRow = memo(function QueueRow({
  id,
  index,
  track,
  isPlayNext,
  canDrag,
  isDragging,
  dropPosition,
  isMenuOpen,
  onPlay,
  onOpenMenuFromButton,
  onSuppressTriggerClick,
  onOpenMenuAtPoint,
  onDragStartRow,
  onDragOverRow,
  onDropRow,
  onDragEndRow,
}: {
  id: string;
  index: number;
  track: Track;
  isPlayNext: boolean;
  canDrag: boolean;
  isDragging: boolean;
  dropPosition: 'before' | 'after' | null;
  isMenuOpen: boolean;
  onPlay: (id: string) => void;
  onOpenMenuFromButton: (
    event: ReactMouseEvent<HTMLButtonElement>,
    rowKey: string,
    track: Track,
    section: MenuSection,
    queueId?: string,
  ) => void;
  onSuppressTriggerClick: (rowKey: string) => void;
  onOpenMenuAtPoint: (
    event: ReactMouseEvent<HTMLDivElement>,
    rowKey: string,
    track: Track,
    section: MenuSection,
    queueId?: string,
  ) => void;
  onDragStartRow: (event: DragEvent<HTMLDivElement>, id: string, index: number) => void;
  onDragOverRow: (event: DragEvent<HTMLDivElement>, index: number) => void;
  onDropRow: (event: DragEvent<HTMLDivElement>, index: number) => void;
  onDragEndRow: () => void;
}) {
  const displayTitle = cleanMusicTitle(track.title);
  const section: MenuSection = isPlayNext ? 'manual' : 'auto';
  const rowClass = [
    'sp-row',
    canDrag ? 'is-draggable' : '',
    isDragging ? 'is-dragging' : '',
    dropPosition === 'before' ? 'is-drop-before' : '',
    dropPosition === 'after' ? 'is-drop-after' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      className={rowClass}
      draggable={canDrag}
      data-queue-id={id}
      data-queue-index={index}
      data-menu-open={isMenuOpen ? 'true' : undefined}
      onContextMenu={(event) => onOpenMenuAtPoint(event, id, track, section, id)}
      onDragStart={canDrag ? (event) => onDragStartRow(event, id, index) : undefined}
      onDragOver={canDrag ? (event) => onDragOverRow(event, index) : undefined}
      onDrop={canDrag ? (event) => onDropRow(event, index) : undefined}
      onDragEnd={canDrag ? onDragEndRow : undefined}
    >
      {canDrag && (
        <span className="sp-drag-handle" aria-hidden="true">
          <GripVertical size={14} />
        </span>
      )}
      <button type="button" className="sp-row-play" aria-label={`Phát ${track.title}`} onClick={() => onPlay(id)}>
        <TrackThumb track={track} playable />
        <span className="sp-info">
          <span className="sp-title" title={track.title}>{displayTitle}</span>
          <span className="sp-meta-row">
            <span className="sp-artist" title={track.artist}>{track.artist}</span>
            {isPlayNext && (
              <span className="sp-badge-next">Phát tiếp</span>
            )}
          </span>
        </span>
      </button>
      <button
        type="button"
        className="sp-more-btn"
        aria-haspopup="menu"
        aria-expanded={isMenuOpen}
        aria-label={`Tùy chọn cho ${displayTitle}`}
        title="Tùy chọn"
        onPointerDown={() => {
          if (isMenuOpen) onSuppressTriggerClick(id);
        }}
        onClick={(event) => onOpenMenuFromButton(event, id, track, section, id)}
      >
        <MoreHorizontal size={16} aria-hidden="true" />
      </button>
    </div>
  );
});

export interface QueuePanelProps {
  current: Track | null;
  upcoming: QueueEntry[];
  playing: boolean;
  onClose: () => void;
  onPlay: (id: string) => void;
  onRemove: (id: string) => void;
  onMove?: (id: string, direction: -1 | 1) => void;
  onReorder?: (fromIndex: number, toIndex: number) => void;
  onPlayRecent: (track: Track) => void;
  recentPlayed?: Track[];
  favorites?: Track[];
  onToggleFavorite?: (track: Track) => void;
  onPlayNext?: (track: Track) => void;
  onNavigate?: (to: string) => void;
  onNotify?: (message: string) => void;
  onResolvePlay?: (queryOrUrl: string) => Promise<{ ok: boolean; title?: string; error?: string }>;
  onResolveQueue?: (queryOrUrl: string) => Promise<{ ok: boolean; title?: string; error?: string }>;
}

export const QueuePanel = memo(function QueuePanel({
  current,
  upcoming,
  playing,
  onClose,
  onPlay,
  onRemove,
  onMove,
  onReorder,
  onPlayRecent,
  recentPlayed = [],
  favorites = [],
  onToggleFavorite,
  onPlayNext,
  onNavigate,
  onNotify,
}: QueuePanelProps) {
  const media = '(min-width: 900px)';
  const [isDocked, setDocked] = useState(() => window.matchMedia(media).matches);
  const [activeTab, setActiveTab] = useState<'queue' | 'recent'>('queue');
  const [dragState, setDragState] = useState<{ id: string; index: number } | null>(null);
  const [dropSlot, setDropSlot] = useState<number | null>(null);
  const [playlists, setPlaylists] = useState<UserPlaylist[]>(readPersonalPlaylists);
  const [openMenu, setOpenMenu] = useState<OpenMenuState | null>(null);
  const [menuCoords, setMenuCoords] = useState<{ left: number; top: number }>({ left: 8, top: 8 });
  const [playlistSubmenuOpen, setPlaylistSubmenuOpen] = useState(false);
  const [isCreatingPlaylist, setIsCreatingPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);

  const dragRef = useRef<{ id: string; index: number } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const suppressNextClickKeyRef = useRef<string | null>(null);
  const returnFocusOnCloseRef = useRef(false);

  useEffect(() => subscribePersonalPlaylists(setPlaylists), []);

  useEffect(() => {
    if (!inlineNotice) return;
    const timer = window.setTimeout(() => setInlineNotice(null), 3000);
    return () => window.clearTimeout(timer);
  }, [inlineNotice]);

  useEffect(() => {
    const query = window.matchMedia(media);
    const opener = document.activeElement;
    const onChange = () => setDocked(query.matches);
    query.addEventListener('change', onChange);
    return () => {
      query.removeEventListener('change', onChange);
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const sheet = dialog.current;
    if (sheet && !sheet.open) sheet.showModal();
    close.current?.focus({ preventScroll: true });
    return () => {
      if (sheet?.open) sheet.close();
    };
  }, [isDocked]);

  const notifyUser = useCallback((message: string) => {
    if (onNotify) onNotify(message);
    else setInlineNotice(message);
  }, [onNotify]);

  const closeMenu = useCallback((restoreFocus = false) => {
    const triggerEl = openMenu?.triggerEl;
    if (supportsPopover && menuRef.current?.matches(':popover-open')) {
      try { menuRef.current.hidePopover(); } catch {}
    }
    setOpenMenu(null);
    setPlaylistSubmenuOpen(false);
    setIsCreatingPlaylist(false);
    setNewPlaylistName('');
    if (restoreFocus && triggerEl && triggerEl.isConnected) {
      queueMicrotask(() => triggerEl.focus({ preventScroll: true }));
    }
  }, [openMenu?.triggerEl]);

  useEffect(() => {
    if (!openMenu?.queueId) return;
    if (!upcoming.some((entry) => entry.id === openMenu.queueId)) {
      closeMenu(false);
    }
  }, [closeMenu, openMenu?.queueId, upcoming]);

  const suppressTriggerClick = useCallback((rowKey: string) => {
    suppressNextClickKeyRef.current = rowKey;
  }, []);

  const openMenuFromButton = useCallback((
    event: ReactMouseEvent<HTMLButtonElement>,
    rowKey: string,
    track: Track,
    section: MenuSection,
    queueId?: string,
  ) => {
    event.stopPropagation();
    if (suppressNextClickKeyRef.current === rowKey) {
      suppressNextClickKeyRef.current = null;
      closeMenu(false);
      return;
    }
    if (openMenu?.rowKey === rowKey) {
      closeMenu(false);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setPlaylists(readPersonalPlaylists());
    setPlaylistSubmenuOpen(false);
    setIsCreatingPlaylist(false);
    setNewPlaylistName('');
    returnFocusOnCloseRef.current = event.detail === 0;
    setOpenMenu({
      rowKey,
      track,
      section,
      queueId,
      anchorRect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
      triggerEl: event.currentTarget,
    });
  }, [closeMenu, openMenu?.rowKey]);

  const openMenuAtPoint = useCallback((
    event: ReactMouseEvent<HTMLDivElement>,
    rowKey: string,
    track: Track,
    section: MenuSection,
    queueId?: string,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    const triggerEl = event.currentTarget.querySelector<HTMLButtonElement>('.sp-more-btn');
    setPlaylists(readPersonalPlaylists());
    setPlaylistSubmenuOpen(false);
    setIsCreatingPlaylist(false);
    setNewPlaylistName('');
    returnFocusOnCloseRef.current = false;
    setOpenMenu({
      rowKey,
      track,
      section,
      queueId,
      point: { x: event.clientX, y: event.clientY },
      triggerEl,
    });
  }, []);

  useLayoutEffect(() => {
    if (!openMenu) return;
    const el = menuRef.current;
    if (!el) return;

    if (supportsPopover && !el.matches(':popover-open')) {
      try { el.showPopover(); } catch {}
    }

    const rect = el.getBoundingClientRect();
    const menuW = rect.width > 0 ? rect.width : 232;
    const menuH = rect.height > 0 ? rect.height : 220;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const pad = 8;

    let left: number;
    let top: number;
    if (openMenu.point) {
      left = openMenu.point.x;
      top = openMenu.point.y;
      if (left + menuW > vw - pad) left -= menuW;
      if (top + menuH > vh - pad) top -= menuH;
    } else if (openMenu.anchorRect) {
      left = openMenu.anchorRect.right - menuW;
      top = openMenu.anchorRect.bottom + 6;
      if (top + menuH > vh - pad) {
        const aboveTop = openMenu.anchorRect.top - menuH - 6;
        top = aboveTop >= pad ? aboveTop : vh - menuH - pad;
      }
      if (left + menuW > vw - pad) left = vw - menuW - pad;
    } else {
      left = pad;
      top = pad;
    }

    setMenuCoords({
      left: Math.max(pad, Math.min(left, Math.max(pad, vw - menuW - pad))),
      top: Math.max(pad, Math.min(top, Math.max(pad, vh - menuH - pad))),
    });
  }, [isCreatingPlaylist, openMenu, playlistSubmenuOpen, playlists.length]);

  useEffect(() => {
    if (!openMenu || isCreatingPlaylist) return;
    const el = menuRef.current;
    if (!el) return;
    if (returnFocusOnCloseRef.current || !el.contains(document.activeElement)) {
      const firstItem = el.querySelector<HTMLButtonElement>('button:not(:disabled)');
      firstItem?.focus({ preventScroll: true });
    }
  }, [isCreatingPlaylist, openMenu]);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menuRef.current?.contains(target)) return;
      if (openMenu.triggerEl?.contains(target)) return;
      suppressNextClickKeyRef.current = null;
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
  }, [closeMenu, openMenu]);

  const handleMenuKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (isCreatingPlaylist) {
        setIsCreatingPlaylist(false);
        return;
      }
      if (playlistSubmenuOpen) {
        setPlaylistSubmenuOpen(false);
        return;
      }
      closeMenu(true);
      return;
    }

    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;

    if (event.key === 'ArrowRight' && target instanceof HTMLButtonElement && target.dataset.submenuTrigger === 'true') {
      event.preventDefault();
      setPlaylistSubmenuOpen(true);
      return;
    }
    if (event.key === 'ArrowLeft' && playlistSubmenuOpen) {
      event.preventDefault();
      setPlaylistSubmenuOpen(false);
      setIsCreatingPlaylist(false);
      menuRef.current?.querySelector<HTMLButtonElement>('[data-submenu-trigger="true"]')?.focus({ preventScroll: true });
      return;
    }

    if (supportsFocusGroup) return;
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    if (!items.length) return;
    const currentIdx = items.indexOf(document.activeElement as HTMLButtonElement);
    const nextIdx = event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? items.length - 1
        : currentIdx < 0
          ? 0
          : (currentIdx + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
    event.preventDefault();
    event.stopPropagation();
    items[nextIdx]?.focus({ preventScroll: true });
  }, [closeMenu, isCreatingPlaylist, playlistSubmenuOpen]);

  const canDrag = Boolean(onReorder || onMove) && upcoming.length > 1;

  const computeInsertSlot = useCallback((event: DragEvent<HTMLDivElement>, index: number) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.height <= 0) {
      const from = dragRef.current?.index ?? index;
      return index > from ? index + 1 : index;
    }
    return event.clientY < rect.top + rect.height / 2 ? index : index + 1;
  }, []);

  const handleDragStartRow = useCallback((event: DragEvent<HTMLDivElement>, id: string, index: number) => {
    const info = { id, index };
    dragRef.current = info;
    setDragState(info);
    setDropSlot(null);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', id);
    }
  }, []);

  const handleDragOverRow = useCallback((event: DragEvent<HTMLDivElement>, index: number) => {
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    const currentDrag = dragRef.current;
    if (!currentDrag) return;
    const slot = computeInsertSlot(event, index);
    if (slot === currentDrag.index || slot === currentDrag.index + 1) {
      setDropSlot((prev) => (prev === null ? prev : null));
      return;
    }
    setDropSlot((prev) => (prev === slot ? prev : slot));
  }, [computeInsertSlot]);

  const handleDragEndRow = useCallback(() => {
    dragRef.current = null;
    setDragState(null);
    setDropSlot(null);
  }, []);

  const handleDropRow = useCallback((event: DragEvent<HTMLDivElement>, index: number) => {
    event.preventDefault();
    const transferId = event.dataTransfer?.getData('text/plain');
    const fromIndex = dragRef.current?.index ?? (transferId ? upcoming.findIndex((item) => item.id === transferId) : -1);
    const draggedId = dragRef.current?.id ?? transferId ?? '';
    const slot = dropSlot ?? computeInsertSlot(event, index);
    handleDragEndRow();

    if (fromIndex < 0 || !draggedId || slot === fromIndex || slot === fromIndex + 1) return;
    const toIndex = slot > fromIndex + 1 ? slot - 1 : slot;
    if (toIndex === fromIndex || toIndex < 0 || toIndex >= upcoming.length) return;

    if (onReorder) {
      onReorder(fromIndex, toIndex);
    } else if (onMove) {
      const direction: -1 | 1 = toIndex < fromIndex ? -1 : 1;
      const steps = Math.abs(toIndex - fromIndex);
      for (let step = 0; step < steps; step++) {
        onMove(draggedId, direction);
      }
    }
  }, [computeInsertSlot, dropSlot, handleDragEndRow, onMove, onReorder, upcoming]);

  const { manualEntries, autoEntries } = useMemo(() => {
    const manualList: Array<{ entry: QueueEntry; globalIndex: number }> = [];
    const autoList: Array<{ entry: QueueEntry; globalIndex: number }> = [];
    upcoming.forEach((entry, idx) => {
      if (entry.manual || entry.context?.context_id === 'play_next') {
        manualList.push({ entry, globalIndex: idx });
      } else {
        autoList.push({ entry, globalIndex: idx });
      }
    });
    return { manualEntries: manualList, autoEntries: autoList };
  }, [upcoming]);

  const menuDetails = useMemo(() => {
    if (!openMenu) return null;
    const { track, section, queueId } = openMenu;
    const displayTitle = cleanMusicTitle(track.title);
    const local = isLocalTrack(track);
    const canAddToPlaylist = !local && isTrackSupportedInPersonalPlaylist(track);
    const isLiked = !local && matchesFavoriteTrack(track, favorites);
    const canShowFavorite = !local && Boolean(onToggleFavorite);
    const canShowPlayNext = Boolean(onPlayNext) && (section === 'now' || section === 'recent' || section === 'auto');
    const canShowRemove = Boolean(queueId) && (section === 'manual' || section === 'auto');
    const primaryArtist = extractPrimaryArtist(track.artist);
    const matchedAlbum = findCuratedAlbumForTrack(track);
    const hasTopGroup = canAddToPlaylist || canShowFavorite || canShowPlayNext || canShowRemove;
    const hasBottomGroup = Boolean(primaryArtist || matchedAlbum);
    return {
      track,
      displayTitle,
      queueId,
      canAddToPlaylist,
      isLiked,
      canShowFavorite,
      canShowPlayNext,
      canShowRemove,
      primaryArtist,
      matchedAlbum,
      showSeparator: hasTopGroup && hasBottomGroup,
    };
  }, [favorites, onPlayNext, onToggleFavorite, openMenu]);

  const handleAddToPlaylist = (playlist: UserPlaylist) => {
    if (!menuDetails) return;
    const result = addTrackToPersonalPlaylist(playlist.id, menuDetails.track);
    if (result.ok) {
      notifyUser(`Đã thêm “${menuDetails.displayTitle}” vào danh sách “${playlist.name}”.`);
    } else if (result.status === 'duplicate') {
      notifyUser(`Bài hát “${menuDetails.displayTitle}” đã có trong danh sách “${playlist.name}”.`);
    } else {
      notifyUser('Không thể thêm bài hát vào danh sách phát.');
    }
    closeMenu(false);
  };

  const handleCreatePlaylistSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!menuDetails) return;
    const name = newPlaylistName.trim();
    if (!name) return;
    const result = createPersonalPlaylistWithTrack(name, menuDetails.track);
    if (result.ok && result.playlist) {
      notifyUser(`Đã thêm “${menuDetails.displayTitle}” vào danh sách “${result.playlist.name}”.`);
      closeMenu(false);
    } else {
      notifyUser('Không thể tạo danh sách phát mới.');
    }
  };

  const menuProps = supportsFocusGroup
    ? ({ focusgroup: 'menu nomemory' } as Record<string, string>)
    : { role: 'menu' as const };
  const itemRoleProps = supportsFocusGroup ? {} : { role: 'menuitem' as const };

  const content = (
    <div className="sp-queue-root">
      <nav className="sp-queue-nav" aria-label="Chế độ xem hàng đợi">
        <div className="sp-queue-tabs">
          <button
            type="button"
            className={`sp-queue-tab${activeTab === 'queue' ? ' active' : ''}`}
            aria-pressed={activeTab === 'queue'}
            onClick={() => { closeMenu(false); setActiveTab('queue'); }}
          >
            Hàng đợi
            {activeTab === 'queue' && <span className="sp-tab-indicator" />}
          </button>
          <button
            type="button"
            className={`sp-queue-tab${activeTab === 'recent' ? ' active' : ''}`}
            aria-pressed={activeTab === 'recent'}
            onClick={() => { closeMenu(false); setActiveTab('recent'); }}
          >
            Đã phát gần đây
            {activeTab === 'recent' && <span className="sp-tab-indicator" />}
          </button>
        </div>
        <button ref={close} type="button" className="sp-queue-close-btn" aria-label="Đóng hàng đợi" onClick={onClose}>
          <X size={18} aria-hidden="true" />
        </button>
      </nav>
      {inlineNotice && (
        <p className="sp-inline-notice" role="status" aria-live="polite">{inlineNotice}</p>
      )}
      <div
        className="sp-queue-scroll"
        onScroll={(event) => {
          if (openMenu && event.target === event.currentTarget) closeMenu(false);
        }}
      >
        {activeTab === 'queue' ? (
          <>
            <section className="sp-section" aria-labelledby="sp-now-heading">
              <h3 id="sp-now-heading" className="sp-section-heading">Đang phát</h3>
              {current ? (
                <div
                  className="sp-row is-now-playing"
                  data-menu-open={openMenu?.rowKey === 'now' ? 'true' : undefined}
                  onContextMenu={(event) => openMenuAtPoint(event, 'now', current, 'now')}
                >
                  <TrackThumb key={current.id} track={current} />
                  <TrackInfo track={current} active />
                  <div className="sp-row-tail">
                    {playing && <span className="sp-playing-waves" aria-hidden="true"><span /><span /><span /></span>}
                    <button
                      type="button"
                      className="sp-more-btn"
                      aria-haspopup="menu"
                      aria-expanded={openMenu?.rowKey === 'now'}
                      aria-label={`Tùy chọn cho ${cleanMusicTitle(current.title)}`}
                      title="Tùy chọn"
                      onPointerDown={() => {
                        if (openMenu?.rowKey === 'now') suppressTriggerClick('now');
                      }}
                      onClick={(event) => openMenuFromButton(event, 'now', current, 'now')}
                    >
                      <MoreHorizontal size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              ) : <p className="sp-disclaimer">Chưa chọn bài.</p>}
            </section>
            <section className="sp-section" aria-labelledby="sp-next-heading">
              <h3 id="sp-next-heading" className="sp-section-heading">Phát tiếp theo</h3>
              {upcoming.length ? (
                <div className="sp-list">
                  {manualEntries.length > 0 && (
                    <>
                      <div className="sp-subsection-label is-pinned">
                        Phát tiếp · Đã ghim ({manualEntries.length})
                      </div>
                      {manualEntries.map(({ entry, globalIndex }) => {
                        const dropPos = dropSlot === globalIndex
                          ? 'before'
                          : dropSlot === globalIndex + 1
                            ? 'after'
                            : null;
                        return (
                          <QueueRow
                            key={entry.id}
                            id={entry.id}
                            index={globalIndex}
                            track={entry.track}
                            isPlayNext={true}
                            canDrag={canDrag}
                            isDragging={dragState?.id === entry.id}
                            dropPosition={dropPos}
                            isMenuOpen={openMenu?.rowKey === entry.id}
                            onPlay={onPlay}
                            onOpenMenuFromButton={openMenuFromButton}
                            onSuppressTriggerClick={suppressTriggerClick}
                            onOpenMenuAtPoint={openMenuAtPoint}
                            onDragStartRow={handleDragStartRow}
                            onDragOverRow={handleDragOverRow}
                            onDropRow={handleDropRow}
                            onDragEndRow={handleDragEndRow}
                          />
                        );
                      })}
                    </>
                  )}
                  {autoEntries.length > 0 && (
                    <>
                      {manualEntries.length > 0 && (
                        <div className="sp-subsection-label">
                          Tiếp theo tự động ({autoEntries.length})
                        </div>
                      )}
                      {autoEntries.map(({ entry, globalIndex }) => {
                        const dropPos = dropSlot === globalIndex
                          ? 'before'
                          : dropSlot === globalIndex + 1
                            ? 'after'
                            : null;
                        return (
                          <QueueRow
                            key={entry.id}
                            id={entry.id}
                            index={globalIndex}
                            track={entry.track}
                            isPlayNext={false}
                            canDrag={canDrag}
                            isDragging={dragState?.id === entry.id}
                            dropPosition={dropPos}
                            isMenuOpen={openMenu?.rowKey === entry.id}
                            onPlay={onPlay}
                            onOpenMenuFromButton={openMenuFromButton}
                            onSuppressTriggerClick={suppressTriggerClick}
                            onOpenMenuAtPoint={openMenuAtPoint}
                            onDragStartRow={handleDragStartRow}
                            onDragOverRow={handleDragOverRow}
                            onDropRow={handleDropRow}
                            onDragEndRow={handleDragEndRow}
                          />
                        );
                      })}
                    </>
                  )}
                </div>
              ) : <p className="sp-disclaimer">Các bài thêm vào hàng đợi sẽ xuất hiện ở đây.</p>}
            </section>
          </>
        ) : (
          <section className="sp-section" aria-labelledby="sp-recent-heading">
            <h3 id="sp-recent-heading" className="sp-section-heading">Đã phát gần đây</h3>
            {recentPlayed.length ? (
              <div className="sp-list">
                {recentPlayed.map((track, idx) => {
                  const rowKey = `recent:${track.id}:${idx}`;
                  const isMenuOpen = openMenu?.rowKey === rowKey;
                  const displayTitle = cleanMusicTitle(track.title);
                  return (
                    <div
                      className="sp-row"
                      key={rowKey}
                      data-menu-open={isMenuOpen ? 'true' : undefined}
                      onContextMenu={(event) => openMenuAtPoint(event, rowKey, track, 'recent')}
                    >
                      <button type="button" className="sp-row-play" aria-label={`Phát lại ${track.title}`} onClick={() => onPlayRecent(track)}>
                        <TrackThumb track={track} playable />
                        <TrackInfo track={track} />
                      </button>
                      <button
                        type="button"
                        className="sp-more-btn"
                        aria-haspopup="menu"
                        aria-expanded={isMenuOpen}
                        aria-label={`Tùy chọn cho ${displayTitle}`}
                        title="Tùy chọn"
                        onPointerDown={() => {
                          if (isMenuOpen) suppressTriggerClick(rowKey);
                        }}
                        onClick={(event) => openMenuFromButton(event, rowKey, track, 'recent')}
                      >
                        <MoreHorizontal size={16} aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : <p className="sp-disclaimer">Chưa có bài nghe gần đây.</p>}
          </section>
        )}
      </div>

      {openMenu && menuDetails && (
        <div
          ref={menuRef}
          className="sp-ctx-menu"
          {...(supportsPopover ? { popover: 'auto' as const } : {})}
          {...menuProps}
          aria-label={`Tùy chọn cho ${menuDetails.displayTitle}`}
          style={{ left: `${menuCoords.left}px`, top: `${menuCoords.top}px` }}
          onToggle={(event) => {
            if ((event as unknown as { newState?: string }).newState === 'closed') {
              setOpenMenu(null);
              setPlaylistSubmenuOpen(false);
              setIsCreatingPlaylist(false);
              setNewPlaylistName('');
            }
          }}
          onKeyDown={handleMenuKeyDown}
        >
          {menuDetails.canAddToPlaylist && (
            <>
              <button
                type="button"
                className="sp-ctx-item"
                data-submenu-trigger="true"
                aria-haspopup="menu"
                aria-expanded={playlistSubmenuOpen}
                {...itemRoleProps}
                onClick={() => {
                  setPlaylistSubmenuOpen((prev) => !prev);
                  setIsCreatingPlaylist(false);
                }}
              >
                <ListPlus size={15} aria-hidden="true" />
                <span>Thêm vào danh sách phát</span>
                <span className="sp-ctx-hint" aria-hidden="true">
                  {playlistSubmenuOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </span>
              </button>
              {playlistSubmenuOpen && (
                <div className="sp-ctx-submenu">
                  <button
                    type="button"
                    className="sp-ctx-item is-create"
                    {...itemRoleProps}
                    onClick={() => setIsCreatingPlaylist((prev) => !prev)}
                  >
                    <Plus size={15} aria-hidden="true" />
                    <span>Tạo danh sách mới</span>
                  </button>
                  {isCreatingPlaylist && (
                    <form className="sp-ctx-create-form" onSubmit={handleCreatePlaylistSubmit}>
                      <input
                        type="text"
                        placeholder="Tên danh sách phát..."
                        aria-label="Tên danh sách phát mới"
                        value={newPlaylistName}
                        maxLength={80}
                        autoFocus
                        onChange={(event) => setNewPlaylistName(event.currentTarget.value)}
                      />
                      <button type="submit" className="sp-ctx-create-submit">Tạo</button>
                    </form>
                  )}
                  {playlists.length > 0 ? (
                    playlists.map((pl) => {
                      const alreadyIn = isTrackInPersonalPlaylist(pl, menuDetails.track);
                      return (
                        <button
                          key={pl.id}
                          type="button"
                          className="sp-ctx-item"
                          {...itemRoleProps}
                          onClick={() => handleAddToPlaylist(pl)}
                        >
                          {alreadyIn ? <Check size={14} className="is-accent" aria-hidden="true" /> : <ListMusic size={14} aria-hidden="true" />}
                          <span>{pl.name}</span>
                          <span className="sp-ctx-meta">{pl.videos.length}</span>
                        </button>
                      );
                    })
                  ) : !isCreatingPlaylist && (
                    <p className="sp-ctx-empty">Chưa có danh sách phát nào.</p>
                  )}
                </div>
              )}
            </>
          )}

          {menuDetails.canShowFavorite && (
            <button
              type="button"
              className="sp-ctx-item"
              {...itemRoleProps}
              onClick={() => {
                onToggleFavorite?.(menuDetails.track);
                closeMenu(false);
              }}
            >
              <Heart
                size={15}
                fill={menuDetails.isLiked ? 'var(--accent)' : 'none'}
                color={menuDetails.isLiked ? 'var(--accent)' : 'currentColor'}
                aria-hidden="true"
              />
              <span>{menuDetails.isLiked ? 'Bỏ khỏi Yêu thích' : 'Thêm vào Yêu thích'}</span>
            </button>
          )}

          {menuDetails.canShowPlayNext && (
            <button
              type="button"
              className="sp-ctx-item"
              {...itemRoleProps}
              onClick={() => {
                onPlayNext?.(menuDetails.track);
                closeMenu(false);
              }}
            >
              <ListStart size={15} aria-hidden="true" />
              <span>Phát tiếp theo</span>
            </button>
          )}

          {menuDetails.canShowRemove && menuDetails.queueId && (
            <button
              type="button"
              className="sp-ctx-item is-danger"
              {...itemRoleProps}
              onClick={() => {
                onRemove(menuDetails.queueId!);
                closeMenu(false);
                close.current?.focus({ preventScroll: true });
              }}
            >
              <Trash2 size={15} aria-hidden="true" />
              <span>Xóa khỏi hàng đợi</span>
            </button>
          )}

          {menuDetails.showSeparator && <hr className="sp-ctx-sep" />}

          {menuDetails.primaryArtist && (
            <button
              type="button"
              className="sp-ctx-item"
              {...itemRoleProps}
              onClick={() => {
                const target = `/search?q=${encodeURIComponent(menuDetails.primaryArtist)}`;
                closeMenu(false);
                if (!isDocked) onClose();
                onNavigate?.(target);
              }}
            >
              <User size={15} aria-hidden="true" />
              <span>Đi tới nghệ sĩ</span>
            </button>
          )}

          {menuDetails.matchedAlbum && (
            <button
              type="button"
              className="sp-ctx-item"
              {...itemRoleProps}
              onClick={() => {
                const target = `/album/${menuDetails.matchedAlbum!.release_id}`;
                closeMenu(false);
                if (!isDocked) onClose();
                onNavigate?.(target);
              }}
            >
              <Disc3 size={15} aria-hidden="true" />
              <span>Đi tới album</span>
            </button>
          )}
        </div>
      )}
    </div>
  );

  return isDocked ? (
    <aside
      className="queue-panel queue-docked"
      id="playback-queue"
      aria-label="Hàng đợi"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          if (openMenu) {
            closeMenu(true);
            return;
          }
          onClose();
        }
      }}
    >
      {content}
    </aside>
  ) : (
    <dialog
      ref={dialog}
      className="queue-panel queue-sheet"
      id="playback-queue"
      aria-label="Hàng đợi"
      onCancel={(event) => {
        event.preventDefault();
        if (openMenu) {
          closeMenu(true);
          return;
        }
        onClose();
      }}
    >
      {content}
    </dialog>
  );
});
