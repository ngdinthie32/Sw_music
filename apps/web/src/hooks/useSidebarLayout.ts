import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { computeFloatingMenuCoords } from '../components/PlaylistArtwork';
import { normalizeMusicQuery } from '../data/openCatalog';
import type { UserPlaylist } from '../player/personalPlaylists';

export type DesktopPanelId = 'now-playing' | 'queue' | 'lyrics' | 'playlist-add' | 'jam';
export type RightPanelMode = 'none' | DesktopPanelId;
export type ClosingDesktopPanel = { id: DesktopPanelId; zIndex: number };

export type MobileSheetId = 'now-playing' | 'lyrics' | 'queue' | 'playlist-add' | 'jam';
export type ClosingMobileSheet = { id: MobileSheetId; zIndex: number };

export type SidebarMode = 'collapsed' | 'default' | 'expanded';
export type SidebarCategory = 'all' | 'playlists' | 'favorites' | 'local';
export type SidebarSortMode = 'recent' | 'alpha';

export type SidebarPlaylistMenuState = {
  playlist: UserPlaylist;
  anchorRect?: { left: number; right: number; top: number; bottom: number };
  point?: { x: number; y: number };
  triggerEl: HTMLButtonElement | null;
};

export const SIDEBAR_STORAGE_KEY = 'sw_sidebar_state_v1';
export const DEFAULT_SIDEBAR_WIDTH = 284;
export const MIN_SIDEBAR_WIDTH = 284;
export const MAX_SIDEBAR_WIDTH = 420;
export const SIDEBAR_COLLAPSE_SNAP_WIDTH = 230;

export const SIDEBAR_FILTER_CHIPS: ReadonlyArray<{ id: Exclude<SidebarCategory, 'all'>; label: string }> = [
  { id: 'playlists', label: 'Playlist' },
  { id: 'favorites', label: 'Yêu thích' },
  { id: 'local', label: 'Cục bộ' },
];

export const supportsPopover =
  typeof HTMLElement !== 'undefined'
  && Object.hasOwn(HTMLElement.prototype, 'popover')
  && !/jsdom|happy-dom/i.test(navigator.userAgent ?? '');

export function checkMobileViewport(): boolean {
  return (
    typeof window !== 'undefined'
    && ((typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 768px)').matches)
      || (window.innerWidth || 1024) <= 768)
  );
}

function readInitialSidebarPrefs(): { mode: SidebarMode; width: number } {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const raw = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { mode?: string; width?: number };
        const mode: SidebarMode =
          parsed.mode === 'collapsed' || parsed.mode === 'expanded' || parsed.mode === 'default'
            ? parsed.mode
            : 'default';
        const width =
          typeof parsed.width === 'number' && Number.isFinite(parsed.width)
            ? Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.round(parsed.width)))
            : DEFAULT_SIDEBAR_WIDTH;
        return { mode, width };
      }
    }
  } catch {
    // Ignore storage read errors
  }
  return { mode: 'default', width: DEFAULT_SIDEBAR_WIDTH };
}

export interface UseSidebarLayoutOptions {
  appRef: RefObject<HTMLDivElement | null>;
  pathname: string;
  search: string;
  isAuthScreen: boolean;
  paletteOpen: boolean;
  hasUser: boolean;
  onMobileViewportEnter?: () => void;
}

export function useSidebarLayout({
  appRef,
  pathname,
  search,
  isAuthScreen,
  paletteOpen,
  hasUser,
  onMobileViewportEnter,
}: UseSidebarLayoutOptions) {
  const onMobileViewportEnterRef = useRef(onMobileViewportEnter);
  onMobileViewportEnterRef.current = onMobileViewportEnter;

  // Desktop LIFO Right Panel stack
  const [desktopPanelStack, setDesktopPanelStack] = useState<DesktopPanelId[]>([]);
  const [closingDesktopPanels, setClosingDesktopPanels] = useState<ClosingDesktopPanel[]>([]);
  const [enteredDesktopPanels, setEnteredDesktopPanels] = useState<Partial<Record<DesktopPanelId, boolean>>>({});
  const desktopPanelStackRef = useRef<DesktopPanelId[]>(desktopPanelStack);
  desktopPanelStackRef.current = desktopPanelStack;
  const desktopCloseTimersRef = useRef<Partial<Record<DesktopPanelId, number>>>({});
  const [addPanelPlaylistId, setAddPanelPlaylistId] = useState<string | null>(null);

  // Desktop Left Sidebar mode & drag-resize state
  const [sidebarPrefs, setSidebarPrefs] = useState<{ mode: SidebarMode; width: number }>(readInitialSidebarPrefs);
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const sidebarModeRef = useRef<SidebarMode>(sidebarPrefs.mode);
  sidebarModeRef.current = sidebarPrefs.mode;
  const rightPanelModeRef = useRef<RightPanelMode>(desktopPanelStack[desktopPanelStack.length - 1] ?? 'none');
  rightPanelModeRef.current = desktopPanelStack[desktopPanelStack.length - 1] ?? 'none';

  // Mobile viewport & LIFO Layered Sheet stack
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(checkMobileViewport);
  const [mobileSheetStack, setMobileSheetStack] = useState<MobileSheetId[]>([]);
  const [closingMobileSheets, setClosingMobileSheets] = useState<ClosingMobileSheet[]>([]);
  const [enteredMobileSheets, setEnteredMobileSheets] = useState<Partial<Record<MobileSheetId, boolean>>>({});
  const mobileSheetStackRef = useRef<MobileSheetId[]>(mobileSheetStack);
  mobileSheetStackRef.current = mobileSheetStack;
  const sheetCloseTimersRef = useRef<Partial<Record<MobileSheetId, number>>>({});
  const mobileSurfaceRefs = useRef<Partial<Record<MobileSheetId, HTMLDivElement | null>>>({});
  const sheetDragRef = useRef<{
    sheetId: MobileSheetId;
    pointerId: number;
    startY: number;
    startTime: number;
    lastDy: number;
    dragged: boolean;
  } | null>(null);

  // Mobile Library drawer state
  const [mobileLibraryOpen, setMobileLibraryOpen] = useState(false);
  const [mobileGuestAuthPrompt, setMobileGuestAuthPrompt] = useState(false);
  const [mobileLibSearchOpen, setMobileLibSearchOpen] = useState(false);
  const [mobileLibQuery, setMobileLibQuery] = useState('');
  const [mobileLibView, setMobileLibView] = useState<'list' | 'grid'>('list');

  // Right panel shell drag-to-dismiss refs
  const rightPanelRef = useRef<HTMLElement>(null);
  const rpDragRef = useRef<{
    pointerId: number;
    startY: number;
    startTime: number;
    lastDy: number;
    dragged: boolean;
  } | null>(null);

  // Sidebar filters, guest popover, and playlist context menu state
  const [guestPopoverOpen, setGuestPopoverOpen] = useState(false);
  const [guestPopoverCoords, setGuestPopoverCoords] = useState<{ left: number; top: number }>({ left: 224, top: 240 });
  const sidebarAddBtnRef = useRef<HTMLButtonElement>(null);
  const guestPopoverRef = useRef<HTMLDivElement>(null);

  const [sidebarCategory, setSidebarCategory] = useState<SidebarCategory>('all');
  const [sidebarSortMode, setSidebarSortMode] = useState<SidebarSortMode>('recent');
  const [sidebarPlFilterOpen, setSidebarPlFilterOpen] = useState(false);
  const [sidebarPlFilter, setSidebarPlFilter] = useState('');
  const [sidebarMenu, setSidebarMenu] = useState<SidebarPlaylistMenuState | null>(null);
  const [sidebarMenuCoords, setSidebarMenuCoords] = useState<{ left: number; top: number }>({ left: 8, top: 8 });
  const sidebarMenuRef = useRef<HTMLDivElement>(null);

  // Derived states
  const isMobileSheetOpen = mobileSheetStack.includes('now-playing');
  const hasOpenMobileSheet = mobileSheetStack.length > 0;
  const effectiveDesktopStack = isAuthScreen ? [] : desktopPanelStack;
  const effectiveRightPanelMode: RightPanelMode = effectiveDesktopStack[effectiveDesktopStack.length - 1] ?? 'none';
  const canGoBackDesktopPanel = effectiveDesktopStack.length >= 2;
  const nowPlayingPanelOpen = effectiveRightPanelMode === 'now-playing';
  const queueOpen = effectiveRightPanelMode === 'queue' || mobileSheetStack.includes('queue');
  const showLyricsRail = effectiveRightPanelMode === 'lyrics' || mobileSheetStack.includes('lyrics');
  const isPlaylistAddOpen = effectiveRightPanelMode === 'playlist-add' || mobileSheetStack.includes('playlist-add');
  const jamPanelOpen = effectiveRightPanelMode === 'jam' || mobileSheetStack.includes('jam');

  // Mobile sheet stack operations
  const clearSheetCloseTimer = useCallback((id: MobileSheetId) => {
    const timer = sheetCloseTimersRef.current[id];
    if (timer !== undefined) {
      window.clearTimeout(timer);
      delete sheetCloseTimersRef.current[id];
    }
  }, []);

  useEffect(
    () => () => {
      (Object.keys(sheetCloseTimersRef.current) as MobileSheetId[]).forEach(clearSheetCloseTimer);
    },
    [clearSheetCloseTimer],
  );

  useEffect(() => {
    const pending = mobileSheetStack.filter((id) => !enteredMobileSheets[id]);
    if (pending.length === 0) return;
    let done = false;
    const markEntered = () => {
      if (done) return;
      done = true;
      setEnteredMobileSheets((prev) => {
        const next = { ...prev };
        for (const id of pending) next[id] = true;
        return next;
      });
    };
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(markEntered);
    });
    const timer = window.setTimeout(markEntered, 24);
    return () => {
      done = true;
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      window.clearTimeout(timer);
    };
  }, [enteredMobileSheets, mobileSheetStack]);

  const pushMobileSheet = useCallback(
    (id: MobileSheetId) => {
      clearSheetCloseTimer(id);
      const surface = mobileSurfaceRefs.current[id];
      if (surface) {
        surface.style.transition = '';
        surface.style.transform = '';
      }
      setClosingMobileSheets((prev) => {
        if (prev.some((item) => item.id === id)) {
          setEnteredMobileSheets((e) => ({ ...e, [id]: true }));
        }
        return prev.filter((item) => item.id !== id);
      });
      const nextStack = [...mobileSheetStackRef.current.filter((item) => item !== id), id];
      mobileSheetStackRef.current = nextStack;
      setMobileSheetStack(nextStack);
    },
    [clearSheetCloseTimer],
  );

  const popMobileSheet = useCallback(() => {
    const current = mobileSheetStackRef.current;
    if (current.length === 0) return;
    const topId = current[current.length - 1];
    const topZIndex = 200 + (current.length - 1) * 10;
    const nextStack = current.slice(0, -1);
    mobileSheetStackRef.current = nextStack;
    setMobileSheetStack(nextStack);
    clearSheetCloseTimer(topId);
    setClosingMobileSheets((prev) => [...prev.filter((item) => item.id !== topId), { id: topId, zIndex: topZIndex }]);
    sheetCloseTimersRef.current[topId] = window.setTimeout(() => {
      delete sheetCloseTimersRef.current[topId];
      setClosingMobileSheets((prev) => prev.filter((item) => item.id !== topId));
      setEnteredMobileSheets((prev) => {
        if (!prev[topId]) return prev;
        const next = { ...prev };
        delete next[topId];
        return next;
      });
    }, 230);
  }, [clearSheetCloseTimer]);

  const closeAllMobileSheets = useCallback(() => {
    (Object.keys(sheetCloseTimersRef.current) as MobileSheetId[]).forEach(clearSheetCloseTimer);
    mobileSheetStackRef.current = [];
    setMobileSheetStack([]);
    setClosingMobileSheets([]);
    setEnteredMobileSheets({});
  }, [clearSheetCloseTimer]);

  // Desktop panel stack operations
  const clearDesktopCloseTimer = useCallback((id: DesktopPanelId) => {
    const timer = desktopCloseTimersRef.current[id];
    if (timer !== undefined) {
      window.clearTimeout(timer);
      delete desktopCloseTimersRef.current[id];
    }
  }, []);

  useEffect(
    () => () => {
      (Object.keys(desktopCloseTimersRef.current) as DesktopPanelId[]).forEach(clearDesktopCloseTimer);
    },
    [clearDesktopCloseTimer],
  );

  useEffect(() => {
    const pending = desktopPanelStack.filter((id) => !enteredDesktopPanels[id]);
    if (pending.length === 0) return;
    let done = false;
    const markEntered = () => {
      if (done) return;
      done = true;
      setEnteredDesktopPanels((prev) => {
        const next = { ...prev };
        for (const id of pending) next[id] = true;
        return next;
      });
    };
    let raf2 = 0;
    const raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(markEntered);
    });
    const timer = window.setTimeout(markEntered, 24);
    return () => {
      done = true;
      window.cancelAnimationFrame(raf1);
      if (raf2) window.cancelAnimationFrame(raf2);
      window.clearTimeout(timer);
    };
  }, [desktopPanelStack, enteredDesktopPanels]);

  const pushDesktopPanel = useCallback(
    (id: DesktopPanelId) => {
      clearDesktopCloseTimer(id);
      setClosingDesktopPanels((prev) => {
        if (prev.some((item) => item.id === id)) {
          setEnteredDesktopPanels((e) => ({ ...e, [id]: true }));
        }
        return prev.filter((item) => item.id !== id);
      });
      const nextStack = [...desktopPanelStackRef.current.filter((item) => item !== id), id];
      desktopPanelStackRef.current = nextStack;
      setDesktopPanelStack(nextStack);
    },
    [clearDesktopCloseTimer],
  );

  const popDesktopPanel = useCallback(() => {
    const current = desktopPanelStackRef.current;
    if (current.length === 0) return;
    const topId = current[current.length - 1];
    const topZIndex = 10 + (current.length - 1) * 10;
    const nextStack = current.slice(0, -1);
    desktopPanelStackRef.current = nextStack;
    setDesktopPanelStack(nextStack);
    if (topId === 'lyrics' && document.activeElement?.closest('#desktop-lyrics')) {
      document.querySelector<HTMLButtonElement>('.player-lyrics-toggle')?.focus();
    } else if (topId === 'queue' && document.activeElement?.closest('#playback-queue')) {
      document.querySelector<HTMLButtonElement>('.player-queue-toggle')?.focus();
    } else if (topId === 'now-playing' && document.activeElement?.closest('#desktop-now-playing')) {
      document.querySelector<HTMLButtonElement>('.player-now-playing-toggle')?.focus();
    } else if (topId === 'jam' && document.activeElement?.closest('#sw-jam-panel')) {
      document.querySelector<HTMLButtonElement>('.player-jam-toggle')?.focus();
    }
    clearDesktopCloseTimer(topId);
    setClosingDesktopPanels((prev) => [...prev.filter((item) => item.id !== topId), { id: topId, zIndex: topZIndex }]);
    desktopCloseTimersRef.current[topId] = window.setTimeout(() => {
      delete desktopCloseTimersRef.current[topId];
      setClosingDesktopPanels((prev) => prev.filter((item) => item.id !== topId));
      setEnteredDesktopPanels((prev) => {
        if (!prev[topId]) return prev;
        const next = { ...prev };
        delete next[topId];
        return next;
      });
    }, 200);
  }, [clearDesktopCloseTimer]);

  const closeAllDesktopPanels = useCallback(() => {
    (Object.keys(desktopCloseTimersRef.current) as DesktopPanelId[]).forEach(clearDesktopCloseTimer);
    if (document.activeElement?.closest('#desktop-lyrics')) {
      document.querySelector<HTMLButtonElement>('.player-lyrics-toggle')?.focus();
    } else if (document.activeElement?.closest('#playback-queue')) {
      document.querySelector<HTMLButtonElement>('.player-queue-toggle')?.focus();
    } else if (document.activeElement?.closest('#desktop-now-playing')) {
      document.querySelector<HTMLButtonElement>('.player-now-playing-toggle')?.focus();
    } else if (document.activeElement?.closest('#sw-jam-panel')) {
      document.querySelector<HTMLButtonElement>('.player-jam-toggle')?.focus();
    }
    desktopPanelStackRef.current = [];
    setDesktopPanelStack([]);
    setClosingDesktopPanels([]);
    setEnteredDesktopPanels({});
  }, [clearDesktopCloseTimer]);

  const removeDesktopPanel = useCallback(
    (id: DesktopPanelId) => {
      clearDesktopCloseTimer(id);
      const nextStack = desktopPanelStackRef.current.filter((item) => item !== id);
      if (nextStack.length !== desktopPanelStackRef.current.length) {
        desktopPanelStackRef.current = nextStack;
        setDesktopPanelStack(nextStack);
      }
      setClosingDesktopPanels((prev) => prev.filter((item) => item.id !== id));
      setEnteredDesktopPanels((prev) => {
        if (!prev[id]) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
    },
    [clearDesktopCloseTimer],
  );

  // Sidebar persistence & drag-resize (>= 284px / < 230px collapse snap)
  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(sidebarPrefs));
    } catch {
      // Ignore storage write errors
    }
  }, [sidebarPrefs]);

  const toggleSidebarCollapse = useCallback(() => {
    setSidebarPrefs((prev) => ({
      ...prev,
      mode: prev.mode === 'collapsed' ? 'default' : 'collapsed',
    }));
  }, []);

  const toggleSidebarExpand = useCallback(() => {
    const nextMode: SidebarMode = sidebarModeRef.current === 'expanded' ? 'default' : 'expanded';
    setSidebarPrefs((prev) => ({ ...prev, mode: nextMode }));
    if (nextMode === 'expanded' && typeof window !== 'undefined' && (window.innerWidth || 1440) < 1600) {
      closeAllDesktopPanels();
    }
  }, [closeAllDesktopPanels]);

  const handleSidebarResizeStart = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const resizerEl = event.currentTarget;
      try {
        resizerEl.setPointerCapture(event.pointerId);
      } catch {}
      appRef.current?.setAttribute('data-resizing', 'true');
      setIsResizingSidebar(true);

      let draftWidth = sidebarPrefs.width;
      let draftCollapsed = sidebarModeRef.current === 'collapsed';
      let rafId = 0;
      let pendingX: number | null = null;

      const applyResize = () => {
        rafId = 0;
        if (pendingX === null) return;
        const clientX = pendingX;
        pendingX = null;
        if (clientX < SIDEBAR_COLLAPSE_SNAP_WIDTH) {
          if (!draftCollapsed) {
            draftCollapsed = true;
            appRef.current?.setAttribute('data-sidebar-mode', 'collapsed');
          }
          return;
        }
        if (draftCollapsed) {
          draftCollapsed = false;
          appRef.current?.setAttribute('data-sidebar-mode', 'default');
        }
        draftWidth = Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.round(clientX)));
        appRef.current?.style.setProperty('--sidebar-w', `${draftWidth}px`);
      };

      const onPointerMove = (moveEvent: PointerEvent) => {
        pendingX = moveEvent.clientX;
        if (!rafId) {
          rafId = window.requestAnimationFrame(applyResize);
        }
      };

      const onPointerUp = () => {
        if (rafId) {
          window.cancelAnimationFrame(rafId);
          applyResize();
        }
        appRef.current?.removeAttribute('data-resizing');
        setIsResizingSidebar(false);
        setSidebarPrefs((prev) => ({
          mode: draftCollapsed ? 'collapsed' : 'default',
          width: draftCollapsed ? prev.width : draftWidth,
        }));
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerUp);
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
    },
    [appRef, sidebarPrefs.width],
  );

  const handleSidebarResizeReset = useCallback(() => {
    setSidebarPrefs({ mode: 'default', width: DEFAULT_SIDEBAR_WIDTH });
  }, []);

  // Unified right panel navigation
  const closeRightPanel = useCallback(() => {
    if (mobileSheetStackRef.current.length > 0 && (isMobileViewport || checkMobileViewport())) {
      popMobileSheet();
      return;
    }
    closeAllDesktopPanels();
  }, [closeAllDesktopPanels, isMobileViewport, popMobileSheet]);

  const toggleRightPanel = useCallback(
    (mode: DesktopPanelId) => {
      if (isMobileViewport || checkMobileViewport()) {
        const current = mobileSheetStackRef.current;
        if (current[current.length - 1] === mode) {
          popMobileSheet();
        } else {
          pushMobileSheet(mode);
        }
        return;
      }
      const current = desktopPanelStackRef.current;
      const isTop = current[current.length - 1] === mode;
      if (
        !isTop
        && typeof window !== 'undefined'
        && (window.innerWidth || 1440) < 1600
        && sidebarModeRef.current === 'expanded'
      ) {
        setSidebarPrefs((prev) => (prev.mode === 'expanded' ? { ...prev, mode: 'default' } : prev));
      }
      if (isTop) {
        popDesktopPanel();
      } else {
        pushDesktopPanel(mode);
      }
    },
    [isMobileViewport, popDesktopPanel, popMobileSheet, pushDesktopPanel, pushMobileSheet],
  );

  const handleToggleAddPanel = useCallback(
    (playlistId?: string) => {
      if (playlistId) setAddPanelPlaylistId(playlistId);
      toggleRightPanel('playlist-add');
    },
    [toggleRightPanel],
  );

  const handleActivePlaylistChange = useCallback(
    (playlistId: string | null) => {
      setAddPanelPlaylistId(playlistId);
      if (!playlistId) {
        removeDesktopPanel('playlist-add');
      }
    },
    [removeDesktopPanel],
  );

  const handlePlaylistDeleted = useCallback(() => {
    removeDesktopPanel('playlist-add');
  }, [removeDesktopPanel]);

  // Route & Escape synchronization
  useEffect(() => {
    setMobileLibraryOpen(false);
    setMobileGuestAuthPrompt(false);
  }, [pathname, search]);

  useEffect(() => {
    if (!pathname.startsWith('/playlists')) {
      removeDesktopPanel('playlist-add');
      const filtered = mobileSheetStackRef.current.filter((id) => id !== 'playlist-add');
      if (filtered.length !== mobileSheetStackRef.current.length) {
        mobileSheetStackRef.current = filtered;
        setMobileSheetStack(filtered);
      }
    }
    if (isAuthScreen) {
      closeAllMobileSheets();
      closeAllDesktopPanels();
    }
  }, [closeAllDesktopPanels, closeAllMobileSheets, isAuthScreen, pathname, removeDesktopPanel]);

  useEffect(() => {
    if (effectiveDesktopStack.length === 0 && mobileSheetStack.length === 0) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || paletteOpen) return;
      const activeEl = document.activeElement;
      if (activeEl?.closest('.pl-edit-card, .pl-hero-edit-form')) return;
      if (
        document.querySelector(
          '.pl-edit-backdrop, .sheet-action-backdrop, .sp-ctx-menu, .sp-ctx-submenu, .trm-popover, .jam-more-popover, dialog[open]',
        )
      ) {
        return;
      }
      event.preventDefault();
      if (mobileSheetStackRef.current.length > 0) {
        popMobileSheet();
      } else if (desktopPanelStackRef.current.length > 0) {
        popDesktopPanel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [effectiveDesktopStack.length, mobileSheetStack.length, paletteOpen, popDesktopPanel, popMobileSheet]);

  useEffect(() => {
    const media = window.matchMedia('(max-width: 768px)');
    const syncViewport = () => {
      const nextMobile = checkMobileViewport();
      setIsMobileViewport(nextMobile);
      if (nextMobile) {
        onMobileViewportEnterRef.current?.();
      } else {
        closeAllMobileSheets();
        setMobileLibraryOpen(false);
      }
    };
    media.addEventListener('change', syncViewport);
    window.addEventListener('resize', syncViewport);
    return () => {
      media.removeEventListener('change', syncViewport);
      window.removeEventListener('resize', syncViewport);
    };
  }, [closeAllMobileSheets]);

  useEffect(() => {
    if (!mobileLibraryOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMobileLibraryOpen(false);
        setMobileGuestAuthPrompt(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileLibraryOpen]);

  // Guest auth popover & Sidebar playlist context menu
  useEffect(() => {
    if (hasUser) setGuestPopoverOpen(false);
  }, [hasUser]);

  const closeGuestPopover = useCallback((restoreFocus = false) => {
    if (supportsPopover && guestPopoverRef.current?.matches(':popover-open')) {
      try {
        guestPopoverRef.current.hidePopover();
      } catch {}
    }
    setGuestPopoverOpen(false);
    if (restoreFocus && sidebarAddBtnRef.current?.isConnected) {
      queueMicrotask(() => sidebarAddBtnRef.current?.focus({ preventScroll: true }));
    }
  }, []);

  useLayoutEffect(() => {
    if (!guestPopoverOpen || hasUser) return;
    const popEl = guestPopoverRef.current;
    const btnEl = sidebarAddBtnRef.current;
    if (!popEl || !btnEl) return;
    if (supportsPopover && !popEl.matches(':popover-open')) {
      try {
        (popEl as unknown as { showPopover(opts?: { source?: Element }): void }).showPopover({ source: btnEl });
      } catch {
        try {
          popEl.showPopover();
        } catch {}
      }
    }
    const btnRect = btnEl.getBoundingClientRect();
    const popRect = popEl.getBoundingClientRect();
    const popW = popRect.width > 0 ? popRect.width : 276;
    const popH = popRect.height > 0 ? popRect.height : 150;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const pad = 8;
    let left = btnRect.right + 10;
    if (left + popW > vw - pad) left = Math.max(pad, vw - popW - pad);
    const top = Math.max(pad, Math.min(btnRect.top - 8, Math.max(pad, vh - popH - pad)));
    setGuestPopoverCoords({ left, top });
  }, [guestPopoverOpen, hasUser]);

  useEffect(() => {
    if (!guestPopoverOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (guestPopoverRef.current?.contains(target)) return;
      if (sidebarAddBtnRef.current?.contains(target)) return;
      closeGuestPopover(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeGuestPopover(true);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [closeGuestPopover, guestPopoverOpen]);

  const closeSidebarMenu = useCallback(
    (restoreFocus = false) => {
      const triggerEl = sidebarMenu?.triggerEl;
      if (supportsPopover && sidebarMenuRef.current?.matches(':popover-open')) {
        try {
          sidebarMenuRef.current.hidePopover();
        } catch {}
      }
      setSidebarMenu(null);
      if (restoreFocus && triggerEl && triggerEl.isConnected) {
        queueMicrotask(() => triggerEl.focus({ preventScroll: true }));
      }
    },
    [sidebarMenu?.triggerEl],
  );

  useLayoutEffect(() => {
    if (!sidebarMenu) return;
    const el = sidebarMenuRef.current;
    if (!el) return;
    if (supportsPopover && !el.matches(':popover-open')) {
      try {
        el.showPopover();
      } catch {}
    }
    setSidebarMenuCoords(computeFloatingMenuCoords(el, sidebarMenu, 224, 190));
  }, [sidebarMenu]);

  useEffect(() => {
    if (!sidebarMenu) return;
    const el = sidebarMenuRef.current;
    if (el && !el.contains(document.activeElement)) {
      el.querySelector<HTMLElement>('button:not(:disabled)')?.focus({ preventScroll: true });
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (sidebarMenuRef.current?.contains(target)) return;
      if (sidebarMenu.triggerEl?.contains(target)) return;
      closeSidebarMenu(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      closeSidebarMenu(true);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [closeSidebarMenu, sidebarMenu]);

  const openSidebarMenuFromButton = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>, pl: UserPlaylist) => {
      event.preventDefault();
      event.stopPropagation();
      if (sidebarMenu?.playlist.id === pl.id) {
        closeSidebarMenu(false);
        return;
      }
      const rect = event.currentTarget.getBoundingClientRect();
      setSidebarMenu({
        playlist: pl,
        anchorRect: { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom },
        triggerEl: event.currentTarget,
      });
    },
    [closeSidebarMenu, sidebarMenu?.playlist.id],
  );

  const openSidebarMenuAtPoint = useCallback((event: ReactMouseEvent<HTMLLIElement>, pl: UserPlaylist) => {
    event.preventDefault();
    event.stopPropagation();
    const triggerEl = event.currentTarget.querySelector<HTMLButtonElement>('.sidebar-pl-more');
    setSidebarMenu({
      playlist: pl,
      point: { x: event.clientX, y: event.clientY },
      triggerEl,
    });
  }, []);

  const handleSidebarMenuKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeSidebarMenu(true);
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      const items = [...(sidebarMenuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
      if (!items.length) return;
      const idx = items.indexOf(document.activeElement as HTMLButtonElement);
      const nextIdx =
        event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? items.length - 1
            : idx < 0
              ? 0
              : (idx + (event.key === 'ArrowUp' ? -1 : 1) + items.length) % items.length;
      event.preventDefault();
      event.stopPropagation();
      items[nextIdx]?.focus({ preventScroll: true });
    },
    [closeSidebarMenu],
  );

  const matchesSidebarQuery = useCallback(
    (label: string) => {
      if (!sidebarPlFilterOpen || !sidebarPlFilter.trim()) return true;
      const normTerm = normalizeMusicQuery(sidebarPlFilter);
      const rawTerm = sidebarPlFilter.trim().toLocaleLowerCase('vi');
      return normTerm
        ? normalizeMusicQuery(label).includes(normTerm)
        : label.toLocaleLowerCase('vi').includes(rawTerm);
    },
    [sidebarPlFilter, sidebarPlFilterOpen],
  );

  const matchesMobileQuery = useCallback(
    (label: string) => {
      if (!mobileLibSearchOpen || !mobileLibQuery.trim()) return true;
      const normTerm = normalizeMusicQuery(mobileLibQuery);
      const rawTerm = mobileLibQuery.trim().toLocaleLowerCase('vi');
      return normTerm
        ? normalizeMusicQuery(label).includes(normTerm)
        : label.toLocaleLowerCase('vi').includes(rawTerm);
    },
    [mobileLibQuery, mobileLibSearchOpen],
  );

  // Drag-handle pointer handlers for Right Panel shell and Mobile Sheet surfaces
  const handleRightPanelHandlePointerDown = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    if (!event.isPrimary || rpDragRef.current) return;
    const shell = rightPanelRef.current;
    if (!shell) return;
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {}
    shell.style.transition = 'none';
    rpDragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startTime: performance.now(),
      lastDy: 0,
      dragged: false,
    };
  }, []);

  const handleRightPanelHandlePointerMove = useCallback((event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = rpDragRef.current;
    const shell = rightPanelRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !shell) return;
    const rawDy = event.clientY - drag.startY;
    const dy = rawDy < 0 ? rawDy * 0.2 : rawDy;
    if (Math.abs(rawDy) > 6) drag.dragged = true;
    drag.lastDy = Math.max(0, dy);
    shell.style.transform = `translateY(${dy}px)`;
  }, []);

  const handleRightPanelHandlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const drag = rpDragRef.current;
      const shell = rightPanelRef.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      rpDragRef.current = null;
      if (shell) {
        shell.style.transition = '';
        shell.style.transform = '';
      }
      const elapsed = Math.max(1, performance.now() - drag.startTime);
      const velocity = drag.lastDy / elapsed;
      if (!drag.dragged || drag.lastDy >= 72 || (drag.lastDy > 16 && velocity > 0.11)) {
        closeRightPanel();
      }
    },
    [closeRightPanel],
  );

  const handleRightPanelHandlePointerCancel = useCallback(() => {
    rpDragRef.current = null;
    if (rightPanelRef.current) {
      rightPanelRef.current.style.transition = '';
      rightPanelRef.current.style.transform = '';
    }
  }, []);

  const handleRightPanelHandleClick = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>) => {
      if (event.detail === 0) closeRightPanel();
    },
    [closeRightPanel],
  );

  const bindMobileSheetSurface = useCallback((id: MobileSheetId, el: HTMLDivElement | null) => {
    if (el) mobileSurfaceRefs.current[id] = el;
    else delete mobileSurfaceRefs.current[id];
  }, []);

  const handleMobileSheetHandlePointerDown = useCallback(
    (
      event: ReactPointerEvent<HTMLButtonElement>,
      sheet: { id: MobileSheetId; state: 'open' | 'closing'; depth: number },
    ) => {
      if (!event.isPrimary || sheetDragRef.current || sheet.state !== 'open' || sheet.depth !== 0) return;
      const surface = mobileSurfaceRefs.current[sheet.id];
      if (!surface) return;
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {}
      surface.style.transition = 'none';
      sheetDragRef.current = {
        sheetId: sheet.id,
        pointerId: event.pointerId,
        startY: event.clientY,
        startTime: performance.now(),
        lastDy: 0,
        dragged: false,
      };
    },
    [],
  );

  const handleMobileSheetHandlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>, sheetId: MobileSheetId) => {
      const drag = sheetDragRef.current;
      const surface = mobileSurfaceRefs.current[sheetId];
      if (!drag || drag.pointerId !== event.pointerId || drag.sheetId !== sheetId || !surface) return;
      const rawDy = event.clientY - drag.startY;
      const dy = rawDy < 0 ? rawDy * 0.2 : rawDy;
      if (Math.abs(rawDy) > 6) drag.dragged = true;
      drag.lastDy = Math.max(0, dy);
      surface.style.transform = `translate3d(0, ${dy}px, 0)`;
    },
    [],
  );

  const handleMobileSheetHandlePointerUp = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>, sheetId: MobileSheetId) => {
      const drag = sheetDragRef.current;
      if (!drag || drag.pointerId !== event.pointerId || drag.sheetId !== sheetId) return;
      sheetDragRef.current = null;
      const surface = mobileSurfaceRefs.current[sheetId];
      const elapsed = Math.max(1, performance.now() - drag.startTime);
      const velocity = drag.lastDy / elapsed;
      const shouldDismiss = !drag.dragged || drag.lastDy > 90 || (drag.lastDy > 24 && velocity > 0.35);
      if (surface) {
        surface.style.transition = '';
        surface.style.transform = shouldDismiss ? 'translate3d(0, 100%, 0)' : '';
      }
      if (shouldDismiss) popMobileSheet();
    },
    [popMobileSheet],
  );

  const handleMobileSheetHandlePointerCancel = useCallback((sheetId: MobileSheetId) => {
    const drag = sheetDragRef.current;
    if (!drag || drag.sheetId !== sheetId) return;
    sheetDragRef.current = null;
    const surface = mobileSurfaceRefs.current[sheetId];
    if (surface) {
      surface.style.transition = '';
      surface.style.transform = '';
    }
  }, []);

  const handleMobileSheetHandleClick = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>, sheet: { state: 'open' | 'closing'; depth: number }) => {
      if (event.detail === 0 && sheet.state === 'open' && sheet.depth === 0) popMobileSheet();
    },
    [popMobileSheet],
  );

  return {
    sidebarPrefs,
    setSidebarPrefs,
    isResizingSidebar,
    toggleSidebarCollapse,
    toggleSidebarExpand,
    handleSidebarResizeStart,
    handleSidebarResizeReset,
    desktopPanelStack,
    closingDesktopPanels,
    enteredDesktopPanels,
    effectiveDesktopStack,
    effectiveRightPanelMode,
    canGoBackDesktopPanel,
    nowPlayingPanelOpen,
    queueOpen,
    showLyricsRail,
    isPlaylistAddOpen,
    jamPanelOpen,
    pushDesktopPanel,
    popDesktopPanel,
    closeAllDesktopPanels,
    removeDesktopPanel,
    isMobileViewport,
    mobileSheetStack,
    closingMobileSheets,
    enteredMobileSheets,
    isMobileSheetOpen,
    hasOpenMobileSheet,
    pushMobileSheet,
    popMobileSheet,
    closeAllMobileSheets,
    closeRightPanel,
    toggleRightPanel,
    addPanelPlaylistId,
    setAddPanelPlaylistId,
    handleToggleAddPanel,
    handleActivePlaylistChange,
    handlePlaylistDeleted,
    mobileLibraryOpen,
    setMobileLibraryOpen,
    mobileGuestAuthPrompt,
    setMobileGuestAuthPrompt,
    mobileLibSearchOpen,
    setMobileLibSearchOpen,
    mobileLibQuery,
    setMobileLibQuery,
    mobileLibView,
    setMobileLibView,
    sidebarCategory,
    setSidebarCategory,
    sidebarSortMode,
    setSidebarSortMode,
    sidebarPlFilterOpen,
    setSidebarPlFilterOpen,
    sidebarPlFilter,
    setSidebarPlFilter,
    guestPopoverOpen,
    setGuestPopoverOpen,
    guestPopoverCoords,
    sidebarAddBtnRef,
    guestPopoverRef,
    closeGuestPopover,
    sidebarMenu,
    setSidebarMenu,
    sidebarMenuCoords,
    sidebarMenuRef,
    closeSidebarMenu,
    openSidebarMenuFromButton,
    openSidebarMenuAtPoint,
    handleSidebarMenuKeyDown,
    matchesSidebarQuery,
    matchesMobileQuery,
    rightPanelRef,
    handleRightPanelHandlePointerDown,
    handleRightPanelHandlePointerMove,
    handleRightPanelHandlePointerUp,
    handleRightPanelHandlePointerCancel,
    handleRightPanelHandleClick,
    bindMobileSheetSurface,
    handleMobileSheetHandlePointerDown,
    handleMobileSheetHandlePointerMove,
    handleMobileSheetHandlePointerUp,
    handleMobileSheetHandlePointerCancel,
    handleMobileSheetHandleClick,
  };
}
