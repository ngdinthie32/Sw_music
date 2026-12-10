import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  Disc3,
  GripVertical,
  Heart,
  Link2,
  ListPlus,
  ListStart,
  Mic2,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { resolveOfficialYouTubeId, type PlaybackContext, type Track } from '@swmusic/contracts';
import type { RepeatMode } from '../player/queueTransport';
import { CURATED_ALBUMS, type AlbumDetailData } from '../data/curatedAlbums';
import { normalizeMusicQuery } from '../data/openCatalog';
import { buildArtistProfilePath, getPrimaryArtistHref } from '../player/artistDirectory';
import { buildTrackShareUrl, isShareableTrack } from '../player/shareLinks';
import { cleanMusicTitle, extractYouTubeId, youtubeWatchUrl } from '../player/trackSources';
import {
  addTrackToPersonalPlaylist,
  createInstantPersonalPlaylist,
  isTrackInPersonalPlaylist,
  isTrackSupportedInPersonalPlaylist,
  readPersonalPlaylists,
  subscribePersonalPlaylists,
  type UserPlaylist,
} from '../player/personalPlaylists';
import { PlaylistCoverArtwork } from './PlaylistArtwork';
import { EqualizerBars } from './EqualizerBars';

export type QueueEntry = {
  id: string;
  track: Track;
  context?: PlaybackContext;
  manual?: boolean;
  fromCollection?: boolean;
};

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
    if (normAlbum && normAlbumArtist) {
      byAlbumTitle.set(`${normAlbum}|${normAlbumArtist}`, album);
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
  if (track.album && normArtist) {
    const normAlbum = normalizeMusicQuery(track.album);
    const byTitleArtist = curatedAlbumIndex.byAlbumTitle.get(`${normAlbum}|${normArtist}`);
    if (byTitleArtist) return byTitleArtist;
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
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const failed = Boolean(track.artwork_url && failedUrl === track.artwork_url);
  const isYt = track.provider === 'youtube'
    || Boolean(track.youtube_id)
    || track.id.startsWith('yt-')
    || /i\.ytimg\.com/i.test(track.artwork_url ?? '');
  return (
    <span className="sp-thumb" aria-hidden="true">
      {track.artwork_url && !failed ? (
        <img
          src={track.artwork_url}
          alt=""
          loading="lazy"
          className={isYt ? 'is-yt-crop' : undefined}
          onError={() => setFailedUrl(track.artwork_url ?? null)}
        />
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
  collectionName?: string;
  userId?: string | null;
  onRequireAuth?: () => void;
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
  onTogglePlayback?: () => void;
  shuffle?: boolean;
  onToggleShuffle?: () => void;
  repeat?: RepeatMode;
  onCycleRepeat?: () => void;
  onOpenLyrics?: () => void;
  onBack?: () => void;
  isMobile?: boolean;
  embedded?: boolean;
}

export const QueuePanel = memo(function QueuePanel({
  current,
  upcoming,
  playing,
  collectionName,
  userId = null,
  onRequireAuth,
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
  onTogglePlayback,
  shuffle = false,
  onToggleShuffle,
  repeat = 'off',
  onCycleRepeat,
  onOpenLyrics,
  onBack,
  isMobile: isMobileProp,
  embedded = false,
}: QueuePanelProps) {
  const media = '(min-width: 900px)';
  const [isDocked, setDocked] = useState(() => embedded || window.matchMedia(media).matches);
  const checkMobile = () => (
    typeof window !== 'undefined'
    && ((typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 768px)').matches)
      || (window.innerWidth || 1024) <= 768)
  );
  const [detectedMobile, setDetectedMobile] = useState(checkMobile);
  useEffect(() => {
    if (isMobileProp !== undefined || typeof window === 'undefined') return;
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(max-width: 768px)') : null;
    const sync = () => setDetectedMobile(checkMobile());
    sync();
    mq?.addEventListener('change', sync);
    window.addEventListener('resize', sync);
    return () => {
      mq?.removeEventListener('change', sync);
      window.removeEventListener('resize', sync);
    };
  }, [isMobileProp]);
  const isMobileLayout = isMobileProp ?? detectedMobile;
  const [activeTab, setActiveTab] = useState<'queue' | 'recent'>('queue');
  const [dragState, setDragState] = useState<{ id: string; index: number } | null>(null);
  const [dropSlot, setDropSlot] = useState<number | null>(null);
  const [openMenu, setOpenMenu] = useState<OpenMenuState | null>(null);
  const [menuCoords, setMenuCoords] = useState<{ left: number; top: number }>({ left: 8, top: 8 });
  const [submenuOpen, setSubmenuOpen] = useState(false);
  const [submenuCoords, setSubmenuCoords] = useState<{ left: number; top: number }>({ left: 8, top: 8 });
  const [playlistFilter, setPlaylistFilter] = useState('');
  const [playlists, setPlaylists] = useState<UserPlaylist[]>(() => readPersonalPlaylists(userId));
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);

  const dragRef = useRef<{ id: string; index: number } | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const submenuRef = useRef<HTMLDivElement>(null);
  const addPlaylistTriggerRef = useRef<HTMLButtonElement>(null);
  const submenuCloseTimerRef = useRef<number | null>(null);
  const focusSubmenuOnOpenRef = useRef(false);
  const suppressNextClickKeyRef = useRef<string | null>(null);
  const returnFocusOnCloseRef = useRef(false);

  useEffect(() => {
    setPlaylists(readPersonalPlaylists(userId));
    return subscribePersonalPlaylists(userId, setPlaylists);
  }, [userId]);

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
    if (sheet && !sheet.open) {
      sheet.showModal();
      close.current?.focus({ preventScroll: true });
    }
    return () => {
      if (sheet?.open) sheet.close();
    };
  }, [isDocked]);

  const notifyUser = useCallback((message: string) => {
    if (onNotify) onNotify(message);
    else setInlineNotice(message);
  }, [onNotify]);

  const clearSubmenuCloseTimer = useCallback(() => {
    if (submenuCloseTimerRef.current !== null) {
      window.clearTimeout(submenuCloseTimerRef.current);
      submenuCloseTimerRef.current = null;
    }
  }, []);

  useEffect(() => () => clearSubmenuCloseTimer(), [clearSubmenuCloseTimer]);

  const closeSubmenuOnly = useCallback((restoreTriggerFocus = false) => {
    clearSubmenuCloseTimer();
    const subEl = submenuRef.current;
    if (subEl) {
      subEl.removeAttribute('data-bridge');
      if (supportsPopover && subEl.matches(':popover-open')) {
        try { subEl.hidePopover(); } catch { }
      }
    }
    setSubmenuOpen(false);
    if (restoreTriggerFocus && addPlaylistTriggerRef.current?.isConnected) {
      queueMicrotask(() => addPlaylistTriggerRef.current?.focus({ preventScroll: true }));
    }
  }, [clearSubmenuCloseTimer]);

  const scheduleSubmenuClose = useCallback(() => {
    clearSubmenuCloseTimer();
    submenuCloseTimerRef.current = window.setTimeout(() => {
      submenuCloseTimerRef.current = null;
      closeSubmenuOnly(false);
    }, 150);
  }, [clearSubmenuCloseTimer, closeSubmenuOnly]);

  const openSubmenuNow = useCallback((focusInside = false) => {
    if (!userId) return;
    clearSubmenuCloseTimer();
    focusSubmenuOnOpenRef.current = focusInside;
    setSubmenuOpen(true);
  }, [clearSubmenuCloseTimer, userId]);

  const handleTriggerPointerLeave = useCallback((clientX: number, clientY: number) => {
    if (!submenuOpen) return;
    const subEl = submenuRef.current;
    if (
      subEl
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(hover: hover)').matches
    ) {
      const rect = subEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0 && (clientX < rect.left || clientX > rect.right)) {
        subEl.style.setProperty('--pointer-x', `${clientX - rect.left}px`);
        subEl.style.setProperty('--pointer-y', `${clientY - rect.top}px`);
        subEl.setAttribute('data-bridge', '');
      }
    }
    scheduleSubmenuClose();
  }, [scheduleSubmenuClose, submenuOpen]);

  const closeMenu = useCallback((restoreFocus = false) => {
    const triggerEl = openMenu?.triggerEl;
    clearSubmenuCloseTimer();
    const subEl = submenuRef.current;
    if (subEl) {
      subEl.removeAttribute('data-bridge');
      if (supportsPopover && subEl.matches(':popover-open')) {
        try { subEl.hidePopover(); } catch { }
      }
    }
    setSubmenuOpen(false);
    setPlaylistFilter('');
    if (supportsPopover && menuRef.current?.matches(':popover-open')) {
      try { menuRef.current.hidePopover(); } catch { }
    }
    setOpenMenu(null);
    if (restoreFocus && triggerEl && triggerEl.isConnected) {
      queueMicrotask(() => triggerEl.focus({ preventScroll: true }));
    }
  }, [clearSubmenuCloseTimer, openMenu?.triggerEl]);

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
    clearSubmenuCloseTimer();
    setSubmenuOpen(false);
    setPlaylistFilter('');
    const rect = event.currentTarget.getBoundingClientRect();
    returnFocusOnCloseRef.current = event.detail === 0;
    setOpenMenu({
      rowKey,
      track,
      section,
      queueId,
      anchorRect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
      triggerEl: event.currentTarget,
    });
  }, [clearSubmenuCloseTimer, closeMenu, openMenu?.rowKey]);

  const openMenuAtPoint = useCallback((
    event: ReactMouseEvent<HTMLDivElement>,
    rowKey: string,
    track: Track,
    section: MenuSection,
    queueId?: string,
  ) => {
    event.preventDefault();
    event.stopPropagation();
    clearSubmenuCloseTimer();
    setSubmenuOpen(false);
    setPlaylistFilter('');
    const triggerEl = event.currentTarget.querySelector<HTMLButtonElement>('.sp-more-btn');
    returnFocusOnCloseRef.current = false;
    setOpenMenu({
      rowKey,
      track,
      section,
      queueId,
      point: { x: event.clientX, y: event.clientY },
      triggerEl,
    });
  }, [clearSubmenuCloseTimer]);

  useLayoutEffect(() => {
    if (!openMenu) return;
    const el = menuRef.current;
    if (!el) return;

    if (supportsPopover && !el.matches(':popover-open')) {
      try { el.showPopover(); } catch { }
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
  }, [openMenu]);

  useLayoutEffect(() => {
    if (!openMenu || !submenuOpen || !userId) return;
    const subEl = submenuRef.current;
    const menuEl = menuRef.current;
    if (!subEl || !menuEl) return;

    if (supportsPopover && !subEl.matches(':popover-open')) {
      try {
        (subEl as unknown as { showPopover(opts?: { source?: Element }): void })
          .showPopover(addPlaylistTriggerRef.current ? { source: addPlaylistTriggerRef.current } : undefined);
      } catch {
        try { subEl.showPopover(); } catch { }
      }
    }

    const menuRect = menuEl.getBoundingClientRect();
    const menuLeft = menuRect.width > 0 ? menuRect.left : menuCoords.left;
    const menuRight = menuRect.width > 0 ? menuRect.right : menuCoords.left + 232;
    const triggerRect = addPlaylistTriggerRef.current?.getBoundingClientRect();
    const anchorTop = triggerRect && triggerRect.height > 0
      ? triggerRect.top
      : (menuRect.height > 0 ? menuRect.top : menuCoords.top);

    const subRect = subEl.getBoundingClientRect();
    const subW = subRect.width > 0 ? subRect.width : 240;
    const subH = subRect.height > 0 ? subRect.height : 280;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const pad = 8;
    const gap = 6;

    let left = menuLeft - subW - gap;
    if (left < pad && menuRight + gap + subW <= vw - pad) {
      left = menuRight + gap;
    }

    setSubmenuCoords({
      left: Math.max(pad, Math.min(left, Math.max(pad, vw - subW - pad))),
      top: Math.max(pad, Math.min(anchorTop - 5, Math.max(pad, vh - subH - pad))),
    });
  }, [menuCoords.left, menuCoords.top, openMenu, playlistFilter, playlists.length, submenuOpen, userId]);

  useEffect(() => {
    if (!openMenu) return;
    const el = menuRef.current;
    if (!el) return;
    if (returnFocusOnCloseRef.current || !el.contains(document.activeElement)) {
      const firstItem = el.querySelector<HTMLButtonElement>('button:not(:disabled)');
      firstItem?.focus({ preventScroll: true });
    }
  }, [openMenu]);

  useEffect(() => {
    if (!submenuOpen || !focusSubmenuOnOpenRef.current) return;
    focusSubmenuOnOpenRef.current = false;
    const subEl = submenuRef.current;
    if (!subEl) return;
    const firstAction = subEl.querySelector<HTMLElement>('.sp-sub-create, input[type="search"], button:not(:disabled)');
    firstAction?.focus({ preventScroll: true });
  }, [submenuOpen]);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (menuRef.current?.contains(target)) return;
      if (submenuRef.current?.contains(target)) return;
      if (openMenu.triggerEl?.contains(target)) return;
      suppressNextClickKeyRef.current = null;
      closeMenu(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (submenuOpen) {
        closeSubmenuOnly(true);
      } else {
        closeMenu(true);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [closeMenu, closeSubmenuOnly, openMenu, submenuOpen]);

  const handleMenuKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (submenuOpen) closeSubmenuOnly(true);
      else closeMenu(true);
      return;
    }

    if (event.key === 'ArrowRight' && userId && document.activeElement === addPlaylistTriggerRef.current) {
      event.preventDefault();
      event.stopPropagation();
      openSubmenuNow(true);
      return;
    }

    if (supportsFocusGroup) return;
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const items = [...(menuRef.current?.querySelectorAll<HTMLElement>(':scope > :is(button:not(:disabled), a[href])') ?? [])];
    if (!items.length) return;
    const currentIdx = items.indexOf(document.activeElement as HTMLElement);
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
  }, [closeMenu, closeSubmenuOnly, openSubmenuNow, submenuOpen, userId]);

  const handleSubmenuKeyDown = useCallback((event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeSubmenuOnly(true);
      return;
    }
    if (event.key === 'ArrowLeft') {
      const active = document.activeElement;
      if (active instanceof HTMLInputElement && active.selectionStart !== null && active.selectionStart > 0) return;
      event.preventDefault();
      event.stopPropagation();
      closeSubmenuOnly(true);
      return;
    }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const controls = [...(submenuRef.current?.querySelectorAll<HTMLElement>('input[type="search"], button:not(:disabled)') ?? [])];
    if (!controls.length) return;
    const currentIdx = controls.indexOf(document.activeElement as HTMLElement);
    const nextIdx = currentIdx < 0
      ? 0
      : (currentIdx + (event.key === 'ArrowUp' ? -1 : 1) + controls.length) % controls.length;
    event.preventDefault();
    event.stopPropagation();
    controls[nextIdx]?.focus({ preventScroll: true });
  }, [closeSubmenuOnly]);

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

  const { manualEntries, collectionEntries, autoEntries } = useMemo(() => {
    const manualList: Array<{ entry: QueueEntry; globalIndex: number }> = [];
    const collectionList: Array<{ entry: QueueEntry; globalIndex: number }> = [];
    const autoList: Array<{ entry: QueueEntry; globalIndex: number }> = [];
    upcoming.forEach((entry, idx) => {
      if (entry.manual || entry.context?.context_id === 'play_next') {
        manualList.push({ entry, globalIndex: idx });
      } else if (entry.fromCollection) {
        collectionList.push({ entry, globalIndex: idx });
      } else {
        autoList.push({ entry, globalIndex: idx });
      }
    });
    return { manualEntries: manualList, collectionEntries: collectionList, autoEntries: autoList };
  }, [upcoming]);

  const resolvedCollectionLabel = useMemo(() => {
    if (collectionName?.trim()) return collectionName.trim();
    const ctxId = collectionEntries[0]?.entry.context?.context_id;
    if (ctxId && ctxId !== 'youtube' && ctxId !== 'queue') return ctxId;
    return 'Danh sách phát';
  }, [collectionEntries, collectionName]);

  const filteredPlaylists = useMemo(() => {
    const keyword = playlistFilter.trim().toLowerCase();
    if (!keyword) return playlists;
    return playlists.filter((pl) => pl.name.toLowerCase().includes(keyword));
  }, [playlistFilter, playlists]);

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
    const artistHref = getPrimaryArtistHref(track.artist);
    const artistTarget = artistHref
      ?? buildArtistProfilePath(primaryArtist)
      ?? (primaryArtist ? `/search?q=${encodeURIComponent(primaryArtist)}` : null);
    const matchedAlbum = findCuratedAlbumForTrack(track);
    const rawYtId = track.youtube_id
      || (track.id.startsWith('yt-') ? track.id.slice(3) : (track.source_url ? extractYouTubeId(track.source_url) : null));
    const youtubeUrl = !local && rawYtId ? youtubeWatchUrl(resolveOfficialYouTubeId(rawYtId)) : null;
    const shareUrl = !local && isShareableTrack(track) ? buildTrackShareUrl(track, 0) : null;
    const hasTopGroup = canAddToPlaylist || canShowFavorite || canShowPlayNext || canShowRemove;
    const hasNavGroup = Boolean(artistTarget || matchedAlbum);
    const hasExternalGroup = Boolean(youtubeUrl || shareUrl);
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
      artistHref,
      artistTarget,
      matchedAlbum,
      youtubeUrl,
      shareUrl,
      showNavSeparator: hasTopGroup && hasNavGroup,
      showExternalSeparator: (hasTopGroup || hasNavGroup) && hasExternalGroup,
    };
  }, [favorites, onPlayNext, onToggleFavorite, openMenu]);

  const menuProps = supportsFocusGroup
    ? ({ focusgroup: 'menu nomemory' } as Record<string, string>)
    : { role: 'menu' as const };
  const itemRoleProps = supportsFocusGroup ? {} : { role: 'menuitem' as const };

  const renderGroupRows = (
    items: Array<{ entry: QueueEntry; globalIndex: number }>,
    isPlayNext: boolean,
  ) => items.map(({ entry, globalIndex }) => {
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
        isPlayNext={isPlayNext}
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
  });

  const submenuNode = submenuOpen && userId && menuDetails?.canAddToPlaylist ? (
    <div
      ref={submenuRef}
      className="sp-ctx-submenu"
      role="menu"
      {...(supportsPopover ? { popover: 'auto' as const } : {})}
      aria-label="Chọn danh sách phát"
      style={{ left: `${submenuCoords.left}px`, top: `${submenuCoords.top}px` }}
      onMouseEnter={clearSubmenuCloseTimer}
      onMouseLeave={(event) => {
        const related = event.relatedTarget;
        if (related instanceof Node && addPlaylistTriggerRef.current?.contains(related)) return;
        scheduleSubmenuClose();
      }}
      onPointerMove={(event) => {
        clearSubmenuCloseTimer();
        if (event.target !== event.currentTarget) {
          event.currentTarget.removeAttribute('data-bridge');
        }
      }}
      onToggle={(event) => {
        if (event.target === submenuRef.current && (event as unknown as { newState?: string }).newState === 'closed') {
          setSubmenuOpen(false);
        }
      }}
      onKeyDown={handleSubmenuKeyDown}
    >
      <div className="sp-sub-search">
        <Search size={13} aria-hidden="true" />
        <input
          type="search"
          value={playlistFilter}
          aria-label="Tìm danh sách phát"
          placeholder="Tìm danh sách phát"
          onChange={(event) => setPlaylistFilter(event.currentTarget.value)}
        />
      </div>

      <button
        type="button"
        className="sp-ctx-item sp-sub-create"
        role="menuitem"
        onClick={() => {
          const created = createInstantPersonalPlaylist(userId, menuDetails.track);
          if (created) {
            closeMenu(false);
            notifyUser(`Đã thêm vào “${created.name}”`);
          } else {
            notifyUser('Không thể tạo danh sách phát mới.');
          }
        }}
      >
        <Plus size={15} aria-hidden="true" />
        <span>Danh sách phát mới</span>
      </button>

      <hr className="sp-ctx-sep" />

      <div className="sp-sub-list" role="group" aria-label="Danh sách phát hiện có">
        {filteredPlaylists.length > 0 ? filteredPlaylists.map((playlist) => {
          const alreadyIn = isTrackInPersonalPlaylist(playlist, menuDetails.track);
          return (
            <button
              key={playlist.id}
              type="button"
              className="sp-ctx-item sp-sub-item"
              role="menuitemcheckbox"
              aria-checked={alreadyIn}
              onClick={() => {
                const res = addTrackToPersonalPlaylist(userId, playlist.id, menuDetails.track);
                if (res.ok) {
                  closeMenu(false);
                  notifyUser(`Đã thêm “${menuDetails.displayTitle}” vào danh sách “${playlist.name}”.`);
                } else if (res.status === 'duplicate') {
                  notifyUser(`Bài hát “${menuDetails.displayTitle}” đã có trong danh sách “${playlist.name}”.`);
                } else {
                  notifyUser('Không thể thêm bài hát vào danh sách phát.');
                }
              }}
            >
              <span className="sp-sub-thumb" aria-hidden="true">
                <PlaylistCoverArtwork videos={playlist.videos} variant="thumb" />
              </span>
              <span className="sp-sub-name">{playlist.name}</span>
              {alreadyIn && (
                <Check size={14} strokeWidth={2} className="sp-sub-check" aria-label="Đã có trong danh sách" />
              )}
            </button>
          );
        }) : (
          <p className="sp-sub-empty">
            {playlists.length === 0 ? 'Chưa có danh sách phát nào.' : 'Không tìm thấy danh sách phù hợp.'}
          </p>
        )}
      </div>
    </div>
  ) : null;

  const mobileSourceSubtitle = collectionName?.trim()
    ? `Đang phát từ ${collectionName.trim()}`
    : (activeTab === 'recent' ? 'Các bài bạn vừa nghe' : 'Phát tiếp theo trong danh sách');

  const nowPlayingSection = (
    <section className={`sp-section is-now-section${isMobileLayout ? ' is-mobile-pinned' : ''}`} aria-labelledby="sp-now-heading">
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
            <EqualizerBars playing={playing} className="sp-playing-waves" />
            {onTogglePlayback && (
              <button
                type="button"
                className="sp-now-play-btn"
                aria-label={playing ? 'Tạm dừng' : 'Phát'}
                onClick={onTogglePlayback}
              >
                {playing ? <Pause size={16} fill="currentColor" aria-hidden="true" /> : <Play size={16} fill="currentColor" style={{ marginLeft: '2px' }} aria-hidden="true" />}
              </button>
            )}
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
  );

  const content = (
    <div className="sp-queue-root">
      <nav className="sp-queue-nav" aria-label="Chế độ xem hàng đợi">
        <div className="sp-queue-nav-top">
          {onBack && (
            <button
              type="button"
              className="rp-back-btn"
              aria-label="Quay lại bảng trước"
              title="Quay lại"
              onClick={() => {
                closeMenu(false);
                onBack();
              }}
            >
              <ArrowLeft size={16} aria-hidden="true" />
            </button>
          )}
          <div className="sp-queue-mobile-head">
            <h2 className="sp-queue-mobile-title">{activeTab === 'queue' ? 'Hàng đợi' : 'Gần đây'}</h2>
            <p className="sp-queue-mobile-sub">{mobileSourceSubtitle}</p>
          </div>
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
          <div className="sp-queue-nav-actions">
            {onOpenLyrics && (
              <button
                type="button"
                className="sp-queue-mobile-switch-btn"
                aria-label="Mở lời bài hát"
                title="Lời bài hát"
                onClick={() => {
                  closeMenu(false);
                  onOpenLyrics();
                }}
              >
                <Mic2 size={18} aria-hidden="true" />
              </button>
            )}
            <button ref={close} type="button" className="sp-queue-close-btn" aria-label="Đóng hàng đợi" onClick={onClose}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
      </nav>
      {inlineNotice && (
        <p className="sp-inline-notice" role="status" aria-live="polite">{inlineNotice}</p>
      )}
      {isMobileLayout && activeTab === 'queue' && current && nowPlayingSection}
      <div
        className="sp-queue-scroll"
        onScroll={(event) => {
          if (openMenu && event.target === event.currentTarget) closeMenu(false);
        }}
      >
        <div key={activeTab} className="sp-tab-panel">
        {activeTab === 'queue' ? (
          <>
            {!isMobileLayout && nowPlayingSection}
            <section className="sp-section" aria-labelledby="sp-next-heading">
              <h3 id="sp-next-heading" className="sp-section-heading">Phát tiếp theo</h3>
              {upcoming.length ? (
                <div className="sp-list">
                  {manualEntries.length > 0 && (
                    <>
                      <div className="sp-subsection-label is-pinned">
                        Phát tiếp · Đã ghim ({manualEntries.length})
                      </div>
                      {renderGroupRows(manualEntries, true)}
                    </>
                  )}
                  {collectionEntries.length > 0 && (
                    <>
                      <div className="sp-subsection-label is-collection">
                        Tiếp theo từ: {resolvedCollectionLabel}
                      </div>
                      {renderGroupRows(collectionEntries, false)}
                    </>
                  )}
                  {autoEntries.length > 0 && (
                    <>
                      {(manualEntries.length > 0 || collectionEntries.length > 0) && (
                        <div className="sp-subsection-label">
                          Tiếp theo tự động
                        </div>
                      )}
                      {renderGroupRows(autoEntries, false)}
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
      </div>

      <div className="sp-queue-mobile-controls" role="group" aria-label="Điều khiển hàng đợi nhanh">
        <button
          type="button"
          className="sp-mobile-ctrl-btn"
          aria-pressed={shuffle}
          data-active={shuffle ? 'true' : 'false'}
          disabled={!onToggleShuffle}
          onClick={onToggleShuffle}
        >
          <Shuffle size={17} aria-hidden="true" />
          <span>Ngẫu nhiên</span>
        </button>
        <button
          type="button"
          className="sp-mobile-ctrl-btn"
          aria-label={repeat === 'one' ? 'Lặp lại · Một bài' : repeat === 'all' ? 'Lặp lại · Cả hàng đợi' : 'Lặp lại · Tắt'}
          data-active={repeat !== 'off' ? 'true' : 'false'}
          disabled={!onCycleRepeat}
          onClick={onCycleRepeat}
        >
          {repeat === 'one' ? <Repeat1 size={17} aria-hidden="true" /> : <Repeat size={17} aria-hidden="true" />}
          <span>{repeat === 'one' ? 'Lặp 1 bài' : repeat === 'all' ? 'Lặp cả DS' : 'Lặp lại'}</span>
        </button>
        <button
          type="button"
          className="sp-mobile-ctrl-btn"
          aria-pressed={activeTab === 'recent'}
          data-active={activeTab === 'recent' ? 'true' : 'false'}
          onClick={() => {
            closeMenu(false);
            setActiveTab((prev) => (prev === 'queue' ? 'recent' : 'queue'));
          }}
        >
          <Disc3 size={17} aria-hidden="true" />
          <span>{activeTab === 'recent' ? 'Hàng đợi' : 'Gần đây'}</span>
        </button>
      </div>

      {openMenu && menuDetails && (
        <>
          <div
            ref={menuRef}
            className="sp-ctx-menu"
            {...(supportsPopover ? { popover: 'auto' as const } : {})}
            {...menuProps}
            aria-label={`Tùy chọn cho ${menuDetails.displayTitle}`}
            style={{ left: `${menuCoords.left}px`, top: `${menuCoords.top}px` }}
            onToggle={(event) => {
              if (event.target === menuRef.current && (event as unknown as { newState?: string }).newState === 'closed') {
                clearSubmenuCloseTimer();
                setSubmenuOpen(false);
                setOpenMenu(null);
              }
            }}
            onKeyDown={handleMenuKeyDown}
          >
            {menuDetails.canAddToPlaylist && (
              <>
                <button
                  ref={addPlaylistTriggerRef}
                  type="button"
                  className="sp-ctx-item"
                  aria-haspopup="menu"
                  aria-expanded={Boolean(userId && submenuOpen)}
                  {...itemRoleProps}
                  onMouseEnter={() => {
                    if (userId) openSubmenuNow(false);
                  }}
                  onMouseLeave={(event) => {
                    if (userId) handleTriggerPointerLeave(event.clientX, event.clientY);
                  }}
                  onClick={() => {
                    if (!userId) {
                      closeMenu(false);
                      if (onRequireAuth) {
                        onRequireAuth();
                      } else {
                        notifyUser('Đăng nhập để tạo và quản lý danh sách phát cá nhân.');
                      }
                      return;
                    }
                    openSubmenuNow(false);
                  }}
                >
                  <ListPlus size={15} aria-hidden="true" />
                  <span>Thêm vào danh sách phát</span>
                  <ChevronRight size={14} className="sp-ctx-chevron" aria-hidden="true" />
                </button>
                {supportsPopover && submenuNode}
              </>
            )}

            {menuDetails.canShowFavorite && (
              <button
                type="button"
                className="sp-ctx-item"
                {...itemRoleProps}
                onMouseEnter={() => { if (submenuOpen) scheduleSubmenuClose(); }}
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
                onMouseEnter={() => { if (submenuOpen) scheduleSubmenuClose(); }}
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
                onMouseEnter={() => { if (submenuOpen) scheduleSubmenuClose(); }}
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

            {menuDetails.showNavSeparator && <hr className="sp-ctx-sep" />}

            {menuDetails.artistTarget && (
              <button
                type="button"
                className="sp-ctx-item"
                {...itemRoleProps}
                onMouseEnter={() => { if (submenuOpen) scheduleSubmenuClose(); }}
                onClick={() => {
                  const target = menuDetails.artistTarget!;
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
                onMouseEnter={() => { if (submenuOpen) scheduleSubmenuClose(); }}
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

            {menuDetails.showExternalSeparator && <hr className="sp-ctx-sep" />}

            {menuDetails.youtubeUrl && (
              <a
                href={menuDetails.youtubeUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="sp-ctx-item"
                {...itemRoleProps}
                onMouseEnter={() => { if (submenuOpen) scheduleSubmenuClose(); }}
                onClick={() => closeMenu(false)}
              >
                <ArrowUpRight size={15} aria-hidden="true" />
                <span>Mở trên YouTube</span>
              </a>
            )}

            {menuDetails.shareUrl && (
              <button
                type="button"
                className="sp-ctx-item"
                {...itemRoleProps}
                onMouseEnter={() => { if (submenuOpen) scheduleSubmenuClose(); }}
                onClick={() => {
                  const shareUrl = menuDetails.shareUrl!;
                  closeMenu(false);
                  void Promise.resolve(navigator.clipboard?.writeText?.(shareUrl)).catch(() => {});
                  notifyUser('Đã sao chép liên kết bài hát.');
                }}
              >
                <Link2 size={15} aria-hidden="true" />
                <span>Sao chép liên kết bài hát</span>
              </button>
            )}
          </div>
          {!supportsPopover && submenuNode}
        </>
      )}
    </div>
  );

  const effectiveDocked = embedded || isDocked;
  return effectiveDocked ? (
    <aside
      className="queue-panel queue-docked"
      id="playback-queue"
      aria-label="Hàng đợi"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          if (submenuOpen) {
            closeSubmenuOnly(true);
            return;
          }
          if (openMenu) {
            closeMenu(true);
            return;
          }
          (onBack ?? onClose)();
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
        if (submenuOpen) {
          closeSubmenuOnly(true);
          return;
        }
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
