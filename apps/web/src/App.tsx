import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpDown,
  AudioLines,
  CheckCircle,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Heart,
  Home,
  LayoutGrid,
  Library,
  List,
  ListFilter,
  ListMusic,
  ListPlus,
  ListStart,
  Maximize2,
  Mic2,
  Minimize2,
  MoreHorizontal,
  Music,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Pin,
  Play,
  Plus,
  Radio,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { PlaybackContext, Track } from '@swmusic/contracts';
import { useAccountState } from './account/useAccountState';
import { useTelemetryConsent } from './analytics/useTelemetryConsent';
import { AddToPlaylistPanel } from './components/AddToPlaylistPanel';
import { AttributionBadge } from './components/AttributionBadge';
import { CommandPaletteSearch } from './components/CommandPaletteSearch';
import { DiscoveryView } from './components/DiscoveryView';
import { EqualizerBars } from './components/EqualizerBars';
import { NowPlayingPanel } from './components/NowPlayingPanel';
import { NowPlayingSheet } from './components/NowPlayingSheet';
import {
  AlbumsGridSkeleton,
  AuthRouteSkeleton,
  DetailHeroTracksSkeleton,
  SearchSkeleton,
  SidebarLibrarySkeleton,
  TopbarAccountSkeleton,
} from './components/PageSkeletons';
import { PlayerBar } from './components/PlayerBar';
import { PlaylistCoverArtwork } from './components/PlaylistArtwork';
import { QueuePanel } from './components/QueuePanel';
import { SyncedLyricsView } from './components/SyncedLyricsView';
import { TopbarSearch } from './components/TopbarSearch';
import {
  RECENT_SEARCH_KEY,
  readRichRecentSearches,
  setUnifiedSearchAuthenticated,
  upsertRichRecentSearch,
  type RichRecentSearch,
} from './components/useUnifiedSearch';
import {
  preloadYouTubeIframeApi,
  YouTubeEmbedPlayer,
  type YouTubeControls,
} from './components/YouTubeEmbedPlayer';
import type { ToastInput } from './components/YouTubePlaylistsPage';
import { CURATED_ALBUMS } from './data/curatedAlbums';
import { useDeepLinkSync } from './hooks/useDeepLinkSync';
import { useLiveJamSession } from './hooks/useLiveJamSession';
import { licensedAudio, usePlaybackQueue, youtubeAutoplayPool } from './hooks/usePlaybackQueue';
import {
  checkMobileViewport,
  SIDEBAR_FILTER_CHIPS,
  supportsPopover,
  useSidebarLayout,
} from './hooks/useSidebarLayout';
import { buildArtistProfilePath, getPrimaryArtistHref } from './player/artistDirectory';
import { licensedAudioContext } from './player/audioRadio';
import { player } from './player/engine';
import { clearMediaSession, syncMediaSession } from './player/mediaSession';
import { lyricsStore } from './player/lyricsStore';
import { useMvAutoSkip } from './player/mvSkipStore';
import { getPlaybackProfile, usePlaybackProfile } from './config/playbackProfile';
import {
  createInstantPersonalPlaylist,
  deletePersonalPlaylist,
  playlistItemToTrack,
  readPersonalPlaylists,
  restorePersonalPlaylist,
  subscribePersonalPlaylists,
  type UserPlaylist,
} from './player/personalPlaylists';
import { clearInteractionSignals } from './player/personalRecommender';
import { playbackProgressStore } from './player/playbackProgressStore';
import type { PendingSeekLock } from './player/shareLinks';
import {
  resolveOfficialYouTubeId,
  toYouTubeTrack,
  youtubeTrackSelection,
  type YouTubeVideo,
} from './player/trackSources';

const AuthPage = lazy(() => import('./components/AuthPage').then((m) => ({ default: m.AuthPage })));
const AccountPage = lazy(() => import('./components/AccountPage').then((m) => ({ default: m.AccountPage })));
const DemoFavoritesImport = lazy(() =>
  import('./components/DemoFavoritesImport').then((m) => ({ default: m.DemoFavoritesImport })),
);
const LocalLibraryPage = lazy(() =>
  import('./components/LocalLibraryPage').then((m) => ({ default: m.LocalLibraryPage })),
);
const FavoritesPage = lazy(() => import('./components/FavoritesPage').then((m) => ({ default: m.FavoritesPage })));
const AnalyticsStudioView = lazy(() =>
  import('./components/AnalyticsStudioView').then((m) => ({ default: m.AnalyticsStudioView })),
);
const AlbumDetailView = lazy(() =>
  import('./components/AlbumDetailView').then((m) => ({ default: m.AlbumDetailView })),
);
const AlbumsPage = lazy(() => import('./components/AlbumsPage').then((m) => ({ default: m.AlbumsPage })));
const YouTubePlaylistsPage = lazy(() =>
  import('./components/YouTubePlaylistsPage').then((m) => ({ default: m.YouTubePlaylistsPage })),
);
const SearchResultsPage = lazy(() =>
  import('./components/SearchResultsPage').then((m) => ({ default: m.SearchResultsPage })),
);
const SettingsPage = lazy(() => import('./components/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const ArtistPage = lazy(() => import('./components/ArtistPage').then((m) => ({ default: m.ArtistPage })));
const CinemaStage = lazy(() => import('./components/CinemaStage').then((m) => ({ default: m.CinemaStage })));
const DocumentPipPlayer = lazy(() =>
  import('./components/DocumentPipPlayer').then((m) => ({ default: m.DocumentPipPlayer })),
);
const JamPanel = lazy(() => import('./components/JamPanel').then((m) => ({ default: m.JamPanel })));
const ShareStudioModal = lazy(() =>
  import('./components/ShareStudioModal').then((m) => ({ default: m.ShareStudioModal })),
);
const KaraokeStudioView = lazy(() =>
  import('./components/KaraokeStudioView').then((m) => ({ default: m.KaraokeStudioView })),
);

type ToastNoticeState = {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs: number;
};

const supportEmail = import.meta.env.VITE_SUPPORT_EMAIL?.trim();
const supportLink =
  supportEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail) ? `mailto:${supportEmail}` : undefined;

export { toYouTubeTrack };

export default function App() {
  const location = useLocation();
  const { pathname, search } = location;
  const navigate = useNavigate();
  const appRef = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLElement>(null);
  const isAuthScreen = pathname === '/login' || pathname === '/register';

  // Search & Command Palette state
  const [query, setQuery] = useState('');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [recentSearches, setRecentSearches] = useState<RichRecentSearch[]>(readRichRecentSearches);
  const recentSearchTerms = useMemo(() => recentSearches.map((entry) => entry.query), [recentSearches]);
  const urlSearchQuery = useMemo(
    () => (pathname === '/search' ? new URLSearchParams(search).get('q') ?? '' : ''),
    [pathname, search],
  );

  // Account, Telemetry & Toast state
  const account = useAccountState();
  const { user, favorites } = account;
  const currentOwnerId = user?.id ?? null;
  const isAuthenticated = Boolean(user);
  const playbackProfile = usePlaybackProfile();
  setUnifiedSearchAuthenticated(isAuthenticated, false);
  lyricsStore.setAuthenticated(isAuthenticated, false);
  useEffect(() => {
    setUnifiedSearchAuthenticated(isAuthenticated, true);
    lyricsStore.setAuthenticated(isAuthenticated, true);
  }, [isAuthenticated]);
  const goToLoginRef = useRef<() => void>(() => {});
  const telemetry = useTelemetryConsent(user?.id);
  const [toastNotice, setToastNotice] = useState<ToastNoticeState | null>(null);
  const [toastPaused, setToastPaused] = useState(false);
  const toastSeqRef = useRef(0);
  const showToastRef = useRef<(notice: ToastInput) => void>(() => {});

  const showToast = useCallback((notice: ToastInput) => {
    const id = ++toastSeqRef.current;
    setToastPaused(false);
    if (typeof notice === 'string') {
      setToastNotice({ id, message: notice, durationMs: 3500 });
    } else {
      setToastNotice({
        id,
        message: notice.message,
        actionLabel: notice.actionLabel,
        onAction: notice.onAction,
        durationMs: notice.durationMs ?? 3500,
      });
    }
  }, []);
  showToastRef.current = showToast;

  useEffect(() => {
    if (!toastNotice || toastPaused) return;
    const timeout = setTimeout(() => setToastNotice(null), toastNotice.durationMs);
    return () => clearTimeout(timeout);
  }, [toastNotice, toastPaused]);

  // Shared cross-hook coordination refs (prevent stale closures & effect loops)
  const youtubeControls = useRef<YouTubeControls | null>(null);
  const isJamListenerRef = useRef<boolean>(false);
  const jamSyncDispatchingRef = useRef<boolean>(false);
  const pendingSeekRef = useRef<PendingSeekLock | null>(null);

  // Secondary stage & modal state (Cinema Stage, Document PiP, Share Studio)
  const [extendedPlayer, setExtendedPlayer] = useState(false);
  const [cinemaOpen, setCinemaOpen] = useState(false);
  const cinemaOpenPathnameRef = useRef<string>(pathname);
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const pipWindowRef = useRef<Window | null>(null);
  pipWindowRef.current = pipWindow;
  const supportsDocumentPip = typeof window !== 'undefined' && 'documentPictureInPicture' in window;
  const [shareStudioOpen, setShareStudioOpen] = useState(false);
  const [shareStudioTrack, setShareStudioTrack] = useState<Track | null>(null);

  const handleMobileViewportEnter = useCallback(() => {
    setCinemaOpen(false);
    const existingPip = pipWindowRef.current;
    if (existingPip && !existingPip.closed) {
      existingPip.close();
    }
    pipWindowRef.current = null;
    setPipWindow(null);
  }, []);

  // Unified volume state
  const [volume, setVolume] = useState<number>(() => {
    try {
      const stored = localStorage.getItem('swmusic.volume');
      if (stored !== null) {
        const v = parseFloat(stored);
        if (Number.isFinite(v)) return Math.max(0, Math.min(1, v));
      }
    } catch {}
    return 1;
  });
  const [muted, setMuted] = useState<boolean>(() => {
    try {
      return localStorage.getItem('swmusic.muted') === 'true';
    } catch {}
    return false;
  });
  const audibleVolume = muted ? 0 : volume;

  const handleVolumeChange = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(v) ? v : 1));
    setVolume(clamped);
    const isMute = clamped === 0;
    setMuted(isMute);
    try {
      localStorage.setItem('swmusic.volume', String(clamped));
      localStorage.setItem('swmusic.muted', String(isMute));
    } catch {}
    const audible = isMute ? 0 : clamped;
    player.volume(audible);
    youtubeControls.current?.volume(audible);
  }, []);

  const handleToggleMute = useCallback(() => {
    if (muted) {
      const restored = volume || 0.5;
      setVolume(restored);
      setMuted(false);
      try {
        localStorage.setItem('swmusic.volume', String(restored));
        localStorage.setItem('swmusic.muted', 'false');
      } catch {}
      player.volume(restored);
      youtubeControls.current?.volume(restored);
    } else {
      setMuted(true);
      try {
        localStorage.setItem('swmusic.muted', 'true');
      } catch {}
      player.volume(0);
      youtubeControls.current?.volume(0);
    }
  }, [muted, volume]);

  // 1. Sidebar, Desktop LIFO Right Panel & Mobile LIFO Layered Sheet Stack Hook
  const {
    sidebarPrefs,
    isResizingSidebar,
    toggleSidebarCollapse,
    toggleSidebarExpand,
    handleSidebarResizeStart,
    handleSidebarResizeReset,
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
    hasOpenMobileSheet,
    pushMobileSheet,
    popMobileSheet,
    closeAllMobileSheets,
    closeRightPanel,
    toggleRightPanel,
    addPanelPlaylistId,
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
  } = useSidebarLayout({
    appRef,
    pathname,
    search,
    isAuthScreen,
    paletteOpen,
    hasUser: Boolean(user),
    onMobileViewportEnter: handleMobileViewportEnter,
  });

  // 2. Playback & 50-Track Sliding Queue Hook
  const {
    playerState,
    repeat,
    youtubeShuffle,
    youtubeSelection,
    setYoutubeSelection,
    youtubeSelectionRef,
    youtubePlayback,
    setYoutubePlayback,
    youtubePlaybackRef,
    youtubeQueueStateRef,
    youtubeSeenHistoryRef,
    youtubeUnavailableIdsRef,
    queueState,
    updateQueue,
    recentPlayed,
    localTracks,
    localLibraryLoading,
    localLibraryError,
    replaceLocalTracks,
    removeLibraryTrackFromQueue,
    audioById,
    libraryTracksList,
    radioPool,
    allSearchableTracks,
    resolveAudio,
    enrichTrackMeta,
    enrichedFavorites,
    activeTrack,
    currentTrack,
    activePlaying,
    activeSeek,
    activeUpcoming,
    hasNext,
    hasPrevious,
    openYouTube,
    closeYouTube,
    updateYouTubePlayback,
    insertManualYouTubeVideo,
    playTrack,
    playTrackRef,
    playNextInQueue,
    appendToEndOfQueue,
    appendToQueue,
    playRadio,
    removeQueuedTrack,
    reorderQueuedTrack,
    handleQueuePlay,
    handleQueuePlayRecent,
    toggleShuffle,
    handleCycleRepeat,
    handleNext,
    handlePrev,
    togglePlayback,
    handleYouTubeEnded,
    handleMvOutroAdvance,
    handlePlayAlbum,
    handlePlayAlbumTrack,
    handlePlayArtistTracks,
    handlePlayPlaylistTracks,
    handleAddPlaylistToQueue,
  } = usePlaybackQueue({
    userId: currentOwnerId,
    sessionLoading: account.sessionLoading,
    onRequirePlaybackAuth: () => goToLoginRef.current(),
    favorites,
    audibleVolume,
    youtubeControlsRef: youtubeControls,
    isJamListenerRef,
    jamSyncDispatchingRef,
    pendingSeekRef,
    showToast,
    showToastRef,
  });

  // 3. SW Live Jam Session Hook
  const {
    jamSession,
    jamRoom,
    jamAudioUnlocked,
    jamBusy,
    jamError,
    jamReactions,
    pendingJamInviteCode,
    jamRequestCooldownUntilMs,
    isJamHost,
    isJamListener,
    hostHasLocalTrackWarning,
    defaultJamDisplayName,
    resetJamState,
    handleCreateJamRoom,
    handleJoinJamRoom,
    handleLeaveJamRoom,
    handleUnlockJamAudio,
    handleResyncJamListener,
    handleContributeJamTrack,
    handleModerateJamRequest,
    handleWithdrawJamRequest,
    handleJamPlayUpcomingAt,
    handleJamMoveUpcomingToNext,
    handleJamRemoveUpcomingAt,
    handleKickJamMember,
    handleSendJamReaction,
  } = useLiveJamSession({
    user,
    sessionLoading: account.sessionLoading,
    onRequireAuth: () => goToLoginRef.current(),
    activeTrack,
    activePlaying,
    activeSeek,
    activeUpcoming,
    playerState,
    youtubeSelection,
    youtubeSelectionRef,
    youtubePlayback,
    youtubePlaybackRef,
    youtubeControlsRef: youtubeControls,
    isJamListenerRef,
    jamSyncDispatchingRef,
    pendingSeekRef,
    showToast,
    enrichTrackMeta,
    resolveAudio,
    openYouTube,
    playTrackRef,
    insertManualYouTubeVideo,
    updateQueue,
    handleQueuePlay,
    reorderQueuedTrack,
    removeQueuedTrack,
    pathname,
    isMobileViewport,
    pushDesktopPanel,
    pushMobileSheet,
    navigate,
  });

  // 4. Exact-Second Deep-Link (?play=<trackId>&t=<sec>) Hook
  const favoritesHydrating = Boolean(user && !account.favoritesReady && !account.favoritesError);
  useDeepLinkSync({
    pathname,
    search,
    navigate,
    sessionLoading: account.sessionLoading,
    isAuthenticated,
    favoritesHydrating,
    localLibraryLoading,
    localTracks,
    favorites,
    recentPlayed,
    activeTrack,
    playerState,
    youtubeSelection,
    youtubePlayback,
    youtubeControlsRef: youtubeControls,
    youtubeQueueStateRef,
    setYoutubeSelection,
    setYoutubePlayback,
    pendingSeekRef,
    resolveAudio,
    openYouTube,
    playTrackRef,
  });

  // SponsorBlock / MV Intro-Outro Auto-Skip
  const activeSkipYtId = youtubeSelection
    ? resolveOfficialYouTubeId(youtubePlayback?.video?.id ?? youtubeSelection.id)
    : null;
  useMvAutoSkip({
    enabled:
      playbackProfile.enableMvAutoSkip
      && (!playbackProfile.requireAuthForPlayback || isAuthenticated),
    videoId: activeSkipYtId,
    track: activeTrack,
    playRequestId: youtubeSelection?.playRequestId ?? 0,
    playing: Boolean(youtubeSelection && youtubePlayback?.playing),
    inLiveJam: Boolean(jamSession || jamRoom),
    hasPendingSeek: () => pendingSeekRef.current !== null,
    repeat,
    audibleVolume,
    setYouTubeVolume: (vol) => youtubeControls.current?.volume(vol),
    onSeek: (sec) => {
      youtubeControls.current?.seek(sec);
      playbackProgressStore.setProgress({ position: sec });
    },
    onAdvanceNext: handleMvOutroAdvance,
    onNotify: showToast,
  });

  // Personal Playlists sidebar synchronization
  const [sidebarPlaylists, setSidebarPlaylists] = useState<UserPlaylist[]>(() => readPersonalPlaylists(currentOwnerId));
  useEffect(() => {
    setSidebarPlaylists(readPersonalPlaylists(currentOwnerId));
    return subscribePersonalPlaylists(currentOwnerId, setSidebarPlaylists);
  }, [currentOwnerId]);

  const goToLogin = useCallback(() => {
    closeAllMobileSheets();
    setMobileLibraryOpen(false);
    setMobileGuestAuthPrompt(false);
    setPaletteOpen(false);
    const existingFrom = (location.state as { from?: string } | null)?.from;
    const from = isAuthScreen ? (existingFrom ?? '/') : `${pathname}${search}`;
    navigate('/login', { state: { from } });
  }, [
    closeAllMobileSheets,
    isAuthScreen,
    location.state,
    navigate,
    pathname,
    search,
    setMobileGuestAuthPrompt,
    setMobileLibraryOpen,
  ]);
  goToLoginRef.current = goToLogin;

  const handleToggleActivePlayback = useCallback(() => {
    if (playbackProfile.requireAuthForPlayback && !user) {
      showToast('Đăng nhập để nghe nhạc.');
      goToLogin();
      return;
    }
    if (youtubeSelection) {
      youtubeControls.current?.toggle();
      return;
    }
    togglePlayback();
  }, [goToLogin, playbackProfile.requireAuthForPlayback, showToast, togglePlayback, user, youtubeSelection]);

  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
    setPaletteOpen(false);
    if (pathname === '/search') setQuery(urlSearchQuery);
  }, [pathname, search, urlSearchQuery]);

  useEffect(() => {
    try {
      localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(recentSearches));
    } catch {
      /* Storage is optional. */
    }
  }, [recentSearches]);

  useEffect(() => {
    let triggered = false;
    const onFirstGesture = () => {
      if (triggered) return;
      triggered = true;
      preloadYouTubeIframeApi();
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('touchstart', onFirstGesture);
    };
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    window.addEventListener('touchstart', onFirstGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onFirstGesture);
      window.removeEventListener('touchstart', onFirstGesture);
    };
  }, []);

  const closePalette = useCallback(() => setPaletteOpen(false), []);

  const handlePauseMainPlayback = useCallback(() => {
    player.pause();
    youtubeControls.current?.pause();
  }, []);

  const saveRecentSearch = useCallback((entry: RichRecentSearch) => {
    setRecentSearches((previous) => upsertRichRecentSearch(previous, entry));
  }, []);

  const removeRecentSearch = useCallback((keyOrTerm: string) => {
    setRecentSearches((previous) => previous.filter((entry) => entry.key !== keyOrTerm && entry.query !== keyOrTerm));
  }, []);

  const clearRecentSearches = useCallback(() => setRecentSearches([]), []);

  const handleOpenArtist = useCallback(
    (artistName: string) => {
      const href = getPrimaryArtistHref(artistName) ?? buildArtistProfilePath(artistName);
      navigate(href ?? `/search?q=${encodeURIComponent(artistName)}`);
    },
    [navigate],
  );

  const toggleFavorite = (track: Track) => {
    if (!user) {
      goToLogin();
      return;
    }
    let targetTrack = track;
    const isDirectMatch = favorites.some((fav) => fav.id === track.id);
    if (!isDirectMatch) {
      const rawYt =
        track.youtube_id
        || (track.id.startsWith('yt-') ? track.id.slice(3) : track.provider === 'youtube' ? track.id : '');
      const normYt = rawYt ? resolveOfficialYouTubeId(rawYt) : '';
      const matchedFav = normYt
        ? favorites.find((fav) => {
            const favRaw =
              fav.youtube_id
              || (fav.id.startsWith('yt-') ? fav.id.slice(3) : fav.provider === 'youtube' ? fav.id : '');
            return favRaw ? resolveOfficialYouTubeId(favRaw) === normYt : false;
          })
        : undefined;
      targetTrack = matchedFav ?? enrichTrackMeta(track);
    }
    void account
      .toggleFavorite(targetTrack)
      .then((result) => {
        if (result === 'saved') showToast(`Đã thêm “${track.title}” vào Yêu thích.`);
        if (result === 'removed') showToast(`Đã bỏ “${track.title}” khỏi Yêu thích.`);
      })
      .catch((error: Error) => showToast(error.message));
  };

  const currentLiked = useMemo(() => {
    if (!currentTrack) return false;
    if (favorites.some((track) => track.id === currentTrack.id)) return true;
    const rawYt =
      currentTrack.youtube_id
      || (currentTrack.id.startsWith('yt-')
        ? currentTrack.id.slice(3)
        : currentTrack.provider === 'youtube'
          ? currentTrack.id
          : '');
    const normYt = rawYt ? resolveOfficialYouTubeId(rawYt) : '';
    if (!normYt) return false;
    return favorites.some((fav) => {
      const favRaw =
        fav.youtube_id || (fav.id.startsWith('yt-') ? fav.id.slice(3) : fav.provider === 'youtube' ? fav.id : '');
      return favRaw ? resolveOfficialYouTubeId(favRaw) === normYt : false;
    });
  }, [currentTrack, favorites]);

  const favoriteCurrent =
    currentTrack && !('localFile' in currentTrack && Boolean((currentTrack as { localFile?: unknown }).localFile))
      ? () => {
          let trackToSave = currentTrack;
          if (trackToSave.duration_ms <= 0 || !trackToSave.artwork_url) {
            const liveDurationMs = Math.round(playbackProgressStore.getSnapshot().duration * 1000);
            const enriched = enrichTrackMeta(trackToSave);
            const resolvedDurationMs =
              trackToSave.duration_ms > 0
                ? trackToSave.duration_ms
                : liveDurationMs > 0
                  ? liveDurationMs
                  : enriched.duration_ms;
            trackToSave = {
              ...enriched,
              duration_ms: resolvedDurationMs,
            };
          }
          toggleFavorite(trackToSave);
        }
      : undefined;

  // Cinema Stage, Document PiP, Share Studio & Global Keyboard Shortcuts
  const closeCinemaStage = useCallback(() => {
    setCinemaOpen(false);
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => {});
    }
  }, []);

  const openCinemaStage = useCallback(() => {
    if (!activeTrack || isMobileViewport || checkMobileViewport()) return;
    cinemaOpenPathnameRef.current = pathname;
    setCinemaOpen(true);
    if (typeof document !== 'undefined' && !document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }, [activeTrack, isMobileViewport, pathname]);

  const toggleCinemaStage = useCallback(() => {
    if (cinemaOpen) {
      closeCinemaStage();
    } else {
      openCinemaStage();
    }
  }, [cinemaOpen, closeCinemaStage, openCinemaStage]);

  useEffect(() => {
    if (!cinemaOpen) return;
    if (!activeTrack || pathname !== cinemaOpenPathnameRef.current) {
      closeCinemaStage();
    }
  }, [activeTrack, cinemaOpen, closeCinemaStage, pathname]);

  useEffect(() => {
    if ((shareStudioOpen || shareStudioTrack) && isAuthScreen) {
      setShareStudioOpen(false);
      setShareStudioTrack(null);
      return;
    }
    if (shareStudioOpen && !shareStudioTrack && !activeTrack) {
      setShareStudioOpen(false);
    }
  }, [activeTrack, isAuthScreen, shareStudioOpen, shareStudioTrack]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === 'k') {
        if (
          isAuthScreen
          || hasOpenMobileSheet
          || mobileLibraryOpen
          || document.querySelector('dialog[open]:not(.cmd-palette)')
        ) {
          return;
        }
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      const isFShortcut =
        key === 'f' && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;
      const isF11Shortcut =
        event.key === 'F11' && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey;
      if (isFShortcut || isF11Shortcut) {
        if (
          isMobileViewport
          || checkMobileViewport()
          || hasOpenMobileSheet
          || mobileLibraryOpen
          || paletteOpen
          || isAuthScreen
          || document.querySelector('dialog[open]')
        ) {
          return;
        }
        const focusEl = (event.target instanceof Element ? event.target : null) ?? document.activeElement;
        if (
          isFShortcut
          && focusEl instanceof Element
          && focusEl.closest('input, textarea, select, dialog, [contenteditable]:not([contenteditable="false"])')
        ) {
          return;
        }
        if (isF11Shortcut && focusEl instanceof Element && focusEl.closest('dialog')) {
          return;
        }
        if (!activeTrack && !cinemaOpen) return;
        event.preventDefault();
        toggleCinemaStage();
        return;
      }
      if (document.querySelector('dialog[open]')) return;
      if (
        event.repeat
        || event.metaKey
        || event.altKey
        || event.shiftKey
        || isAuthScreen
        || hasOpenMobileSheet
        || mobileLibraryOpen
      ) {
        return;
      }
      const target = event.target;
      if (
        target instanceof Element
        && target.closest(
          'input, textarea, select, button, a, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="slider"]',
        )
      ) {
        return;
      }
      if (isJamListenerRef.current) {
        if (
          event.code === 'Space'
          || event.key === ' '
          || key === 'k'
          || key === 'n'
          || key === 'p'
          || event.key === 'ArrowLeft'
          || event.key === 'ArrowRight'
        ) {
          event.preventDefault();
          return;
        }
      }
      if (event.ctrlKey) {
        if (event.key === 'ArrowRight') {
          event.preventDefault();
          handleNext();
        }
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          handlePrev();
        }
        return;
      }
      if (event.code === 'Space' || event.key === ' ' || key === 'k') {
        event.preventDefault();
        togglePlayback();
      }
      if (key === 'n') {
        event.preventDefault();
        handleNext();
      }
      if (key === 'p') {
        event.preventDefault();
        handlePrev();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeTrack,
    cinemaOpen,
    handleNext,
    handlePrev,
    hasOpenMobileSheet,
    isAuthScreen,
    isMobileViewport,
    mobileLibraryOpen,
    paletteOpen,
    toggleCinemaStage,
    togglePlayback,
  ]);

  const handleToggleDocumentPip = useCallback(() => {
    const existing = pipWindowRef.current;
    if (existing && !existing.closed) {
      existing.close();
      pipWindowRef.current = null;
      setPipWindow(null);
      return;
    }
    if (!activeTrack || isMobileViewport || checkMobileViewport()) return;
    const dpip = (
      window as Window & {
        documentPictureInPicture?: {
          requestWindow: (opts?: { width?: number; height?: number }) => Promise<Window>;
        };
      }
    ).documentPictureInPicture;
    if (!dpip || typeof dpip.requestWindow !== 'function') return;

    // Synchronous invocation inside the user click handler preserves transient user activation
    void dpip
      .requestWindow({ width: 360, height: 184 })
      .then((win) => {
        pipWindowRef.current = win;
        setPipWindow(win);
        const onHide = () => {
          pipWindowRef.current = null;
          setPipWindow((prev) => (prev === win ? null : prev));
        };
        win.addEventListener('pagehide', onHide, { once: true });
      })
      .catch(() => {
        showToast('Không thể mở cửa sổ trình phát nổi.');
      });
  }, [activeTrack, isMobileViewport, showToast]);

  // OS Media Session synchronization (locked for Live Jam Listeners)
  const mediaSessionActionsRef = useRef({
    play: () => {},
    pause: () => {},
    prev: () => {},
    next: () => {},
    seek: (_seconds: number) => {},
  });
  mediaSessionActionsRef.current = {
    play: () => {
      if (isJamListenerRef.current) return;
      if (youtubeSelectionRef.current) {
        if (!youtubePlaybackRef.current?.playing) youtubeControls.current?.toggle();
      } else if (!player.getSnapshot().playing) {
        togglePlayback();
      }
    },
    pause: () => {
      if (isJamListenerRef.current) return;
      if (youtubeSelectionRef.current) {
        if (youtubePlaybackRef.current?.playing) youtubeControls.current?.toggle();
      } else if (player.getSnapshot().playing) {
        togglePlayback();
      }
    },
    prev: () => {
      if (isJamListenerRef.current) return;
      handlePrev();
    },
    next: () => {
      if (isJamListenerRef.current) return;
      handleNext();
    },
    seek: (seconds: number) => {
      if (isJamListenerRef.current) return;
      activeSeek(seconds);
    },
  };

  const mediaSessionMetaRef = useRef({
    track: activeTrack,
    playing: activePlaying,
    hasNext,
    hasPrev: hasPrevious,
  });
  mediaSessionMetaRef.current = {
    track: activeTrack,
    playing: activePlaying,
    hasNext,
    hasPrev: hasPrevious,
  };

  useEffect(() => {
    const snap = playbackProgressStore.getSnapshot();
    syncMediaSession({
      track: activeTrack,
      playing: activePlaying,
      position: snap.position,
      duration: snap.duration,
      hasNext,
      hasPrev: hasPrevious,
      onPlay: () => mediaSessionActionsRef.current.play(),
      onPause: () => mediaSessionActionsRef.current.pause(),
      onPrev: () => mediaSessionActionsRef.current.prev(),
      onNext: () => mediaSessionActionsRef.current.next(),
      onSeekTo: (seconds) => mediaSessionActionsRef.current.seek(seconds),
    });
  }, [
    activePlaying,
    activeTrack?.album,
    activeTrack?.artist,
    activeTrack?.artwork_url,
    activeTrack?.id,
    activeTrack?.title,
    hasNext,
    hasPrevious,
  ]);

  useEffect(() => {
    let lastSyncedPosition = -1;
    let lastSyncedDuration = -1;
    return playbackProgressStore.subscribe(() => {
      const snap = playbackProgressStore.getSnapshot();
      const durChanged = Math.abs(snap.duration - lastSyncedDuration) >= 0.5;
      const posStep = Math.abs(snap.position - lastSyncedPosition) >= 1;
      if (!durChanged && !posStep) return;
      lastSyncedPosition = snap.position;
      lastSyncedDuration = snap.duration;
      const meta = mediaSessionMetaRef.current;
      syncMediaSession({
        track: meta.track,
        playing: meta.playing,
        position: snap.position,
        duration: snap.duration,
        hasNext: meta.hasNext,
        hasPrev: meta.hasPrev,
        onPlay: () => mediaSessionActionsRef.current.play(),
        onPause: () => mediaSessionActionsRef.current.pause(),
        onPrev: () => mediaSessionActionsRef.current.prev(),
        onNext: () => mediaSessionActionsRef.current.next(),
        onSeekTo: (seconds) => mediaSessionActionsRef.current.seek(seconds),
      });
    });
  }, []);

  useEffect(() => () => clearMediaSession(), []);

  // Sidebar & Mobile Library playlist derived views
  const activeSidebarPlaylistId = useMemo(() => {
    if (pathname === '/playlists') return new URLSearchParams(search).get('id') ?? '';
    if (pathname.startsWith('/playlists/')) return decodeURIComponent(pathname.slice('/playlists/'.length));
    return '';
  }, [pathname, search]);

  const handleSidebarDeletePlaylist = useCallback(
    (targetPlaylist: UserPlaylist) => {
      if (!user) return;
      const ownerId = user.id;
      const currentList = readPersonalPlaylists(ownerId);
      const targetIndex = currentList.findIndex((item) => item.id === targetPlaylist.id);
      if (targetIndex < 0) return;

      const snapshot: UserPlaylist = {
        id: targetPlaylist.id,
        name: targetPlaylist.name,
        ...(targetPlaylist.description ? { description: targetPlaylist.description } : {}),
        videos: targetPlaylist.videos.map((v) => ({ ...v })),
      };

      if (!deletePersonalPlaylist(ownerId, targetPlaylist.id)) {
        showToast('Không thể xóa danh sách phát.');
        return;
      }

      const next = readPersonalPlaylists(ownerId);
      setSidebarPlaylists(next);
      const viewingDeleted =
        (pathname === '/playlists' || pathname.startsWith('/playlists/'))
        && (activeSidebarPlaylistId === targetPlaylist.id || (!activeSidebarPlaylistId && targetIndex === 0));
      if (viewingDeleted) {
        navigate(next[0] ? `/playlists?id=${encodeURIComponent(next[0].id)}` : '/playlists');
      }

      showToast({
        message: `Đã xóa danh sách phát “${snapshot.name}”.`,
        actionLabel: 'Hoàn tác',
        durationMs: 6000,
        onAction: () => {
          const restored = restorePersonalPlaylist(ownerId, snapshot, targetIndex);
          if (!restored) return;
          setSidebarPlaylists(readPersonalPlaylists(ownerId));
          navigate(`/playlists?id=${encodeURIComponent(restored.id)}`);
        },
      });
    },
    [activeSidebarPlaylistId, navigate, pathname, showToast, user],
  );

  const handleSidebarCreatePlaylist = useCallback(() => {
    if (!user) {
      setGuestPopoverOpen((prev) => !prev);
      return;
    }
    const created = createInstantPersonalPlaylist(user.id);
    if (!created) {
      showToast('Không thể tạo danh sách phát mới.');
      return;
    }
    showToast(`Đã tạo danh sách phát “${created.name}”.`);
    navigate(`/playlists?id=${encodeURIComponent(created.id)}`);
  }, [navigate, setGuestPopoverOpen, showToast, user]);

  const filteredMobilePlaylists = useMemo(() => {
    const filtered = sidebarPlaylists.filter((pl) => matchesMobileQuery(pl.name));
    if (sidebarSortMode === 'alpha') {
      return [...filtered].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    }
    return filtered;
  }, [matchesMobileQuery, sidebarPlaylists, sidebarSortMode]);

  const showMobilePinnedFavorites =
    (sidebarCategory === 'all' || sidebarCategory === 'favorites') && matchesMobileQuery('Bài hát yêu thích');
  const showMobilePinnedLocal =
    (sidebarCategory === 'all' || sidebarCategory === 'local') && matchesMobileQuery('Thư viện cục bộ');
  const showMobilePinnedKaraoke =
    sidebarCategory === 'all' && (matchesMobileQuery('Karaoke Studio') || matchesMobileQuery('Chỉnh tone'));
  const showMobilePlaylistItems = sidebarCategory === 'all' || sidebarCategory === 'playlists';
  const showMobileSavedFallback =
    showMobilePlaylistItems && (!user || sidebarPlaylists.length === 0) && matchesMobileQuery('Danh sách đã lưu');
  const hasVisibleMobileItems =
    showMobilePinnedFavorites
    || showMobilePinnedLocal
    || showMobilePinnedKaraoke
    || (Boolean(user) && showMobilePlaylistItems && filteredMobilePlaylists.length > 0)
    || showMobileSavedFallback;

  const filteredSidebarPlaylists = useMemo(() => {
    const filtered = sidebarPlaylists.filter((pl) => matchesSidebarQuery(pl.name));
    if (sidebarSortMode === 'alpha') {
      return [...filtered].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    }
    return filtered;
  }, [matchesSidebarQuery, sidebarPlaylists, sidebarSortMode]);

  const showPinnedFavorites =
    (sidebarCategory === 'all' || sidebarCategory === 'favorites') && matchesSidebarQuery('Bài hát yêu thích');
  const showPinnedLocal =
    (sidebarCategory === 'all' || sidebarCategory === 'local') && matchesSidebarQuery('Thư viện cục bộ');
  const showPlaylistItems = sidebarCategory === 'all' || sidebarCategory === 'playlists';
  const showSavedPlaylistsFallback =
    showPlaylistItems && (!user || sidebarPlaylists.length === 0) && matchesSidebarQuery('Danh sách đã lưu');
  const hasVisibleSidebarItems =
    showPinnedFavorites
    || showPinnedLocal
    || (Boolean(user) && showPlaylistItems && filteredSidebarPlaylists.length > 0)
    || showSavedPlaylistsFallback;

  const activeAddPlaylist = useMemo(() => {
    if (!sidebarPlaylists.length) return null;
    if (addPanelPlaylistId) {
      return sidebarPlaylists.find((p) => p.id === addPanelPlaylistId) ?? sidebarPlaylists[0];
    }
    return sidebarPlaylists[0];
  }, [addPanelPlaylistId, sidebarPlaylists]);

  const renderTrackRow = (
    rawTrack: Track,
    index: number,
    context: PlaybackContext = { context_type: 'home_shelf' },
  ) => {
    const track = enrichTrackMeta(rawTrack);
    const audio = resolveAudio(track);
    const ytSelection = youtubeTrackSelection(track);
    const canPlay = Boolean(audio || ytSelection);
    const isCurrent = youtubeSelection
      ? Boolean(
          ytSelection && resolveOfficialYouTubeId(youtubeSelection.id) === resolveOfficialYouTubeId(ytSelection.id),
        )
      : Boolean(audio && playerState.track?.id === audio.id);
    const isPlaying = youtubeSelection ? isCurrent && Boolean(youtubePlayback?.playing) : isCurrent && playerState.playing;
    const failed = !youtubeSelection && isCurrent && playerState.phase === 'error';
    const isLiked = favorites.some((t) => t.id === track.id);
    const effectiveDurationMs =
      track.duration_ms > 0
        ? track.duration_ms
        : isCurrent
          ? Math.round(playbackProgressStore.getSnapshot().duration * 1000)
          : 0;
    const durationMin = Math.floor(effectiveDurationMs / 60000);
    const durationSec = String(Math.floor((effectiveDurationMs / 1000) % 60)).padStart(2, '0');
    const thumbUrl = track.artwork_url;
    const isYtThumb = Boolean(thumbUrl && thumbUrl.includes('i.ytimg.com'));

    const handleRowPlay = () => {
      if (audio) {
        playTrack(
          track,
          { ...context, rank: index + 1 },
          'track_switched',
          context.context_id === 'favorites' ? enrichedFavorites : undefined,
        );
      } else if (ytSelection) {
        if (context.context_id === 'favorites') {
          const allFavVideos = enrichedFavorites.flatMap((t): YouTubeVideo[] => {
            const v = youtubeTrackSelection(t);
            return v ? [{ ...v, artwork_url: t.artwork_url, duration_ms: t.duration_ms, fromCollection: true }] : [];
          });
          const clickedNormId = resolveOfficialYouTubeId(ytSelection.id);
          const clickedIdx = allFavVideos.findIndex((v) => resolveOfficialYouTubeId(v.id) === clickedNormId);
          const favQueue =
            clickedIdx >= 0
              ? allFavVideos.slice(clickedIdx)
              : [{ ...ytSelection, artwork_url: thumbUrl, duration_ms: effectiveDurationMs, fromCollection: true }];
          openYouTube({
            ...(favQueue[0] ?? ytSelection),
            queue: favQueue,
            queueName: 'Bài hát yêu thích',
            replaceQueue: true,
            deferAutoplay: true,
            collectionIds: allFavVideos.map((v) => resolveOfficialYouTubeId(v.id)),
          });
          return;
        }
        openYouTube({
          ...ytSelection,
          artwork_url: thumbUrl,
          duration_ms: effectiveDurationMs,
          queue: [ytSelection],
          replaceQueue: false,
        });
      }
    };

    return (
      <article
        className={`track-row ${isPlaying ? 'is-playing' : ''}${isCurrent ? ' is-current' : ''}`}
        key={track.id}
      >
        <div className="track-index-col">
          {isCurrent ? (
            <EqualizerBars playing={isPlaying} className="track-index-eq" />
          ) : (
            <span className="track-index-num">{index + 1}</span>
          )}
          {canPlay && (
            <button
              type="button"
              className="track-index-play"
              aria-label={`Phát ${track.title}`}
              onClick={handleRowPlay}
            >
              <Play size={14} fill="currentColor" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="track-artwork-thumb">
          <Music size={18} color="var(--accent)" aria-hidden="true" />
          {thumbUrl && (
            <img
              src={thumbUrl}
              alt=""
              loading="lazy"
              className={isYtThumb ? 'is-yt-crop' : undefined}
              onError={(event) => {
                event.currentTarget.hidden = true;
              }}
            />
          )}
        </div>

        <button
          type="button"
          className="track-main-info"
          data-track-id={track.id}
          data-context-type={context.context_type}
          data-context-id={context.context_id}
          data-rank={index + 1}
          disabled={!canPlay}
          onClick={handleRowPlay}
        >
          <strong className="track-title">{track.title}</strong>
          <span className="track-artist">
            {track.artist}
            {!canPlay && ' · Cần bản audio'}
            {isPlaying && ' · Đang phát'}
            {failed && ' · Tạm thời không phát được'}
          </span>
        </button>

        <div className="track-badge-col">
          {canPlay && (
            <>
              <button
                type="button"
                className="track-action-btn track-play-next-action"
                onClick={() => playNextInQueue(track, { ...context, rank: index + 1 })}
                aria-label={`Phát ${track.title} tiếp theo`}
                title="Phát tiếp theo"
              >
                <ListStart size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="track-action-btn track-queue-action"
                onClick={() => appendToEndOfQueue(track, { ...context, rank: index + 1 })}
                aria-label={`Thêm ${track.title} vào cuối hàng đợi`}
                title="Thêm vào cuối hàng đợi"
              >
                <ListPlus size={17} aria-hidden="true" />
              </button>
            </>
          )}
          {!audioById.get(track.id)?.localFile && (
            <button
              type="button"
              className={`track-action-btn track-save-action ${isLiked ? 'active' : ''}`}
              onClick={(e) => {
                e.stopPropagation();
                toggleFavorite(track);
              }}
              aria-label={isLiked ? 'Bỏ yêu thích' : 'Yêu thích'}
            >
              <Heart
                size={16}
                fill={isLiked ? 'var(--accent)' : 'none'}
                color={isLiked ? 'var(--accent)' : 'currentColor'}
              />
            </button>
          )}

          {track.provider !== 'youtube' && <AttributionBadge track={track} />}
        </div>

        <span className="track-duration-col">{effectiveDurationMs > 0 ? `${durationMin}:${durationSec}` : '—'}</span>
      </article>
    );
  };

  const playlistsRouteElement = (
    <Suspense fallback={<DetailHeroTracksSkeleton label="Đang tải danh sách phát" />}>
      <YouTubePlaylistsPage
        user={user}
        favorites={favorites}
        onOpenAuth={goToLogin}
        onPlayNext={(track) => playNextInQueue(track, { context_type: 'playlist' })}
        onToggleFavorite={toggleFavorite}
        onAddPlaylistToQueue={handleAddPlaylistToQueue}
        onNotify={showToast}
        isAddPanelOpen={isPlaylistAddOpen}
        onToggleAddPanel={handleToggleAddPanel}
        onActivePlaylistChange={handleActivePlaylistChange}
        onPlaylistDeleted={handlePlaylistDeleted}
        onPlayTracks={handlePlayPlaylistTracks}
        activeTrackId={activeTrack?.id ?? null}
        activeQueueName={youtubeSelection?.queueName}
        activePlaying={activePlaying}
        onTogglePlayback={youtubeSelection ? () => youtubeControls.current?.toggle() : togglePlayback}
        onPlayYouTubeVideo={(video, queue, queueName, replaceQueue = true) => {
          const taggedQueue = replaceQueue ? queue.map((v) => ({ ...v, fromCollection: true })) : queue;
          const collectionIds = taggedQueue.map((v) => resolveOfficialYouTubeId(v.id));
          openYouTube({
            ...(replaceQueue ? { ...video, fromCollection: true } : video),
            queue: taggedQueue.length ? taggedQueue : [replaceQueue ? { ...video, fromCollection: true } : video],
            queueName,
            replaceQueue,
            ...(replaceQueue ? { deferAutoplay: true, collectionIds } : {}),
          });
        }}
      />
    </Suspense>
  );

  const routeStageKey = isAuthScreen
    ? 'auth'
    : pathname === '/'
      ? 'home'
      : pathname.startsWith('/album/') || pathname.startsWith('/artist/')
        ? pathname
        : `/${pathname.split('/')[1] || ''}`;

  const routeTint =
    pathname === '/'
      ? 'discovery'
      : pathname.startsWith('/albums')
        ? 'albums'
        : pathname.startsWith('/album/')
          ? 'album-detail'
          : pathname.startsWith('/artist/')
            ? 'artist-detail'
            : pathname.startsWith('/favorites')
              ? 'favorites'
              : pathname.startsWith('/playlists')
                ? 'playlists'
                : pathname.startsWith('/library')
                  ? 'library'
                  : 'neutral';

  return (
    <div
      ref={appRef}
      className={
        'app'
        + (isAuthScreen ? ' app-auth-screen' : '')
        + (effectiveDesktopStack.length > 0 ? ' app-with-right-panel' : '')
        + (showLyricsRail ? ' app-with-lyrics' : '')
        + (queueOpen ? ' app-with-queue' : '')
        + (isResizingSidebar ? ' is-resizing' : '')
      }
      data-sidebar-mode={sidebarPrefs.mode}
      data-resizing={isResizingSidebar ? 'true' : undefined}
      style={!isAuthScreen ? ({ '--sidebar-w': `${sidebarPrefs.width}px` } as CSSProperties) : undefined}
    >
      <a className="skip-link" href="#main">
        Đến nội dung chính
      </a>

      {/* Full-Width Topbar */}
      <header className="topbar">
        <div className="topbar-left">
          <Link className="brand" to="/" aria-label="SW Music · Trang chủ">
            <AudioLines className="brand-glyph" size={20} aria-hidden="true" />
            <span>
              SW<span> Music</span>
            </span>
          </Link>
          <div className="topbar-nav-btns" role="group" aria-label="Điều hướng">
            <button
              type="button"
              className="topbar-nav-btn"
              aria-label="Quay lại"
              title="Quay lại"
              onClick={() => navigate(-1)}
            >
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="topbar-nav-btn"
              aria-label="Đi tiếp"
              title="Đi tiếp"
              onClick={() => navigate(1)}
            >
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="topbar-center">
          <nav className="topbar-global-nav topbar-mode-switcher" aria-label="Chế độ không gian nghe">
            <NavLink
              to="/"
              end
              className={({ isActive }) => `topbar-mode-item topbar-home-btn${isActive ? ' active' : ''}`}
              aria-label="Khám phá"
              title="Khám phá"
            >
              <Home size={16} aria-hidden="true" />
              <span className="topbar-mode-label">Khám phá</span>
            </NavLink>
            <NavLink
              to="/albums"
              className={({ isActive }) =>
                `topbar-mode-item topbar-album-btn${isActive || pathname.startsWith('/album/') ? ' active' : ''}`
              }
              aria-label="Album"
              title="Album"
            >
              <Disc3 size={16} aria-hidden="true" />
              <span className="topbar-mode-label">Album</span>
            </NavLink>
            <button
              type="button"
              className={`topbar-mode-item topbar-jam-btn${jamPanelOpen ? ' active' : ''}`}
              data-jam-live={jamRoom ? 'true' : undefined}
              aria-label="Nghe chung"
              aria-pressed={jamPanelOpen}
              title={jamRoom ? `Đang trong phòng Nghe chung (${jamRoom.code})` : 'Nghe chung (SW Live Jam)'}
              onClick={() => toggleRightPanel('jam')}
            >
              <Radio size={16} aria-hidden="true" />
              <span className="topbar-mode-label">Nghe chung</span>
              {jamRoom && <span className="topbar-mode-dot" aria-hidden="true" />}
            </button>
            <button
              type="button"
              className={`topbar-mode-item topbar-stage-btn${cinemaOpen ? ' active' : ''}`}
              aria-label="Sân khấu"
              aria-pressed={cinemaOpen}
              disabled={!activeTrack && !cinemaOpen}
              title={activeTrack || cinemaOpen ? 'Chế độ sân khấu (F)' : 'Chọn một bài hát để mở Sân khấu'}
              onClick={toggleCinemaStage}
            >
              <Maximize2 size={15} aria-hidden="true" />
              <span className="topbar-mode-label">Sân khấu</span>
            </button>
            <NavLink
              to="/karaoke"
              className={({ isActive }) => `topbar-mode-item topbar-karaoke-btn${isActive ? ' active' : ''}`}
              aria-label="Karaoke"
              title="Karaoke Studio"
            >
              <Mic2 size={15} aria-hidden="true" />
              <span className="topbar-mode-label">Karaoke</span>
            </NavLink>
          </nav>
          <TopbarSearch
            query={query}
            onQueryChange={setQuery}
            pathname={pathname}
            isPaletteOpen={paletteOpen}
            recentSearches={recentSearches}
            onSaveRecent={saveRecentSearch}
            onRemoveRecent={removeRecentSearch}
            onClearRecentAll={clearRecentSearches}
            onNavigateSearch={(term) => navigate(`/search?q=${encodeURIComponent(term)}`)}
            onOpenArtist={handleOpenArtist}
            albums={CURATED_ALBUMS}
            curatedTracks={allSearchableTracks}
            libraryTracks={libraryTracksList}
            onPlayTrack={(track, context, explicitQueue) => playTrack(track, context, 'track_switched', explicitQueue)}
            onPlayYouTube={openYouTube}
            onPlayAlbum={handlePlayAlbum}
            onAddToQueue={(track) => appendToEndOfQueue(track, { context_type: 'search_results' })}
            onOpenAlbum={(albumId) => navigate(`/album/${albumId}`)}
          />
        </div>
        <div className="topbar-actions">
          <Link to="/search" className="topbar-icon topbar-mobile-search" aria-label="Tìm kiếm" title="Tìm kiếm">
            <Search size={19} aria-hidden="true" />
          </Link>
          <Link to="/settings" className="topbar-icon" aria-label="Cài đặt" title="Cài đặt">
            <Settings size={19} />
          </Link>
          {user ? (
            <Link
              to="/account"
              className="account-trigger"
              data-account-trigger
              aria-label="Tài khoản"
              title={user.displayName}
            >
              <span className="account-avatar" aria-hidden="true">
                {(user.displayName || user.email || 'U').trim().charAt(0).toUpperCase() || 'U'}
              </span>
              <span className="account-trigger-name">{user.displayName}</span>
            </Link>
          ) : account.sessionLoading ? (
            <TopbarAccountSkeleton />
          ) : (
            <Link
              to="/login"
              state={{
                from: isAuthScreen ? ((location.state as { from?: string } | null)?.from ?? '/') : `${pathname}${search}`,
              }}
              className="btn-login"
              data-account-trigger
            >
              Đăng nhập
            </Link>
          )}
        </div>
      </header>

      {/* Desktop Left Sidebar ("Thư viện") */}
      <aside className="sidebar" aria-label="Thư viện">
        <div className="sidebar-lib-header">
          <div className="sidebar-lib-header-left">
            <button
              type="button"
              className="sidebar-collapse-btn"
              aria-label={sidebarPrefs.mode === 'collapsed' ? 'Mở rộng Thư viện' : 'Thu gọn Thư viện'}
              title={sidebarPrefs.mode === 'collapsed' ? 'Mở rộng Thư viện' : 'Thu gọn Thư viện'}
              onClick={toggleSidebarCollapse}
            >
              {sidebarPrefs.mode === 'collapsed' ? (
                <PanelLeftOpen size={18} aria-hidden="true" />
              ) : (
                <PanelLeftClose size={18} aria-hidden="true" />
              )}
            </button>
            <button type="button" className="sidebar-heading" onClick={toggleSidebarCollapse}>
              Thư viện
            </button>
          </div>
          <div className="sidebar-pl-actions">
            <button
              ref={sidebarAddBtnRef}
              type="button"
              className="sidebar-pl-add"
              aria-label="Tạo danh sách phát"
              aria-expanded={!user ? guestPopoverOpen : undefined}
              aria-controls={!user && guestPopoverOpen ? 'sidebar-auth-popover' : undefined}
              title="Tạo danh sách phát"
              onClick={handleSidebarCreatePlaylist}
            >
              <Plus size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="sidebar-pl-expand-btn"
              aria-label={sidebarPrefs.mode === 'expanded' ? 'Thu nhỏ Thư viện' : 'Mở rộng Thư viện'}
              aria-pressed={sidebarPrefs.mode === 'expanded'}
              title={sidebarPrefs.mode === 'expanded' ? 'Thu nhỏ Thư viện' : 'Mở rộng Thư viện'}
              onClick={toggleSidebarExpand}
            >
              {sidebarPrefs.mode === 'expanded' ? (
                <Minimize2 size={15} aria-hidden="true" />
              ) : (
                <Maximize2 size={15} aria-hidden="true" />
              )}
            </button>
            {guestPopoverOpen && !user && (
              <div
                ref={guestPopoverRef}
                id="sidebar-auth-popover"
                className="sidebar-auth-popover"
                aria-labelledby="sidebar-auth-popover-title"
                {...(supportsPopover ? { popover: 'auto' as const } : {})}
                style={{ left: `${guestPopoverCoords.left}px`, top: `${guestPopoverCoords.top}px` }}
                onToggle={(event) => {
                  if ((event as unknown as { newState?: string }).newState === 'closed') {
                    setGuestPopoverOpen(false);
                  }
                }}
              >
                <h3 id="sidebar-auth-popover-title">Tạo danh sách phát</h3>
                <p>Đăng nhập để tạo và lưu danh sách phát của riêng bạn</p>
                <div className="sidebar-auth-popover-actions">
                  <button type="button" className="btn-secondary" onClick={() => closeGuestPopover(true)}>
                    Để sau
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => {
                      closeGuestPopover(false);
                      goToLogin();
                    }}
                  >
                    Đăng nhập
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="sidebar-collapsed-divider" aria-hidden="true" />

        <div className="sidebar-lib-toolbar">
          <div className="sidebar-lib-chips-wrap">
            <div className="sidebar-lib-chips" role="group" aria-label="Lọc mục Thư viện">
              {sidebarCategory !== 'all' && (
                <button
                  type="button"
                  className="sidebar-chip-reset"
                  aria-label="Xóa bộ lọc Thư viện"
                  title="Tất cả"
                  onClick={() => setSidebarCategory('all')}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              )}
              {SIDEBAR_FILTER_CHIPS.filter((chip) => sidebarCategory === 'all' || sidebarCategory === chip.id).map(
                (chip) => {
                  const isActive = sidebarCategory === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      className={`sidebar-chip${isActive ? ' is-active' : ''}`}
                      aria-pressed={isActive}
                      onClick={() => setSidebarCategory((prev) => (prev === chip.id ? 'all' : chip.id))}
                    >
                      {chip.label}
                    </button>
                  );
                },
              )}
            </div>
          </div>

          <div className="sidebar-lib-controls">
            <div className="sidebar-pl-search-wrap">
              {sidebarPlFilterOpen ? (
                <div className="sidebar-pl-filter">
                  <Search size={14} aria-hidden="true" />
                  <input
                    type="search"
                    value={sidebarPlFilter}
                    aria-label="Lọc danh sách phát theo tên"
                    placeholder="Tìm trong Thư viện..."
                    autoFocus
                    onChange={(event) => setSidebarPlFilter(event.currentTarget.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        setSidebarPlFilter('');
                        setSidebarPlFilterOpen(false);
                      }
                    }}
                    onBlur={(event) => {
                      const nextEl = event.relatedTarget;
                      if (
                        !sidebarPlFilter.trim()
                        && !(nextEl instanceof Element && nextEl.closest('.sidebar-pl-filter'))
                      ) {
                        setSidebarPlFilterOpen(false);
                      }
                    }}
                  />
                  {sidebarPlFilter && (
                    <button
                      type="button"
                      className="sidebar-pl-filter-clear"
                      aria-label="Xóa lọc danh sách phát"
                      onClick={() => setSidebarPlFilter('')}
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  )}
                </div>
              ) : (
                <button
                  type="button"
                  className="sidebar-pl-search-btn"
                  aria-label="Lọc danh sách phát"
                  aria-expanded={false}
                  title="Tìm trong Thư viện"
                  onClick={() => setSidebarPlFilterOpen(true)}
                >
                  <Search size={16} aria-hidden="true" />
                </button>
              )}
            </div>

            <button
              type="button"
              className="sidebar-sort-btn"
              aria-label={`Sắp xếp: ${sidebarSortMode === 'recent' ? 'Gần đây' : 'Tên A–Z'}`}
              title="Đổi thứ tự sắp xếp"
              onClick={() => setSidebarSortMode((prev) => (prev === 'recent' ? 'alpha' : 'recent'))}
            >
              <span>{sidebarSortMode === 'recent' ? 'Gần đây' : 'Tên A–Z'}</span>
              <ListFilter size={14} aria-hidden="true" />
            </button>
          </div>
        </div>

        <section className="sidebar-playlists" aria-label="Danh mục Thư viện">
          {hasVisibleSidebarItems ? (
            <ul className="sidebar-pl-list">
              {showPinnedFavorites && (
                <li className={`sidebar-lib-row${pathname.startsWith('/favorites') ? ' active' : ''}`}>
                  <NavLink
                    to="/favorites"
                    className="sidebar-lib-item"
                    aria-label="Bài hát yêu thích"
                    title="Bài hát yêu thích"
                  >
                    <span className="sidebar-lib-art is-favorites" aria-hidden="true">
                      <Heart size={20} fill="#ffffff" color="#ffffff" />
                    </span>
                    <span className="sidebar-pl-meta">
                      <strong className="sidebar-pl-name">Bài hát yêu thích</strong>
                      <small className="sidebar-pl-count sidebar-lib-sub">
                        <Pin size={12} aria-hidden="true" />
                        <span>Danh sách • {favorites.length} bài hát</span>
                      </small>
                    </span>
                  </NavLink>
                </li>
              )}

              {showPinnedLocal && (
                <li className={`sidebar-lib-row${pathname.startsWith('/library') ? ' active' : ''}`}>
                  <NavLink
                    to="/library"
                    className="sidebar-lib-item"
                    aria-label="Thư viện cục bộ"
                    title="Thư viện cục bộ"
                  >
                    <span className="sidebar-lib-art is-local" aria-hidden="true">
                      <Library size={20} strokeWidth={2.2} />
                    </span>
                    <span className="sidebar-pl-meta">
                      <strong className="sidebar-pl-name">Thư viện cục bộ</strong>
                      <small className="sidebar-pl-count sidebar-lib-sub">
                        <Pin size={12} aria-hidden="true" />
                        <span>Tệp của bạn • {localTracks.length} bài hát</span>
                      </small>
                    </span>
                  </NavLink>
                </li>
              )}

              {user
                && showPlaylistItems
                && filteredSidebarPlaylists.map((pl) => {
                  const isActive = activeSidebarPlaylistId
                    ? activeSidebarPlaylistId === pl.id
                    : pathname === '/playlists' && sidebarPlaylists[0]?.id === pl.id;
                  const isMenuOpen = sidebarMenu?.playlist.id === pl.id;
                  return (
                    <li
                      key={pl.id}
                      className={`sidebar-pl-row${isActive ? ' active' : ''}`}
                      data-menu-open={isMenuOpen ? 'true' : undefined}
                      onContextMenu={(event) => openSidebarMenuAtPoint(event, pl)}
                    >
                      <Link
                        to={`/playlists?id=${encodeURIComponent(pl.id)}`}
                        className={`sidebar-pl-item${isActive ? ' active' : ''}`}
                        aria-current={isActive ? 'page' : undefined}
                        title={pl.name}
                      >
                        <span className="sidebar-pl-art" aria-hidden="true">
                          <PlaylistCoverArtwork videos={pl.videos} variant="thumb" />
                        </span>
                        <span className="sidebar-pl-meta">
                          <strong className="sidebar-pl-name">{pl.name}</strong>
                          <small className="sidebar-pl-count">Danh sách phát • {pl.videos.length} bài hát</small>
                        </span>
                      </Link>
                      <button
                        type="button"
                        className="sidebar-pl-more sp-more-btn"
                        aria-haspopup="menu"
                        aria-expanded={isMenuOpen}
                        aria-label={`Tùy chọn cho ${pl.name}`}
                        title="Tùy chọn"
                        onClick={(event) => openSidebarMenuFromButton(event, pl)}
                      >
                        <MoreHorizontal size={15} aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}

              {showSavedPlaylistsFallback && (
                <li className={`sidebar-lib-row${pathname.startsWith('/playlists') ? ' active' : ''}`}>
                  <NavLink
                    to="/playlists"
                    className="sidebar-lib-item"
                    aria-label="Danh sách đã lưu"
                    title="Danh sách đã lưu"
                  >
                    <span className="sidebar-lib-art" aria-hidden="true">
                      <ListMusic size={20} />
                    </span>
                    <span className="sidebar-pl-meta">
                      <strong className="sidebar-pl-name">Danh sách đã lưu</strong>
                      <small className="sidebar-pl-count">Danh sách phát • Cá nhân</small>
                    </span>
                  </NavLink>
                </li>
              )}
            </ul>
          ) : (
            <p className="sidebar-pl-empty">Không tìm thấy mục phù hợp.</p>
          )}

          {account.sessionLoading && !user && showPlaylistItems && !sidebarPlFilter.trim() && (
            <SidebarLibrarySkeleton rows={3} />
          )}

          {!account.sessionLoading && !user && showPlaylistItems && !sidebarPlFilter.trim() && (
            <div className="sidebar-pl-guest-card">
              <strong>Tạo danh sách phát đầu tiên</strong>
              <p>Lưu bài hát yêu thích và đồng bộ trên mọi thiết bị.</p>
              <button type="button" className="sidebar-pl-guest-cta" onClick={goToLogin}>
                Đăng nhập
              </button>
            </div>
          )}
        </section>

        <div
          className="sidebar-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label="Kéo để chỉnh độ rộng thanh bên"
          title="Kéo để chỉnh độ rộng · Nháy đúp để đặt lại"
          onPointerDown={handleSidebarResizeStart}
          onDoubleClick={handleSidebarResizeReset}
        />
      </aside>

      {/* Workspace Column: Atmospheric Tint + Main */}
      <div className="app-center main-stage" data-route-tint={routeTint}>
        <main id="main" ref={main} tabIndex={-1}>
          <div key={routeStageKey} className="route-stage-enter">
            <Routes>
              <Route
                path="/"
                element={
                  <DiscoveryView
                    tracks={licensedAudio}
                    user={user}
                    favorites={favorites}
                    recentPlayed={recentPlayed}
                    onPlayRadio={localLibraryLoading ? undefined : playRadio}
                    onPlayAudio={(track) => playTrack(track, licensedAudioContext, 'track_switched', licensedAudio)}
                    onPlayYouTube={openYouTube}
                    onPlayAlbum={handlePlayAlbum}
                    activeQueueName={youtubeSelection?.queueName}
                    activeTrackId={
                      youtubeSelection
                        ? resolveOfficialYouTubeId(youtubePlayback?.video?.id ?? youtubeSelection.id)
                        : null
                    }
                    activeArtworkUrl={activeTrack?.artwork_url ?? null}
                    activePlaying={activePlaying}
                    onTogglePlayback={youtubeSelection ? () => youtubeControls.current?.toggle() : togglePlayback}
                  />
                }
              />

              <Route
                path="/search"
                element={
                  <Suspense fallback={<SearchSkeleton />}>
                    <SearchResultsPage
                      albums={CURATED_ALBUMS}
                      curatedTracks={allSearchableTracks}
                      libraryTracks={libraryTracksList}
                      favorites={favorites}
                      userId={currentOwnerId}
                      playlists={sidebarPlaylists}
                      onToggleFavorite={toggleFavorite}
                      onPlayTrack={(track, context, explicitQueue) =>
                        playTrack(track, context, 'track_switched', explicitQueue)
                      }
                      onPlayYouTube={openYouTube}
                      onPlayAlbum={handlePlayAlbum}
                      onAddToQueue={(track) => appendToEndOfQueue(track, { context_type: 'search_results' })}
                      onOpenAlbum={(albumId) => navigate(`/album/${albumId}`)}
                      onRequireAuth={goToLogin}
                      onOpenShareStudio={(track) => {
                        setShareStudioTrack(track);
                        setShareStudioOpen(true);
                      }}
                      onNotify={showToast}
                    />
                  </Suspense>
                }
              />

              <Route
                path="/favorites"
                element={
                  <Suspense fallback={<DetailHeroTracksSkeleton label="Đang tải bài hát yêu thích" />}>
                    <FavoritesPage
                      tracks={enrichedFavorites}
                      hasProfile={Boolean(user)}
                      checkingAvailability={false}
                      canPlayTrack={(track) => Boolean(resolveAudio(track) || youtubeTrackSelection(track))}
                      loading={
                        account.sessionLoading || Boolean(user && !account.favoritesReady && !account.favoritesError)
                      }
                      loadError={account.favoritesError}
                      onRetry={account.retryFavorites}
                      onOpenProfile={goToLogin}
                      onPlay={(track, context, queue, replaceQueue = true) => {
                        const audio = resolveAudio(track);
                        const ytVideo = youtubeTrackSelection(track);
                        if (!audio && ytVideo) {
                          const ytQueue = (queue ?? [track]).flatMap((t): YouTubeVideo[] => {
                            const v = youtubeTrackSelection(t);
                            return v
                              ? [
                                  {
                                    ...v,
                                    artwork_url: t.artwork_url,
                                    duration_ms: t.duration_ms,
                                    ...(replaceQueue ? { fromCollection: true } : {}),
                                  },
                                ]
                              : [];
                          });
                          const collectionIds = ytQueue.map((v) => resolveOfficialYouTubeId(v.id));
                          openYouTube({
                            ...(ytQueue[0] ?? ytVideo),
                            queue: ytQueue.length ? ytQueue : [ytVideo],
                            queueName: 'Bài hát yêu thích',
                            replaceQueue,
                            ...(replaceQueue ? { deferAutoplay: true, collectionIds } : {}),
                          });
                          return;
                        }
                        playTrack(track, context, 'track_switched', queue);
                      }}
                      renderTrack={renderTrackRow}
                      activeQueueName={youtubeSelection?.queueName}
                      activePlaying={activePlaying}
                      onTogglePlayback={youtubeSelection ? () => youtubeControls.current?.toggle() : togglePlayback}
                    />
                  </Suspense>
                }
              />
              <Route path="/playlists" element={playlistsRouteElement} />
              <Route path="/playlists/:id" element={playlistsRouteElement} />

              <Route
                path="/login"
                element={
                  <Suspense fallback={<AuthRouteSkeleton />}>
                    <AuthPage
                      mode="login"
                      user={user}
                      onLogin={async (fields) => {
                        await account.login(fields);
                        showToast('Đã đăng nhập.');
                      }}
                      onRegister={async (fields) => {
                        await account.register(fields);
                        showToast('Đã tạo tài khoản.');
                      }}
                    />
                  </Suspense>
                }
              />
              <Route
                path="/register"
                element={
                  <Suspense fallback={<AuthRouteSkeleton />}>
                    <AuthPage
                      mode="register"
                      user={user}
                      registrationInviteRequired={account.registrationInviteRequired}
                      onLogin={async (fields) => {
                        await account.login(fields);
                        showToast('Đã đăng nhập.');
                      }}
                      onRegister={async (fields) => {
                        await account.register(fields);
                        showToast('Đã tạo tài khoản.');
                      }}
                    />
                  </Suspense>
                }
              />

              <Route
                path="/account"
                element={
                  user ? (
                    <Suspense fallback={<DetailHeroTracksSkeleton rows={4} label="Đang tải tài khoản" />}>
                      <AccountPage
                        key={user.id}
                        user={user}
                        onUpdateProfile={account.updateProfile}
                        onChangePassword={account.changePassword}
                        onDeleteTelemetry={async () => {
                          await telemetry.erase();
                          clearInteractionSignals(user.id);
                          clearInteractionSignals('guest');
                        }}
                        onLogout={async () => {
                          if (getPlaybackProfile().requireAuthForPlayback) {
                            player.clear();
                            closeYouTube();
                            resetJamState();
                            setCinemaOpen(false);
                            const existingPip = pipWindowRef.current;
                            if (existingPip && !existingPip.closed) {
                              try {
                                existingPip.close();
                              } catch {}
                            }
                            pipWindowRef.current = null;
                            setPipWindow(null);
                          }
                          clearInteractionSignals(user.id);
                          await account.logout();
                          showToast('Đã đăng xuất.');
                        }}
                      >
                        <DemoFavoritesImport onImport={account.importFavorites} />
                      </AccountPage>
                    </Suspense>
                  ) : (
                    <section
                      className="account-page"
                      style={{ maxWidth: '56rem', marginInline: 'auto' }}
                      aria-labelledby="signed-out-account-title"
                    >
                      <header className="account-page-header">
                        <h1 id="signed-out-account-title">Tài khoản</h1>
                      </header>
                      <p>
                        {account.sessionLoading
                          ? 'Đang kiểm tra phiên đăng nhập…'
                          : account.sessionError || 'Đăng nhập để quản lý hồ sơ và bài yêu thích.'}
                      </p>
                      <button type="button" className="account-primary btn-primary" onClick={goToLogin}>
                        Đăng nhập
                      </button>
                    </section>
                  )
                }
              />

              <Route
                path="/library"
                element={
                  <Suspense fallback={<DetailHeroTracksSkeleton rows={5} label="Đang tải thư viện" />}>
                    <LocalLibraryPage
                      tracks={localTracks}
                      onChange={replaceLocalTracks}
                      activeId={playerState.track?.id}
                      playing={playerState.playing}
                      loading={localLibraryLoading}
                      loadError={localLibraryError}
                      onTogglePlayback={togglePlayback}
                      onPlayTrack={(track, context, tracks) => playTrack(track, context, 'track_switched', tracks)}
                      onAddToQueue={appendToQueue}
                      onTrackRemoved={removeLibraryTrackFromQueue}
                      onNotify={showToast}
                    />
                  </Suspense>
                }
              />

              <Route
                path="/settings"
                element={
                  <Suspense fallback={<DetailHeroTracksSkeleton rows={4} label="Đang tải cài đặt" />}>
                    <SettingsPage
                      hasUser={Boolean(user)}
                      telemetry={telemetry}
                      extendedPlayer={extendedPlayer}
                      onExtendedPlayerChange={(checked) => {
                        setExtendedPlayer(checked);
                        if (!checked) {
                          removeDesktopPanel('lyrics');
                          closeAllMobileSheets();
                        }
                      }}
                      supportLink={supportLink}
                    />
                  </Suspense>
                }
              />

              <Route
                path="/analytics"
                element={
                  <Suspense fallback={<DetailHeroTracksSkeleton rows={6} label="Đang tải Analytics Studio" />}>
                    <AnalyticsStudioView />
                  </Suspense>
                }
              />
              <Route
                path="/studio"
                element={
                  <Suspense fallback={<DetailHeroTracksSkeleton rows={6} label="Đang tải Analytics Studio" />}>
                    <AnalyticsStudioView />
                  </Suspense>
                }
              />
              <Route
                path="/albums"
                element={
                  <Suspense fallback={<AlbumsGridSkeleton />}>
                    <AlbumsPage
                      onPlayAlbum={handlePlayAlbum}
                      onAddToQueue={(track, context) => appendToQueue(track, context)}
                    />
                  </Suspense>
                }
              />
              <Route
                path="/album/:id"
                element={
                  <Suspense fallback={<DetailHeroTracksSkeleton label="Đang tải album" />}>
                    <AlbumDetailView
                      onPlayTrack={handlePlayAlbumTrack}
                      onPlayQueue={(track, context, queue, replaceQueue) =>
                        handlePlayAlbumTrack(track, context, queue, replaceQueue)
                      }
                      onAddToQueue={(track, context) => appendToQueue(track, context)}
                      onTogglePlayback={handleToggleActivePlayback}
                      activeTrackId={activeTrack?.id ?? null}
                      activePlaying={activePlaying}
                    />
                  </Suspense>
                }
              />

              <Route
                path="/artist/:slug"
                element={
                  <Suspense fallback={<DetailHeroTracksSkeleton label="Đang tải hồ sơ nghệ sĩ" />}>
                    <ArtistPage
                      favorites={enrichedFavorites}
                      recentPlayed={recentPlayed}
                      localTracks={localTracks}
                      queueTracks={activeUpcoming.map((e) => e.track)}
                      activeTrack={activeTrack}
                      activeQueueName={youtubeSelection?.queueName}
                      activePlaying={activePlaying}
                      userId={currentOwnerId}
                      playlists={sidebarPlaylists}
                      onPlayArtistTracks={handlePlayArtistTracks}
                      onPlayAlbum={handlePlayAlbum}
                      onTogglePlayback={handleToggleActivePlayback}
                      onToggleFavorite={toggleFavorite}
                      onAddToQueue={(track, context) => appendToEndOfQueue(track, context)}
                      onRequireAuth={goToLogin}
                      onOpenShareStudio={(track) => {
                        setShareStudioTrack(track);
                        setShareStudioOpen(true);
                      }}
                      onNotify={showToast}
                    />
                  </Suspense>
                }
              />

              <Route
                path="/karaoke"
                element={
                  playbackProfile.requireAuthForPlayback && account.sessionLoading ? (
                    <DetailHeroTracksSkeleton rows={5} label="Đang kiểm tra phiên đăng nhập" />
                  ) : playbackProfile.requireAuthForPlayback && !user ? (
                    <div className="state-container" data-testid="karaoke-auth-gate">
                      <Mic2 size={40} color="var(--text-muted)" aria-hidden="true" />
                      <h2 className="state-title">Phòng thu Karaoke yêu cầu đăng nhập</h2>
                      <p className="state-desc">
                        Đăng nhập để mở phòng thu Karaoke chỉnh tone thời gian thực (-6..+6 bán cung), giảm giọng hát và lời bài hát đồng bộ.
                      </p>
                      <button type="button" className="btn-hero-play" onClick={goToLogin}>
                        Đăng nhập để mở Phòng thu Karaoke
                      </button>
                    </div>
                  ) : (
                    <Suspense fallback={<DetailHeroTracksSkeleton rows={5} label="Đang tải Karaoke Studio" />}>
                      <KaraokeStudioView
                        localTracks={localTracks}
                        activeTrack={activeTrack}
                        mainPlayerPlaying={activePlaying}
                        volume={audibleVolume}
                        onPauseMainPlayback={handlePauseMainPlayback}
                        onNotify={showToast}
                      />
                    </Suspense>
                  )
                }
              />

              <Route path="/jam/:code" element={null} />

              <Route
                path="*"
                element={
                  <div className="state-container">
                    <Disc3 size={40} color="var(--text-muted)" />
                    <h2 className="state-title">Không tìm thấy trang</h2>
                    <p className="state-desc">Đường dẫn này không tồn tại hoặc đã thay đổi.</p>
                    <Link to="/" className="btn-hero-play">
                      Về trang Khám phá
                    </Link>
                  </div>
                }
              />
            </Routes>
          </div>
        </main>
      </div>

      {/* Persistent Bottom Player */}
      <PlayerBar
        next={hasNext ? handleNext : undefined}
        prev={hasPrevious ? handlePrev : undefined}
        onTogglePlayback={handleToggleActivePlayback}
        checkingAvailability={false}
        canStartQueued={hasNext || radioPool.length > 0}
        queueCount={activeUpcoming.length}
        queueOpen={queueOpen}
        onToggleQueue={() => toggleRightPanel('queue')}
        onOpenMobileSheet={() => pushMobileSheet('now-playing')}
        nowPlayingOpen={nowPlayingPanelOpen}
        onToggleNowPlaying={() => toggleRightPanel('now-playing')}
        onToggleLyrics={() => toggleRightPanel('lyrics')}
        lyricsOpen={showLyricsRail}
        liked={currentLiked}
        onFavorite={favoriteCurrent}
        shuffle={youtubeSelection ? youtubeShuffle : queueState.shuffleOrder !== undefined}
        onToggleShuffle={toggleShuffle}
        repeat={repeat}
        onCycleRepeat={handleCycleRepeat}
        shortcutsEnabled={!isAuthScreen && !hasOpenMobileSheet}
        cinemaOpen={cinemaOpen}
        onToggleCinema={!isMobileViewport ? toggleCinemaStage : undefined}
        pipSupported={supportsDocumentPip && !isMobileViewport}
        pipOpen={Boolean(pipWindow)}
        onTogglePip={!isMobileViewport ? handleToggleDocumentPip : undefined}
        jamOpen={jamPanelOpen}
        jamActive={Boolean(jamRoom)}
        jamListenerLocked={isJamListener}
        onToggleJam={() => toggleRightPanel('jam')}
        youtube={youtubePlayback}
        onYouTubeSeek={activeSeek}
        onYouTubeVolume={handleVolumeChange}
        volume={audibleVolume}
        muted={muted}
        onVolumeChange={handleVolumeChange}
        onToggleMute={handleToggleMute}
      />

      {cinemaOpen && !isMobileViewport && activeTrack && (
        <Suspense fallback={null}>
          <CinemaStage
            track={activeTrack}
            playing={activePlaying}
            liked={currentLiked}
            onFavorite={favoriteCurrent}
            onTogglePlayback={handleToggleActivePlayback}
            prev={hasPrevious ? handlePrev : undefined}
            next={hasNext ? handleNext : undefined}
            shuffle={youtubeSelection ? youtubeShuffle : queueState.shuffleOrder !== undefined}
            onToggleShuffle={toggleShuffle}
            repeat={repeat}
            onCycleRepeat={handleCycleRepeat}
            onSeek={activeSeek}
            volume={audibleVolume}
            onVolumeChange={handleVolumeChange}
            onToggleMute={handleToggleMute}
            jamListenerLocked={isJamListener}
            onClose={closeCinemaStage}
          />
        </Suspense>
      )}

      {pipWindow && (
        <Suspense fallback={null}>
          <DocumentPipPlayer
            pipWindow={pipWindow}
            track={activeTrack}
            playing={activePlaying}
            liked={currentLiked}
            onFavorite={favoriteCurrent}
            onTogglePlayback={handleToggleActivePlayback}
            prev={hasPrevious ? handlePrev : undefined}
            next={hasNext ? handleNext : undefined}
            onSeek={activeSeek}
            shuffle={youtubeSelection ? youtubeShuffle : queueState.shuffleOrder !== undefined}
            repeat={repeat}
            onToggleShuffle={toggleShuffle}
            onCycleRepeat={handleCycleRepeat}
            volume={volume}
            muted={muted}
            onVolumeChange={handleVolumeChange}
            onToggleMute={handleToggleMute}
            upcomingTracks={activeUpcoming.slice(0, 15).map((entry) => ({ id: entry.id, track: entry.track }))}
            onSelectUpcomingTrack={handleQueuePlay}
            onOpenShareStudio={
              activeTrack
                ? () => {
                    try {
                      window.focus();
                    } catch {
                      // Ignore focus restriction on secondary window
                    }
                    setShareStudioTrack(activeTrack);
                    setShareStudioOpen(true);
                  }
                : undefined
            }
            jamListenerLocked={isJamListener}
            onPageHide={() => {
              pipWindowRef.current = null;
              setPipWindow(null);
            }}
          />
        </Suspense>
      )}

      {(shareStudioTrack || (shareStudioOpen && activeTrack)) && (
        <Suspense fallback={null}>
          <ShareStudioModal
            track={(shareStudioTrack ?? activeTrack)!}
            onClose={() => {
              setShareStudioOpen(false);
              setShareStudioTrack(null);
            }}
            onNotify={showToast}
          />
        </Suspense>
      )}

      {youtubeSelection && (
        <YouTubeEmbedPlayer
          key={
            youtubeSelection.playlist
              ? `playlist:${youtubeSelection.playlist.watchUrl ?? youtubeSelection.playlist.id}`
              : 'sw-queue'
          }
          audioOnly={playbackProfile.youtubeAudioOnly}
          selection={youtubeSelection}
          volume={audibleVolume}
          onClose={closeYouTube}
          playing={youtubePlayback?.playing}
          queueOpen={false}
          onPlayback={updateYouTubePlayback}
          controls={youtubeControls}
          autoplayPool={youtubeAutoplayPool}
          continuous={!isJamListener}
          repeat={repeat}
          onEnded={isJamListener ? undefined : handleYouTubeEnded}
          seenHistoryRef={youtubeSeenHistoryRef}
          unavailableIdsRef={youtubeUnavailableIdsRef}
        />
      )}

      {/* Unified Right Panel Shell (Queue · Lyrics · Add to Playlist · Jam) */}
      <div
        className="right-panel-backdrop"
        data-open={effectiveDesktopStack.length > 0 ? 'true' : 'false'}
        aria-hidden="true"
        onClick={closeRightPanel}
      />
      <aside
        ref={rightPanelRef}
        className="right-panel-shell"
        data-mode={effectiveRightPanelMode}
        data-open={effectiveDesktopStack.length > 0 ? 'true' : 'false'}
        aria-label={
          effectiveRightPanelMode === 'now-playing'
            ? 'Đang phát'
            : effectiveRightPanelMode === 'queue'
              ? 'Hàng đợi'
              : effectiveRightPanelMode === 'lyrics'
                ? 'Lời bài hát'
                : effectiveRightPanelMode === 'playlist-add'
                  ? 'Thêm vào danh sách phát'
                  : effectiveRightPanelMode === 'jam'
                    ? 'Nghe chung'
                    : 'Khung phụ'
        }
        inert={effectiveDesktopStack.length === 0 ? true : undefined}
      >
        <div className="right-panel-inner">
          <button
            type="button"
            className="rp-sheet-handle"
            aria-label="Kéo xuống hoặc chạm để đóng"
            onPointerDown={handleRightPanelHandlePointerDown}
            onPointerMove={handleRightPanelHandlePointerMove}
            onPointerUp={handleRightPanelHandlePointerUp}
            onPointerCancel={handleRightPanelHandlePointerCancel}
            onClick={handleRightPanelHandleClick}
          >
            <span aria-hidden="true" />
          </button>
          {!isMobileViewport
            && !isAuthScreen
            && [
              ...effectiveDesktopStack.map((id, idx) => ({
                id,
                state: 'open' as const,
                depth: effectiveDesktopStack.length - 1 - idx,
                zIndex: 10 + idx * 10,
              })),
              ...closingDesktopPanels
                .filter((item) => !effectiveDesktopStack.includes(item.id))
                .map((item) => ({
                  id: item.id,
                  state: 'closing' as const,
                  depth: 0,
                  zIndex: item.zIndex,
                })),
            ].map((panel) => {
              const isTop = panel.state === 'open' && panel.depth === 0;
              return (
                <div
                  key={panel.id}
                  className="desktop-panel-layer"
                  data-panel-id={panel.id}
                  data-sheet-state={panel.state}
                  data-entered={panel.state === 'closing' || enteredDesktopPanels[panel.id] ? 'true' : 'false'}
                  data-stack-depth={panel.depth}
                  style={{ zIndex: panel.zIndex }}
                  inert={!isTop ? true : undefined}
                  aria-hidden={!isTop ? true : undefined}
                >
                  {panel.id === 'now-playing' && (
                    <NowPlayingPanel
                      track={activeTrack}
                      sourceName={youtubeSelection?.queueName || activeTrack?.album || 'Đang phát'}
                      liked={currentLiked}
                      onToggleFavorite={favoriteCurrent}
                      nextEntry={activeUpcoming[0] ?? null}
                      onPlayNextEntry={handleQueuePlay}
                      onOpenQueue={() => pushDesktopPanel('queue')}
                      onOpenLyrics={() => pushDesktopPanel('lyrics')}
                      onOpenCinema={openCinemaStage}
                      onOpenShareStudio={() => setShareStudioOpen(true)}
                      onNotify={showToast}
                      onBack={canGoBackDesktopPanel ? popDesktopPanel : undefined}
                      onClose={closeAllDesktopPanels}
                    />
                  )}

                  {panel.id === 'queue' && (
                    <QueuePanel
                      embedded
                      isMobile={false}
                      current={currentTrack}
                      upcoming={activeUpcoming}
                      playing={activePlaying}
                      collectionName={youtubeSelection?.queueName}
                      userId={user?.id ?? null}
                      onRequireAuth={goToLogin}
                      onBack={canGoBackDesktopPanel ? popDesktopPanel : undefined}
                      onClose={closeAllDesktopPanels}
                      onPlay={handleQueuePlay}
                      onReorder={reorderQueuedTrack}
                      onRemove={removeQueuedTrack}
                      onPlayRecent={handleQueuePlayRecent}
                      recentPlayed={recentPlayed}
                      favorites={favorites}
                      onToggleFavorite={toggleFavorite}
                      onPlayNext={(track) => playNextInQueue(track, { context_type: 'queue' })}
                      onNavigate={(to) => navigate(to)}
                      onNotify={showToast}
                      onTogglePlayback={handleToggleActivePlayback}
                      shuffle={youtubeSelection ? youtubeShuffle : queueState.shuffleOrder !== undefined}
                      onToggleShuffle={toggleShuffle}
                      repeat={repeat}
                      onCycleRepeat={handleCycleRepeat}
                    />
                  )}

                  {panel.id === 'lyrics' && (
                    <section className="lyrics-rail" id="desktop-lyrics" aria-labelledby="lyrics-rail-heading">
                      <header className="lyrics-rail-header">
                        {canGoBackDesktopPanel && (
                          <button
                            type="button"
                            className="rp-back-btn"
                            aria-label="Quay lại bảng trước"
                            title="Quay lại"
                            onClick={popDesktopPanel}
                          >
                            <ArrowLeft size={16} aria-hidden="true" />
                          </button>
                        )}
                        <div className="lyrics-rail-title-wrap">
                          <h2 id="lyrics-rail-heading">Lời bài hát</h2>
                          {activeTrack && (
                            <p title={`${activeTrack.title}${activeTrack.artist ? ` • ${activeTrack.artist}` : ''}`}>
                              {activeTrack.title}
                              {activeTrack.artist ? ` • ${activeTrack.artist}` : ''}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn-icon sp-queue-close-btn"
                          onClick={closeAllDesktopPanels}
                          aria-label="Đóng lời bài hát"
                          title="Đóng (Esc)"
                        >
                          <X size={18} aria-hidden="true" />
                        </button>
                      </header>
                      <SyncedLyricsView
                        embedded
                        track={activeTrack}
                        onSeek={activeSeek}
                        onOpenShareStudio={activeTrack ? () => setShareStudioOpen(true) : undefined}
                        onRequireAuth={goToLogin}
                      />
                    </section>
                  )}

                  {panel.id === 'playlist-add' && (
                    <AddToPlaylistPanel
                      userId={currentOwnerId}
                      playlist={activeAddPlaylist}
                      favorites={favorites}
                      onBack={canGoBackDesktopPanel ? popDesktopPanel : undefined}
                      onClose={closeAllDesktopPanels}
                      onNotify={showToast}
                      onPlaylistUpdated={() => setSidebarPlaylists(readPersonalPlaylists(currentOwnerId))}
                    />
                  )}

                  {panel.id === 'jam' && (
                    <Suspense
                      fallback={
                        <section className="now-playing-panel" aria-label="Đang tải phòng Nghe chung">
                          <div className="np-body">
                            <span className="sw-skeleton" style={{ height: '140px', borderRadius: '12px' }} />
                            <span className="sw-skeleton" style={{ height: '96px', borderRadius: '12px' }} />
                          </div>
                        </section>
                      }
                    >
                      <JamPanel
                        room={jamRoom}
                        participantId={jamSession?.participantId ?? null}
                        isHost={isJamHost}
                        audioUnlocked={jamAudioUnlocked}
                        hasLocalTrackWarning={hostHasLocalTrackWarning}
                        defaultDisplayName={defaultJamDisplayName}
                        initialJoinCode={pendingJamInviteCode}
                        requestCooldownUntilMs={jamRequestCooldownUntilMs}
                        curatedTracks={allSearchableTracks}
                        busy={jamBusy}
                        error={jamError}
                        incomingReactions={jamReactions}
                        userId={user?.id ?? null}
                        favorites={favorites}
                        playlists={sidebarPlaylists}
                        enrichTrack={enrichTrackMeta}
                        onCreateRoom={handleCreateJamRoom}
                        onJoinRoom={handleJoinJamRoom}
                        onLeaveRoom={handleLeaveJamRoom}
                        onUnlockAudio={handleUnlockJamAudio}
                        onResyncNow={handleResyncJamListener}
                        onContributeTrack={handleContributeJamTrack}
                        onModerateRequest={handleModerateJamRequest}
                        onWithdrawRequest={handleWithdrawJamRequest}
                        onPlayUpcomingAt={handleJamPlayUpcomingAt}
                        onMoveUpcomingToNext={handleJamMoveUpcomingToNext}
                        onRemoveUpcomingAt={handleJamRemoveUpcomingAt}
                        onToggleFavorite={toggleFavorite}
                        onNavigate={(to) => navigate(to)}
                        onRequireAuth={goToLogin}
                        onKickMember={handleKickJamMember}
                        onSendReaction={handleSendJamReaction}
                        onNotify={showToast}
                        onBack={canGoBackDesktopPanel ? popDesktopPanel : undefined}
                        onClose={closeAllDesktopPanels}
                      />
                    </Suspense>
                  )}
                </div>
              );
            })}
        </div>
      </aside>

      <CommandPaletteSearch
        isOpen={paletteOpen}
        onClose={closePalette}
        recentSearches={recentSearchTerms}
        onRemoveRecent={removeRecentSearch}
        albums={CURATED_ALBUMS}
        curatedTracks={allSearchableTracks}
        libraryTracks={libraryTracksList}
        onPlayTrack={(track, context, explicitQueue) => playTrack(track, context, 'track_switched', explicitQueue)}
        onPlayYouTube={openYouTube}
        onPlayAlbum={handlePlayAlbum}
        onAddToQueue={(track) => appendToEndOfQueue(track, { context_type: 'search_results' })}
        onOpenAlbum={(albumId) => navigate(`/album/${albumId}`)}
        onOpenArtist={handleOpenArtist}
      />

      {/* Mobile Navigation Bar (4 items) */}
      <nav className="mobile-nav" aria-label="Điều hướng trên điện thoại">
        <NavLink to="/" end onClick={() => setMobileLibraryOpen(false)}>
          <Home size={22} aria-hidden="true" />
          <span>Khám phá</span>
        </NavLink>
        <NavLink to="/search" onClick={() => setMobileLibraryOpen(false)}>
          <Search size={22} aria-hidden="true" />
          <span>Tìm kiếm</span>
        </NavLink>
        <NavLink
          to="/albums"
          className={({ isActive }) => (isActive || pathname.startsWith('/album/') ? 'active' : undefined)}
          onClick={() => setMobileLibraryOpen(false)}
        >
          <Disc3 size={22} aria-hidden="true" />
          <span>Album</span>
        </NavLink>
        <button
          type="button"
          className={`mobile-nav-lib-btn${
            mobileLibraryOpen
            || pathname.startsWith('/favorites')
            || pathname.startsWith('/library')
            || pathname.startsWith('/playlists')
            || pathname.startsWith('/karaoke')
              ? ' active'
              : ''
          }`}
          aria-expanded={mobileLibraryOpen}
          aria-controls="mobile-library-sheet"
          onClick={() => {
            setMobileGuestAuthPrompt(false);
            setMobileLibraryOpen((prev) => !prev);
          }}
        >
          <Library size={22} aria-hidden="true" />
          <span>Thư viện</span>
        </button>
      </nav>

      {/* Mobile Library Full-Screen Tab View */}
      {mobileLibraryOpen && (
        <section id="mobile-library-sheet" className="mobile-library-sheet" aria-label="Thư viện">
          <header className="mobile-library-header">
            <div className="mobile-library-title-wrap">
              <Link
                to={user ? '/account' : '/login'}
                className="mobile-lib-avatar"
                aria-label={user ? 'Tài khoản' : 'Đăng nhập'}
                onClick={() => setMobileLibraryOpen(false)}
              >
                {user ? ((user.displayName || user.email || 'U').trim().charAt(0).toUpperCase() || 'U') : 'S'}
              </Link>
              <h2>Thư viện</h2>
            </div>
            <div className="mobile-library-actions">
              <button
                type="button"
                className="mobile-lib-icon-btn"
                aria-label="Tìm trong Thư viện"
                aria-expanded={mobileLibSearchOpen}
                onClick={() => {
                  setMobileLibSearchOpen((prev) => {
                    if (prev) setMobileLibQuery('');
                    return !prev;
                  });
                }}
              >
                <Search size={20} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="mobile-lib-icon-btn"
                aria-label="Tạo danh sách phát"
                title="Tạo danh sách phát"
                onClick={() => {
                  if (!user) {
                    setMobileGuestAuthPrompt((prev) => !prev);
                    return;
                  }
                  setMobileLibraryOpen(false);
                  handleSidebarCreatePlaylist();
                }}
              >
                <Plus size={22} aria-hidden="true" />
              </button>
            </div>
          </header>

          {mobileLibSearchOpen && (
            <div className="mobile-lib-search-bar">
              <Search size={16} aria-hidden="true" />
              <input
                type="search"
                value={mobileLibQuery}
                aria-label="Tìm trong Thư viện"
                placeholder="Tìm trong Thư viện..."
                autoFocus
                onChange={(event) => setMobileLibQuery(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    setMobileLibQuery('');
                    setMobileLibSearchOpen(false);
                  }
                }}
              />
              <button
                type="button"
                className="mobile-lib-search-clear"
                aria-label={mobileLibQuery ? 'Xóa từ khóa' : 'Đóng tìm kiếm'}
                onClick={() => {
                  if (mobileLibQuery) {
                    setMobileLibQuery('');
                  } else {
                    setMobileLibSearchOpen(false);
                  }
                }}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>
          )}

          {mobileGuestAuthPrompt && !user && (
            <div className="mobile-library-auth-prompt">
              <p>Đăng nhập để tạo và lưu danh sách phát của riêng bạn.</p>
              <div className="sidebar-auth-popover-actions">
                <button type="button" className="btn-secondary" onClick={() => setMobileGuestAuthPrompt(false)}>
                  Để sau
                </button>
                <button type="button" className="btn-primary" onClick={goToLogin}>
                  Đăng nhập
                </button>
              </div>
            </div>
          )}

          <div
            className="sidebar-lib-chips mobile-library-chips"
            role="group"
            aria-label="Lọc mục Thư viện trên điện thoại"
          >
            {sidebarCategory !== 'all' && (
              <button
                type="button"
                className="sidebar-chip-reset"
                aria-label="Xóa bộ lọc Thư viện"
                onClick={() => setSidebarCategory('all')}
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
            {SIDEBAR_FILTER_CHIPS.filter((chip) => sidebarCategory === 'all' || sidebarCategory === chip.id).map(
              (chip) => {
                const isActive = sidebarCategory === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    className={`sidebar-chip${isActive ? ' is-active' : ''}`}
                    aria-pressed={isActive}
                    onClick={() => setSidebarCategory((prev) => (prev === chip.id ? 'all' : chip.id))}
                  >
                    {chip.label}
                  </button>
                );
              },
            )}
          </div>

          <div className="mobile-library-controls">
            <button
              type="button"
              className="mobile-lib-sort-btn"
              aria-label={`Sắp xếp: ${sidebarSortMode === 'recent' ? 'Gần đây' : 'Tên A–Z'}`}
              onClick={() => setSidebarSortMode((prev) => (prev === 'recent' ? 'alpha' : 'recent'))}
            >
              <ArrowUpDown size={14} aria-hidden="true" />
              <span>{sidebarSortMode === 'recent' ? 'Gần đây' : 'Tên A–Z'}</span>
            </button>
            <button
              type="button"
              className="mobile-lib-view-btn"
              aria-label={mobileLibView === 'list' ? 'Chuyển sang dạng lưới' : 'Chuyển sang dạng danh sách'}
              aria-pressed={mobileLibView === 'grid'}
              onClick={() => setMobileLibView((prev) => (prev === 'list' ? 'grid' : 'list'))}
            >
              {mobileLibView === 'list' ? (
                <LayoutGrid size={17} aria-hidden="true" />
              ) : (
                <List size={17} aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="mobile-library-scroll">
            {hasVisibleMobileItems ? (
              <ul key={mobileLibView} className={`mobile-lib-list${mobileLibView === 'grid' ? ' is-grid' : ''}`}>
                {showMobilePinnedFavorites && (
                  <li className={`mobile-lib-row${pathname.startsWith('/favorites') ? ' active' : ''}`}>
                    <NavLink
                      to="/favorites"
                      className="mobile-lib-item"
                      onClick={() => setMobileLibraryOpen(false)}
                    >
                      <span className="mobile-lib-art is-favorites" aria-hidden="true">
                        <Heart size={mobileLibView === 'grid' ? 32 : 22} fill="#ffffff" color="#ffffff" />
                      </span>
                      <span className="mobile-lib-meta">
                        <strong className="mobile-lib-name">Bài hát yêu thích</strong>
                        <small className="mobile-lib-sub">
                          <Pin size={11} aria-hidden="true" />
                          <span>Danh sách • {favorites.length} bài hát</span>
                        </small>
                      </span>
                    </NavLink>
                  </li>
                )}

                {showMobilePinnedLocal && (
                  <li className={`mobile-lib-row${pathname.startsWith('/library') ? ' active' : ''}`}>
                    <NavLink to="/library" className="mobile-lib-item" onClick={() => setMobileLibraryOpen(false)}>
                      <span className="mobile-lib-art is-local" aria-hidden="true">
                        <Library size={mobileLibView === 'grid' ? 32 : 22} strokeWidth={2.2} />
                      </span>
                      <span className="mobile-lib-meta">
                        <strong className="mobile-lib-name">Thư viện cục bộ</strong>
                        <small className="mobile-lib-sub">
                          <Pin size={11} aria-hidden="true" />
                          <span>Tệp của bạn • {localTracks.length} bài hát</span>
                        </small>
                      </span>
                    </NavLink>
                  </li>
                )}

                {showMobilePinnedKaraoke && (
                  <li className={`mobile-lib-row${pathname.startsWith('/karaoke') ? ' active' : ''}`}>
                    <NavLink
                      to="/karaoke"
                      className="mobile-lib-item mobile-lib-karaoke-link"
                      onClick={() => setMobileLibraryOpen(false)}
                    >
                      <span className="mobile-lib-art is-karaoke" aria-hidden="true">
                        <Mic2 size={mobileLibView === 'grid' ? 32 : 22} strokeWidth={2.2} />
                      </span>
                      <span className="mobile-lib-meta">
                        <strong className="mobile-lib-name">Karaoke Studio</strong>
                        <small className="mobile-lib-sub">
                          <Pin size={11} aria-hidden="true" />
                          <span>Chỉnh tone &amp; Video Karaoke</span>
                        </small>
                      </span>
                    </NavLink>
                  </li>
                )}

                {user
                  && showMobilePlaylistItems
                  && filteredMobilePlaylists.map((pl) => {
                    const isActive = activeSidebarPlaylistId
                      ? activeSidebarPlaylistId === pl.id
                      : pathname === '/playlists' && sidebarPlaylists[0]?.id === pl.id;
                    return (
                      <li key={pl.id} className={`mobile-lib-row${isActive ? ' active' : ''}`}>
                        <Link
                          to={`/playlists?id=${encodeURIComponent(pl.id)}`}
                          className="mobile-lib-item"
                          onClick={() => setMobileLibraryOpen(false)}
                        >
                          <span className="mobile-lib-art" aria-hidden="true">
                            <PlaylistCoverArtwork
                              videos={pl.videos}
                              variant={mobileLibView === 'grid' ? 'hero' : 'thumb'}
                            />
                          </span>
                          <span className="mobile-lib-meta">
                            <strong className="mobile-lib-name">{pl.name}</strong>
                            <small className="mobile-lib-sub">Danh sách phát • {pl.videos.length} bài hát</small>
                          </span>
                        </Link>
                      </li>
                    );
                  })}

                {showMobileSavedFallback && (
                  <li className={`mobile-lib-row${pathname.startsWith('/playlists') ? ' active' : ''}`}>
                    <NavLink
                      to="/playlists"
                      className="mobile-lib-item"
                      onClick={() => setMobileLibraryOpen(false)}
                    >
                      <span className="mobile-lib-art" aria-hidden="true">
                        <ListMusic size={mobileLibView === 'grid' ? 32 : 22} />
                      </span>
                      <span className="mobile-lib-meta">
                        <strong className="mobile-lib-name">Danh sách đã lưu</strong>
                        <small className="mobile-lib-sub">Danh sách phát • Cá nhân</small>
                      </span>
                    </NavLink>
                  </li>
                )}
              </ul>
            ) : (
              <p className="sidebar-pl-empty">Không tìm thấy mục phù hợp.</p>
            )}

            {account.sessionLoading && !user && showMobilePlaylistItems && !mobileLibQuery.trim() && (
              <SidebarLibrarySkeleton rows={3} />
            )}

            {!account.sessionLoading && !user && showMobilePlaylistItems && !mobileLibQuery.trim() && (
              <div className="sidebar-pl-guest-card mobile-lib-guest-card">
                <strong>Tạo danh sách phát đầu tiên</strong>
                <p>Lưu bài hát yêu thích và đồng bộ trên mọi thiết bị.</p>
                <button type="button" className="sidebar-pl-guest-cta" onClick={goToLogin}>
                  Đăng nhập
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Mobile Layered Sheet Stack (NowPlaying · Lyrics · Queue · AddToPlaylist · Jam) */}
      {!isAuthScreen
        && [
          ...mobileSheetStack.map((id, idx) => ({
            id,
            state: 'open' as const,
            depth: mobileSheetStack.length - 1 - idx,
            zIndex: 200 + idx * 10,
          })),
          ...closingMobileSheets
            .filter((item) => !mobileSheetStack.includes(item.id))
            .map((item) => ({
              id: item.id,
              state: 'closing' as const,
              depth: 0,
              zIndex: item.zIndex,
            })),
        ].map((sheet) => (
          <div
            key={sheet.id}
            className={`mobile-sheet-layer${sheet.id === 'now-playing' ? ' is-full-sheet' : ''}`}
            data-sheet-id={sheet.id}
            data-sheet-state={sheet.state}
            data-entered={sheet.state === 'closing' || enteredMobileSheets[sheet.id] ? 'true' : 'false'}
            data-stack-depth={sheet.depth}
            style={{ zIndex: sheet.zIndex }}
            inert={sheet.state === 'closing' ? true : undefined}
            aria-hidden={sheet.state === 'closing' ? true : undefined}
          >
            <div
              className="mobile-sheet-backdrop"
              aria-hidden="true"
              onClick={() => {
                if (sheet.state === 'open' && sheet.depth === 0) popMobileSheet();
              }}
            />
            <div className="mobile-sheet-surface" ref={(el) => bindMobileSheetSurface(sheet.id, el)}>
              <button
                type="button"
                className="rp-sheet-handle"
                aria-label="Kéo xuống hoặc chạm để đóng"
                onPointerDown={(event) => handleMobileSheetHandlePointerDown(event, sheet)}
                onPointerMove={(event) => handleMobileSheetHandlePointerMove(event, sheet.id)}
                onPointerUp={(event) => handleMobileSheetHandlePointerUp(event, sheet.id)}
                onPointerCancel={() => handleMobileSheetHandlePointerCancel(sheet.id)}
                onClick={(event) => handleMobileSheetHandleClick(event, sheet)}
              >
                <span aria-hidden="true" />
              </button>

              {sheet.id === 'now-playing' && (
                <NowPlayingSheet
                  isOpen
                  onClose={popMobileSheet}
                  next={hasNext ? handleNext : undefined}
                  prev={hasPrevious ? handlePrev : undefined}
                  onTogglePlayback={youtubeSelection ? () => youtubeControls.current?.toggle() : togglePlayback}
                  liked={currentLiked}
                  onFavorite={favoriteCurrent}
                  currentTrack={activeTrack}
                  playing={activePlaying}
                  onSeek={activeSeek}
                  nextTrack={activeUpcoming[0]?.track ?? null}
                  onPlayNextTrack={
                    activeUpcoming[0]
                      ? () => handleQueuePlay(activeUpcoming[0].id)
                      : hasNext
                        ? handleNext
                        : undefined
                  }
                  loading={youtubeSelection ? Boolean(youtubePlayback?.loading) : playerState.phase === 'loading'}
                  error={youtubeSelection ? (youtubePlayback?.error ?? null) : playerState.error}
                  onRetry={youtubeSelection ? () => youtubeControls.current?.toggle() : () => player.toggle()}
                  shuffle={youtubeSelection ? youtubeShuffle : queueState.shuffleOrder !== undefined}
                  onToggleShuffle={toggleShuffle}
                  repeat={repeat}
                  onCycleRepeat={handleCycleRepeat}
                  sourceLabel={youtubeSelection?.queueName}
                  onOpenLyrics={() => pushMobileSheet('lyrics')}
                  onOpenQueue={() => pushMobileSheet('queue')}
                  jamActive={Boolean(jamRoom)}
                  jamListenerLocked={isJamListener}
                  onOpenJam={() => pushMobileSheet('jam')}
                  onOpenShareStudio={activeTrack ? () => setShareStudioOpen(true) : undefined}
                  userId={currentOwnerId}
                  playlists={sidebarPlaylists}
                  onRequireAuth={goToLogin}
                  onOpenPlaylists={(plId) => {
                    closeAllMobileSheets();
                    navigate(plId ? `/playlists?id=${encodeURIComponent(plId)}` : '/playlists');
                  }}
                  onOpenAlbum={(albumId) => {
                    closeAllMobileSheets();
                    navigate(`/album/${albumId}`);
                  }}
                  onOpenArtist={(artistHref) => {
                    closeAllMobileSheets();
                    navigate(artistHref);
                  }}
                  onDismissSheets={closeAllMobileSheets}
                  onNotify={showToast}
                  onPlaylistChanged={() => setSidebarPlaylists(readPersonalPlaylists(currentOwnerId))}
                />
              )}

              {sheet.id === 'queue' && (
                <QueuePanel
                  embedded
                  isMobile
                  current={currentTrack}
                  upcoming={activeUpcoming}
                  playing={activePlaying}
                  collectionName={youtubeSelection?.queueName}
                  userId={user?.id ?? null}
                  onRequireAuth={goToLogin}
                  onClose={popMobileSheet}
                  onOpenLyrics={() => pushMobileSheet('lyrics')}
                  onPlay={handleQueuePlay}
                  onReorder={reorderQueuedTrack}
                  onRemove={removeQueuedTrack}
                  onPlayRecent={handleQueuePlayRecent}
                  recentPlayed={recentPlayed}
                  favorites={favorites}
                  onToggleFavorite={toggleFavorite}
                  onPlayNext={(track) => playNextInQueue(track, { context_type: 'queue' })}
                  onNavigate={(to) => {
                    closeAllMobileSheets();
                    navigate(to);
                  }}
                  onNotify={showToast}
                  onTogglePlayback={youtubeSelection ? () => youtubeControls.current?.toggle() : togglePlayback}
                  shuffle={youtubeSelection ? youtubeShuffle : queueState.shuffleOrder !== undefined}
                  onToggleShuffle={toggleShuffle}
                  repeat={repeat}
                  onCycleRepeat={handleCycleRepeat}
                />
              )}

              {sheet.id === 'lyrics' && (
                <section className="lyrics-rail" id="mobile-lyrics" aria-labelledby="mobile-lyrics-heading">
                  <header className="lyrics-rail-header">
                    <div className="lyrics-rail-title-wrap">
                      <h2 id="mobile-lyrics-heading">Lời bài hát</h2>
                      {activeTrack && (
                        <p title={`${activeTrack.title}${activeTrack.artist ? ` • ${activeTrack.artist}` : ''}`}>
                          {activeTrack.title}
                          {activeTrack.artist ? ` • ${activeTrack.artist}` : ''}
                        </p>
                      )}
                    </div>
                    <div className="sp-queue-nav-actions">
                      <button
                        type="button"
                        className="sp-queue-mobile-switch-btn"
                        onClick={() => pushMobileSheet('queue')}
                        aria-label="Mở hàng đợi"
                        title="Hàng đợi"
                      >
                        <ListMusic size={18} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="btn-icon sp-queue-close-btn"
                        onClick={popMobileSheet}
                        aria-label="Đóng lời bài hát"
                        title="Đóng (Esc)"
                      >
                        <X size={18} aria-hidden="true" />
                      </button>
                    </div>
                  </header>
                  <SyncedLyricsView
                    embedded
                    track={activeTrack}
                    onSeek={activeSeek}
                    onOpenShareStudio={activeTrack ? () => setShareStudioOpen(true) : undefined}
                    onRequireAuth={goToLogin}
                  />
                </section>
              )}

              {sheet.id === 'playlist-add' && (
                <AddToPlaylistPanel
                  userId={currentOwnerId}
                  playlist={activeAddPlaylist}
                  favorites={favorites}
                  onClose={popMobileSheet}
                  onNotify={showToast}
                  onPlaylistUpdated={() => setSidebarPlaylists(readPersonalPlaylists(currentOwnerId))}
                />
              )}

              {sheet.id === 'jam' && (
                <Suspense
                  fallback={
                    <section className="now-playing-panel" aria-label="Đang tải phòng Nghe chung">
                      <div className="np-body">
                        <span className="sw-skeleton" style={{ height: '140px', borderRadius: '12px' }} />
                        <span className="sw-skeleton" style={{ height: '96px', borderRadius: '12px' }} />
                      </div>
                    </section>
                  }
                >
                  <JamPanel
                    room={jamRoom}
                    participantId={jamSession?.participantId ?? null}
                    isHost={isJamHost}
                    audioUnlocked={jamAudioUnlocked}
                    hasLocalTrackWarning={hostHasLocalTrackWarning}
                    defaultDisplayName={defaultJamDisplayName}
                    initialJoinCode={pendingJamInviteCode}
                    requestCooldownUntilMs={jamRequestCooldownUntilMs}
                    curatedTracks={allSearchableTracks}
                    busy={jamBusy}
                    error={jamError}
                    incomingReactions={jamReactions}
                    userId={user?.id ?? null}
                    favorites={favorites}
                    playlists={sidebarPlaylists}
                    enrichTrack={enrichTrackMeta}
                    onCreateRoom={handleCreateJamRoom}
                    onJoinRoom={handleJoinJamRoom}
                    onLeaveRoom={handleLeaveJamRoom}
                    onUnlockAudio={handleUnlockJamAudio}
                    onResyncNow={handleResyncJamListener}
                    onContributeTrack={handleContributeJamTrack}
                    onModerateRequest={handleModerateJamRequest}
                    onWithdrawRequest={handleWithdrawJamRequest}
                    onPlayUpcomingAt={handleJamPlayUpcomingAt}
                    onMoveUpcomingToNext={handleJamMoveUpcomingToNext}
                    onRemoveUpcomingAt={handleJamRemoveUpcomingAt}
                    onToggleFavorite={toggleFavorite}
                    onNavigate={(to) => navigate(to)}
                    onRequireAuth={goToLogin}
                    onKickMember={handleKickJamMember}
                    onSendReaction={handleSendJamReaction}
                    onNotify={showToast}
                    onBack={mobileSheetStack.length >= 2 ? popMobileSheet : undefined}
                    onClose={popMobileSheet}
                  />
                </Suspense>
              )}
            </div>
          </div>
        ))}

      {/* Sidebar Playlist Context Menu */}
      {sidebarMenu && user && (
        <div
          ref={sidebarMenuRef}
          className="sp-ctx-menu"
          role="menu"
          {...(supportsPopover ? { popover: 'auto' as const } : {})}
          aria-label={`Tùy chọn cho ${sidebarMenu.playlist.name}`}
          style={{ left: `${sidebarMenuCoords.left}px`, top: `${sidebarMenuCoords.top}px` }}
          onToggle={(event) => {
            if ((event as unknown as { newState?: string }).newState === 'closed') {
              setSidebarMenu(null);
            }
          }}
          onKeyDown={handleSidebarMenuKeyDown}
        >
          <button
            type="button"
            className="sp-ctx-item"
            role="menuitem"
            disabled={sidebarMenu.playlist.videos.length === 0}
            onClick={() => {
              const target = sidebarMenu.playlist;
              closeSidebarMenu(false);
              const tracks = target.videos.map((v) => playlistItemToTrack(v, target.name));
              handlePlayPlaylistTracks(tracks, target.name, 0, true);
            }}
          >
            <Play size={15} aria-hidden="true" />
            <span>Phát tất cả</span>
          </button>

          <button
            type="button"
            className="sp-ctx-item"
            role="menuitem"
            disabled={sidebarMenu.playlist.videos.length === 0}
            onClick={() => {
              const target = sidebarMenu.playlist;
              closeSidebarMenu(false);
              handleAddPlaylistToQueue(target);
            }}
          >
            <ListPlus size={15} aria-hidden="true" />
            <span>Thêm vào hàng đợi</span>
          </button>

          <button
            type="button"
            className="sp-ctx-item"
            role="menuitem"
            onClick={() => {
              const target = sidebarMenu.playlist;
              closeSidebarMenu(false);
              navigate(`/playlists?id=${encodeURIComponent(target.id)}&edit=1`);
            }}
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
              const target = sidebarMenu.playlist;
              closeSidebarMenu(false);
              handleSidebarDeletePlaylist(target);
            }}
          >
            <Trash2 size={15} aria-hidden="true" />
            <span>Xóa danh sách phát</span>
          </button>
        </div>
      )}

      {/* Toast Notice */}
      {toastNotice && (
        <div
          className={`toast-notice${toastNotice.actionLabel ? ' has-action' : ''}`}
          role="status"
          aria-live="polite"
          onMouseEnter={() => setToastPaused(true)}
          onMouseLeave={() => setToastPaused(false)}
          onFocusCapture={() => setToastPaused(true)}
          onBlurCapture={() => setToastPaused(false)}
        >
          <CheckCircle size={16} className="toast-icon" aria-hidden="true" />
          <span className="toast-message">{toastNotice.message}</span>
          {toastNotice.actionLabel && toastNotice.onAction && (
            <button
              type="button"
              className="toast-action-btn"
              onClick={() => {
                const action = toastNotice.onAction;
                setToastNotice(null);
                setToastPaused(false);
                action?.();
              }}
            >
              {toastNotice.actionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
