import { Suspense, lazy, useCallback, useLayoutEffect, useRef, useState, useEffect, useMemo, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { NavLink, Route, Routes, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowUpDown,
  AudioLines,
  ChevronLeft,
  ChevronRight,
  Home,
  LayoutGrid,
  List,
  ListFilter,
  ListPlus,
  ListStart,
  Disc3,
  Heart,
  Library,
  MoreHorizontal,
  Pencil,
  Pin,
  Play,
  Plus,
  Search,
  Settings,
  Music,
  CheckCircle,
  Trash2,
  X,
  ListMusic,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen
} from 'lucide-react';
import type { EndReason, Track, PlaybackContext } from '@swmusic/contracts';
import { player } from './player/engine';
import { playbackProgressStore, useDiscretePlayerState } from './player/playbackProgressStore';
import { PlayerBar } from './components/PlayerBar';
import { QueuePanel } from './components/QueuePanel';
import { NowPlayingSheet } from './components/NowPlayingSheet';
import { NowPlayingPanel } from './components/NowPlayingPanel';
import { EqualizerBars } from './components/EqualizerBars';
import { SyncedLyricsView } from './components/SyncedLyricsView';
import { DiscoveryView } from './components/DiscoveryView';
import type { AlbumDetailData } from './components/AlbumDetailView';
import type { ToastInput } from './components/YouTubePlaylistsPage';
import { AddToPlaylistPanel } from './components/AddToPlaylistPanel';
import { computeFloatingMenuCoords, PlaylistCoverArtwork } from './components/PlaylistArtwork';
import {
  preloadYouTubeIframeApi,
  YouTubeEmbedPlayer,
  type YouTubeControls,
  type YouTubePlayback,
} from './components/YouTubeEmbedPlayer';
import { CommandPaletteSearch } from './components/CommandPaletteSearch';
import { TopbarSearch } from './components/TopbarSearch';
import {
  AlbumsGridSkeleton,
  AuthRouteSkeleton,
  DetailHeroTracksSkeleton,
  SearchSkeleton,
  SidebarLibrarySkeleton,
  TopbarAccountSkeleton,
} from './components/PageSkeletons';

const AuthPage = lazy(() => import('./components/AuthPage').then((m) => ({ default: m.AuthPage })));
const AccountPage = lazy(() => import('./components/AccountPage').then((m) => ({ default: m.AccountPage })));
const DemoFavoritesImport = lazy(() => import('./components/DemoFavoritesImport').then((m) => ({ default: m.DemoFavoritesImport })));
const LocalLibraryPage = lazy(() => import('./components/LocalLibraryPage').then((m) => ({ default: m.LocalLibraryPage })));
const FavoritesPage = lazy(() => import('./components/FavoritesPage').then((m) => ({ default: m.FavoritesPage })));
const AnalyticsStudioView = lazy(() => import('./components/AnalyticsStudioView').then((m) => ({ default: m.AnalyticsStudioView })));
const AlbumDetailView = lazy(() => import('./components/AlbumDetailView').then((m) => ({ default: m.AlbumDetailView })));
const AlbumsPage = lazy(() => import('./components/AlbumsPage').then((m) => ({ default: m.AlbumsPage })));
const YouTubePlaylistsPage = lazy(() => import('./components/YouTubePlaylistsPage').then((m) => ({ default: m.YouTubePlaylistsPage })));
const SearchResultsPage = lazy(() => import('./components/SearchResultsPage').then((m) => ({ default: m.SearchResultsPage })));
const SettingsPage = lazy(() => import('./components/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const ArtistPage = lazy(() => import('./components/ArtistPage').then((m) => ({ default: m.ArtistPage })));
const CinemaStage = lazy(() => import('./components/CinemaStage').then((m) => ({ default: m.CinemaStage })));
const DocumentPipPlayer = lazy(() => import('./components/DocumentPipPlayer').then((m) => ({ default: m.DocumentPipPlayer })));
const JamPanel = lazy(() => import('./components/JamPanel').then((m) => ({ default: m.JamPanel })));
const ShareStudioModal = lazy(() => import('./components/ShareStudioModal').then((m) => ({ default: m.ShareStudioModal })));
import {
  buildSearchableCatalogTracks,
  RECENT_SEARCH_KEY,
  readRichRecentSearches,
  stripRedundantArtistPrefix,
  upsertRichRecentSearch,
  type RichRecentSearch,
} from './components/useUnifiedSearch';
import { AttributionBadge } from './components/AttributionBadge';
import { listLocalTracks, type LocalTrack } from './player/localLibrary';
import { appendQueue, appendToEndQueue, currentIndex, deleteFromQueue, editUpcoming, insertNextQueue, selectQueue, upcomingEntries, type QueueEntry, type QueueTrack } from './player/playbackQueue';
import { audioRadioContext, audioRadioPool, buildComprehensiveRadioPool, extendAudioRadioQueue, licensedAudioContext, startAudioRadioQueue } from './player/audioRadio';
import { nextQueueEntry, nextRepeatMode, previousQueueEntry, setQueueShuffle, type RepeatMode, type TransportQueue } from './player/queueTransport';
import { useTelemetryConsent } from './analytics/useTelemetryConsent';
import { getOpenCatalogTrack, normalizeMusicQuery } from './data/openCatalog';
import { ALL_HOT_TRACKS, ALL_CURATED_SHELVES } from './data/curatedTracks';
import { CURATED_ALBUMS, albumTracksToAllPlayable } from './data/curatedAlbums';
import { youtubeCuratedSongPool } from './data/youtubeDiscoveryCatalog';
import {
  cleanMusicTitle,
  youtubeTrackSelection,
  resolveOfficialYouTubeId,
  isInAppTrack,
  toYouTubeTrack,
  type YouTubeSelection,
  type YouTubeVideo,
} from './player/trackSources';
import {
  createInstantPersonalPlaylist,
  deletePersonalPlaylist,
  playlistItemToTrack,
  readPersonalPlaylists,
  restorePersonalPlaylist,
  subscribePersonalPlaylists,
  type UserPlaylist,
} from './player/personalPlaylists';
import { MAX_HISTORY, MAX_SEEN_HISTORY, TARGET_UPCOMING, shuffleYouTubeQueue, transitionYouTubeQueue } from './player/youtubeAutoplay';
import { saveInteractionSignal, clearInteractionSignals } from './player/personalRecommender';
import { clearMediaSession, syncMediaSession } from './player/mediaSession';
import { buildArtistProfilePath, getPrimaryArtistHref } from './player/artistDirectory';
import {
  cleanYouTubeChannelAuthor,
  createPendingSeekLock,
  doesTrackMatchPendingSeek,
  isPlaceholderYouTubeMeta,
  parseDeepLinkParams,
  resolveDeepLinkTrack,
  type PendingSeekLock,
} from './player/shareLinks';
import { useMvAutoSkip } from './player/mvSkipStore';
import {
  clearStoredJamSession,
  connectJamEventStream,
  isLocalJamUnsupportedTrack,
  JamListenerSyncGuard,
  normalizeJamCodeInput,
  prepareTrackForJamSync,
  readSavedJamGuestName,
  readStoredJamSession,
  resolveJamTrackKey,
  stampJamSnapshot,
  writeSavedJamGuestName,
  writeStoredJamSession,
  type JamReactionEvent,
  type JamReactionKind,
  type JamRoomSnapshot,
  type StoredJamSession,
} from './player/jamClient';
import { useAccountState } from './account/useAccountState';

type ToastNoticeState = {
  id: number;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  durationMs: number;
};

type SidebarPlaylistMenuState = {
  playlist: UserPlaylist;
  anchorRect?: { left: number; right: number; top: number; bottom: number };
  point?: { x: number; y: number };
  triggerEl: HTMLButtonElement | null;
};

const supportsPopover = typeof HTMLElement !== 'undefined'
  && Object.hasOwn(HTMLElement.prototype, 'popover')
  && !/jsdom|happy-dom/i.test(navigator.userAgent ?? '');
const queueSessionKey = 'swmusic.queue_session.v1';
const lastPlaybackKey = 'swmusic.last_playback.v1';

function readRecentPlayedForAccount(ownerId: string | null): Track[] {
  try {
    const accountKey = `swmusic.recently_played.${ownerId ?? 'guest'}`;
    const stored = localStorage.getItem(accountKey)
      ?? (!ownerId ? localStorage.getItem('swmusic.recently_played') : null);
    if (!stored) return [];
    const parsed = JSON.parse(stored) as Track[];
    return Array.isArray(parsed) ? parsed.filter((track) => track && typeof track.id === 'string') : [];
  } catch {
    return [];
  }
}

function loadSavedQueue(): TransportQueue {
  try {
    const saved = localStorage.getItem(queueSessionKey);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed?.entries) && parsed.entries.length > 0) {
        return {
          entries: parsed.entries,
          currentId: parsed.currentId,
          shuffleOrder: parsed.shuffleOrder
        };
      }
    }
  } catch {
    // Storage unavailable or disabled
  }
  return { entries: [] };
}
const supportEmail = import.meta.env.VITE_SUPPORT_EMAIL?.trim();
const supportLink = supportEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(supportEmail) ? `mailto:${supportEmail}` : undefined;

export { toYouTubeTrack };

const CURATED_JUNK_REGEX = /tuy[eể]n\s*t[aậ]p|li[eê]n\s*kh[uú]c|\b\d+\s*b[aà]i|top\s*\d+|\bkaraoke\b|beat\s*chu[aâ]n|mashup|nonstop/i;

const fullAutoplayPool: YouTubeVideo[] = (() => {
  const shelfTracks = ALL_CURATED_SHELVES.flatMap((s) => s.tracks);
  const albumTracks = CURATED_ALBUMS.flatMap((a) => albumTracksToAllPlayable(a.tracks ?? [], a.cover_url));
  const curatedPoolTracks = youtubeCuratedSongPool.map((v) => toYouTubeTrack(v, (v.duration_ms ?? 210000) / 1000));
  const seen = new Set<string>();
  const list: YouTubeVideo[] = [];
  for (const track of [...ALL_HOT_TRACKS, ...shelfTracks, ...albumTracks, ...curatedPoolTracks]) {
    if (track.provider !== 'youtube' && !track.youtube_id) continue;
    if (!track.title || CURATED_JUNK_REGEX.test(track.title)) continue;
    const video = youtubeTrackSelection(track);
    if (!video) continue;
    const normId = resolveOfficialYouTubeId(video.id);
    if (!seen.has(normId)) {
      seen.add(normId);
      list.push({
        ...video,
        id: normId,
        artwork_url: track.artwork_url ?? `https://i.ytimg.com/vi/${normId}/hqdefault.jpg`,
        duration_ms: track.duration_ms
      });
    }
  }
  return list;
})();
const youtubeAutoplayPool = fullAutoplayPool;
const licensedAudio = audioRadioPool([]);
const trackIdentity = (track: Track) => `${normalizeMusicQuery(track.title)}|${normalizeMusicQuery(track.artist)}`;

export default function App() {
  const location = useLocation();
  const { pathname, search } = location;
  const navigate = useNavigate();
  const appRef = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLElement>(null);
  const isAuthScreen = pathname === '/login' || pathname === '/register';

  // Search state
  const [query, setQuery] = useState('');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [recentSearches, setRecentSearches] = useState<RichRecentSearch[]>(readRichRecentSearches);
  const recentSearchTerms = useMemo(() => recentSearches.map((entry) => entry.query), [recentSearches]);
  const urlSearchQuery = useMemo(() => (pathname === '/search' ? new URLSearchParams(search).get('q') ?? '' : ''), [pathname, search]);

  // Auth & UI state
  type DesktopPanelId = 'now-playing' | 'queue' | 'lyrics' | 'playlist-add' | 'jam';
  type RightPanelMode = 'none' | DesktopPanelId;
  type ClosingDesktopPanel = { id: DesktopPanelId; zIndex: number };
  const [desktopPanelStack, setDesktopPanelStack] = useState<DesktopPanelId[]>([]);
  const [closingDesktopPanels, setClosingDesktopPanels] = useState<ClosingDesktopPanel[]>([]);
  const [enteredDesktopPanels, setEnteredDesktopPanels] = useState<Partial<Record<DesktopPanelId, boolean>>>({});
  const desktopPanelStackRef = useRef<DesktopPanelId[]>(desktopPanelStack);
  desktopPanelStackRef.current = desktopPanelStack;
  const desktopCloseTimersRef = useRef<Partial<Record<DesktopPanelId, number>>>({});
  const [addPanelPlaylistId, setAddPanelPlaylistId] = useState<string | null>(null);
  type SidebarMode = 'collapsed' | 'default' | 'expanded';
  type SidebarCategory = 'all' | 'playlists' | 'favorites' | 'local';
  type SidebarSortMode = 'recent' | 'alpha';
  const SIDEBAR_STORAGE_KEY = 'sw_sidebar_state_v1';
  const DEFAULT_SIDEBAR_WIDTH = 284;
  const MIN_SIDEBAR_WIDTH = 284;
  const MAX_SIDEBAR_WIDTH = 420;
  const SIDEBAR_COLLAPSE_SNAP_WIDTH = 230;
  const SIDEBAR_FILTER_CHIPS: ReadonlyArray<{ id: Exclude<SidebarCategory, 'all'>; label: string }> = [
    { id: 'playlists', label: 'Playlist' },
    { id: 'favorites', label: 'Yêu thích' },
    { id: 'local', label: 'Cục bộ' },
  ];
  const [sidebarPrefs, setSidebarPrefs] = useState<{ mode: SidebarMode; width: number }>(() => {
    try {
      const raw = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { mode?: string; width?: number };
        const mode: SidebarMode = parsed.mode === 'collapsed' || parsed.mode === 'expanded' || parsed.mode === 'default'
          ? parsed.mode
          : 'default';
        const width = typeof parsed.width === 'number' && Number.isFinite(parsed.width)
          ? Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, Math.round(parsed.width)))
          : DEFAULT_SIDEBAR_WIDTH;
        return { mode, width };
      }
    } catch {}
    return { mode: 'default', width: DEFAULT_SIDEBAR_WIDTH };
  });
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const sidebarModeRef = useRef<SidebarMode>(sidebarPrefs.mode);
  sidebarModeRef.current = sidebarPrefs.mode;
  const rightPanelModeRef = useRef<RightPanelMode>(desktopPanelStack[desktopPanelStack.length - 1] ?? 'none');
  rightPanelModeRef.current = desktopPanelStack[desktopPanelStack.length - 1] ?? 'none';
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const lastLoggedTrackRef = useRef<{ trackId: string; userId: string | null; sessionKey: string } | null>(null);
  const [recentPlayedState, setRecentPlayedState] = useState<{ ownerId: string | null; tracks: Track[] }>(() => ({
    ownerId: null,
    tracks: readRecentPlayedForAccount(null),
  }));

  // YouTube audio-only playback state (persistent queue & seen history across track switches)
  const [youtubeSelection, setYoutubeSelection] = useState<YouTubeSelection | null>(null);
  const [youtubePlayback, setYoutubePlayback] = useState<YouTubePlayback | null>(null);
  const youtubeControls = useRef<YouTubeControls | null>(null);
  const youtubeActiveRef = useRef<boolean>(false);
  const youtubeSeenHistoryRef = useRef<string[]>([]);
  const youtubeUnavailableIdsRef = useRef<Set<string>>(new Set());
  const youtubeQueueStateRef = useRef<{ queue: YouTubeVideo[]; index: number }>({ queue: [], index: 0 });
  const youtubePlayReqSeqRef = useRef<number>(0);
  const youtubeSelectionRef = useRef<YouTubeSelection | null>(null);
  youtubeSelectionRef.current = youtubeSelection;
  const youtubePlaybackRef = useRef<YouTubePlayback | null>(null);
  youtubePlaybackRef.current = youtubePlayback;
  const repeatRef = useRef<RepeatMode>(repeat);
  repeatRef.current = repeat;
  const [youtubeShuffle, setYoutubeShuffle] = useState(false);
  const youtubeShuffleRef = useRef(false);
  youtubeShuffleRef.current = youtubeShuffle;
  const youtubeShuffleOrderRef = useRef<readonly string[] | undefined>(undefined);
  const pendingSeekRef = useRef<PendingSeekLock | null>(null);
  const [cinemaOpen, setCinemaOpen] = useState(false);
  const cinemaOpenPathnameRef = useRef<string>(pathname);
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const pipWindowRef = useRef<Window | null>(null);
  pipWindowRef.current = pipWindow;
  const supportsDocumentPip = typeof window !== 'undefined' && 'documentPictureInPicture' in window;
  const [shareStudioOpen, setShareStudioOpen] = useState(false);
  const [shareStudioTrack, setShareStudioTrack] = useState<Track | null>(null);

  // SW Live Jam state (tab-isolated via sessionStorage)
  const [jamSession, setJamSession] = useState<StoredJamSession | null>(() => readStoredJamSession());
  const jamSessionRef = useRef<StoredJamSession | null>(jamSession);
  jamSessionRef.current = jamSession;
  const [jamRoom, setJamRoom] = useState<JamRoomSnapshot | null>(null);
  const jamRoomRef = useRef<JamRoomSnapshot | null>(null);
  jamRoomRef.current = jamRoom;
  const [jamAudioUnlocked, setJamAudioUnlocked] = useState<boolean>(false);
  const jamAudioUnlockedRef = useRef<boolean>(false);
  jamAudioUnlockedRef.current = jamAudioUnlocked;
  const [jamBusy, setJamBusy] = useState(false);
  const [jamError, setJamError] = useState<string | null>(null);
  const [jamReactions, setJamReactions] = useState<JamReactionEvent[]>([]);
  const [pendingJamInviteCode, setPendingJamInviteCode] = useState<string | null>(null);
  const [jamRequestCooldownUntilMs, setJamRequestCooldownUntilMs] = useState<number>(0);
  const isJamListenerRef = useRef<boolean>(false);
  const jamSyncDispatchingRef = useRef<boolean>(false);
  const showToastRef = useRef<(message: string) => void>(() => {});
  const jamSyncGuardRef = useRef<JamListenerSyncGuard>(new JamListenerSyncGuard());
  const jamAddedByRef = useRef<Map<string, string>>(new Map());
  const jamProcessedReqIdsRef = useRef<Set<string>>(new Set());
  const jamHostSyncTimerRef = useRef<number | null>(null);
  const jamHostLastSyncMsRef = useRef<number>(0);
  const lastSyncedHostTrackIdRef = useRef<string | null>(null);
  const jamListenerPendingPauseRef = useRef<string | null>(null);

  // Unified volume state across the app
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

  const syncYouTubeQueue = useCallback((
    nextQueue: YouTubeVideo[],
    playbackPatch?: Partial<YouTubePlayback>,
    syncOpts?: { skipRefill?: boolean }
  ) => {
    youtubeQueueStateRef.current = {
      queue: nextQueue,
      index: youtubeQueueStateRef.current.index,
    };
    setYoutubeSelection((prev) => (prev ? { ...prev, queue: nextQueue } : prev));
    setYoutubePlayback((prev) => (prev ? { ...prev, queue: nextQueue, ...playbackPatch } : prev));
    youtubeControls.current?.syncQueue?.(nextQueue, syncOpts);
  }, []);

  const openYouTube = useCallback((selection: YouTubeSelection) => {
    if (isJamListenerRef.current && !jamSyncDispatchingRef.current) {
      showToastRef.current(
        'Bạn đang nghe chung trong phòng — hãy đề xuất bài hát cho chủ phòng hoặc rời phòng để nghe riêng.',
      );
      return;
    }
    if (
      pendingSeekRef.current
      && !doesTrackMatchPendingSeek({ id: selection.id, youtube_id: selection.id, provider: 'youtube' }, pendingSeekRef.current)
    ) {
      pendingSeekRef.current = null;
    }
    youtubeActiveRef.current = true;
    player.pause();
    const nextPlayReqId = ++youtubePlayReqSeqRef.current;

    const curSel = youtubeSelectionRef.current;
    const curPlay = youtubePlaybackRef.current;
    const hasActiveQueueSession = Boolean(curSel && !curSel.playlist);
    const activeQueue = hasActiveQueueSession
      ? (youtubeQueueStateRef.current.queue.length
          ? youtubeQueueStateRef.current.queue
          : (curPlay?.queue ?? curSel?.queue ?? (curSel ? [curSel] : [])))
      : [];
    const activeIndex = hasActiveQueueSession
      ? Math.max(0, Math.min(youtubeQueueStateRef.current.index ?? curPlay?.index ?? 0, Math.max(0, activeQueue.length - 1)))
      : 0;

    let finalSelection: YouTubeSelection;
    let finalQueue: YouTubeVideo[] | undefined;

    if (selection.playlist) {
      finalSelection = {
        ...selection,
        playRequestId: nextPlayReqId,
      };
      finalQueue = selection.queue ? [...selection.queue] : undefined;
      youtubeQueueStateRef.current = { queue: finalQueue ?? [], index: 0 };
    } else {
      const transitioned = transitionYouTubeQueue({
        currentQueue: activeQueue,
        currentSlot: activeIndex,
        hasActiveSession: hasActiveQueueSession,
        selection,
        pool: youtubeAutoplayPool,
        seenHistory: youtubeSeenHistoryRef.current,
        unavailableIds: youtubeUnavailableIdsRef.current,
        continuous: true,
        repeat: repeatRef.current,
        targetUpcoming: TARGET_UPCOMING,
        maxHistory: MAX_HISTORY,
        maxSeenHistory: MAX_SEEN_HISTORY,
      });
      youtubeSeenHistoryRef.current = transitioned.seenHistory;
      let nextQueue = transitioned.queue;
      const nextSlot = transitioned.currentSlot;
      if (youtubeShuffleRef.current && (selection.replaceQueue === true || !hasActiveQueueSession)) {
        const shuffled = shuffleYouTubeQueue(nextQueue, nextSlot, true);
        nextQueue = shuffled.queue;
        youtubeShuffleOrderRef.current = shuffled.shuffleOrder;
      }
      youtubeQueueStateRef.current = { queue: nextQueue, index: nextSlot };
      finalQueue = nextQueue;
      const resolvedHead = nextQueue[nextSlot] ?? selection;
      finalSelection = {
        ...selection,
        ...resolvedHead,
        queue: nextQueue,
        queueName: selection.replaceQueue ? selection.queueName : (selection.queueName ?? curSel?.queueName),
        deferAutoplay: transitioned.deferAutoplayActive,
        playRequestId: nextPlayReqId,
      };
    }

    const nextCount = (finalQueue?.length ?? 0) || 1;
    const nextIndex = selection.playlist ? 0 : youtubeQueueStateRef.current.index;
    playbackProgressStore.reset();
    setYoutubePlayback({
      video: finalSelection,
      playing: false,
      ready: false,
      loading: true,
      volume: audibleVolume,
      position: 0,
      duration: 0,
      count: nextCount,
      index: nextIndex,
      canContinue: Boolean(!selection.playlist && repeatRef.current === 'off'),
      error: null,
      errorCode: null,
      blockedUrl: null,
      queue: finalQueue,
    });
    setYoutubeSelection(finalSelection);
  }, [audibleVolume]);

  const closeYouTube = useCallback(() => {
    youtubeActiveRef.current = false;
    youtubeControls.current?.pause();
    youtubeQueueStateRef.current = { queue: [], index: 0 };
    youtubeShuffleOrderRef.current = undefined;
    youtubeShuffleRef.current = false;
    setYoutubeShuffle(false);
    setYoutubeSelection(null);
    setYoutubePlayback(null);
    const snap = player.getSnapshot();
    if (snap.track) {
      playbackProgressStore.setProgress({ position: snap.position, duration: snap.duration });
    } else {
      playbackProgressStore.reset();
    }
  }, []);

  const updateYouTubePlayback = useCallback((patch: Partial<YouTubePlayback>) => {
    if (!youtubeActiveRef.current) return;
    if (patch.position !== undefined || patch.duration !== undefined) {
      playbackProgressStore.setProgress({
        position: patch.position,
        duration: patch.duration,
      });
    }
    if (patch.video) {
      const curSel = youtubeSelectionRef.current;
      const hadCollection = Boolean(
        curSel?.queueName && (
          curSel.deferAutoplay
          || curSel.fromCollection
          || curSel.collectionIds?.length
          || curSel.queue?.some((item) => item.fromCollection)
        )
      );
      if (hadCollection && curSel) {
        const activeQueue = patch.queue ?? youtubeQueueStateRef.current.queue;
        const activeIdx = typeof patch.index === 'number' ? patch.index : youtubeQueueStateRef.current.index;
        const slotVideo = activeQueue[activeIdx];
        const normId = resolveOfficialYouTubeId(patch.video.id);
        const inOriginalCollection = Boolean(
          curSel.collectionIds?.some((cid) => resolveOfficialYouTubeId(cid) === normId)
        );
        const isAutoplayOutOfCollection = (patch.video.fromCollection === false || slotVideo?.fromCollection === false)
          && !patch.video.manual
          && !slotVideo?.manual
          && !inOriginalCollection;
        if (isAutoplayOutOfCollection) {
          const clearedSel: YouTubeSelection = { ...curSel, queueName: undefined };
          youtubeSelectionRef.current = clearedSel;
          setYoutubeSelection(clearedSel);
        }
      }
    }
    setYoutubePlayback((prev) => {
      if (!prev) return null;
      const hasDiscreteChange =
        (patch.video !== undefined && patch.video !== prev.video) ||
        (patch.playing !== undefined && patch.playing !== prev.playing) ||
        (patch.ready !== undefined && patch.ready !== prev.ready) ||
        (patch.loading !== undefined && patch.loading !== prev.loading) ||
        (patch.volume !== undefined && patch.volume !== prev.volume) ||
        (patch.count !== undefined && patch.count !== prev.count) ||
        (patch.index !== undefined && patch.index !== prev.index) ||
        (patch.canContinue !== undefined && patch.canContinue !== prev.canContinue) ||
        (patch.error !== undefined && patch.error !== prev.error) ||
        (patch.errorCode !== undefined && patch.errorCode !== prev.errorCode) ||
        (patch.blockedUrl !== undefined && patch.blockedUrl !== prev.blockedUrl) ||
        (patch.queue !== undefined && patch.queue !== prev.queue);

      if (patch.queue !== undefined || patch.index !== undefined) {
        youtubeQueueStateRef.current = {
          queue: patch.queue ?? youtubeQueueStateRef.current.queue,
          index: typeof patch.index === 'number' ? patch.index : youtubeQueueStateRef.current.index,
        };
      }
      if (!hasDiscreteChange) {
        return prev;
      }
      const { position: _pos, duration: _dur, ...discretePatch } = patch;
      return { ...prev, ...discretePatch };
    });
  }, []);

  const insertManualYouTubeVideo = useCallback((manualVideo: YouTubeVideo, atFront: boolean): boolean => {
    const curSel = youtubeSelectionRef.current;
    if (!curSel) return false;
    const curPlay = youtubePlaybackRef.current;
    const curQueue = youtubeQueueStateRef.current.queue.length
      ? youtubeQueueStateRef.current.queue
      : (curPlay?.queue ?? curSel.queue ?? [curSel]);
    const curIdx = curPlay?.index ?? youtubeQueueStateRef.current.index ?? 0;
    const cleanTargetId = resolveOfficialYouTubeId(manualVideo.id);
    const sanitizedQueue = atFront
      ? curQueue.filter((item, idx) => idx <= curIdx || item.manual === true || resolveOfficialYouTubeId(item.id) !== cleanTargetId)
      : curQueue;
    let insertIdx = curIdx + 1;
    if (!atFront) {
      while (insertIdx < sanitizedQueue.length && sanitizedQueue[insertIdx]?.manual) insertIdx++;
    }
    const nextQueue = [...sanitizedQueue.slice(0, insertIdx), manualVideo, ...sanitizedQueue.slice(insertIdx)];
    syncYouTubeQueue(nextQueue, { count: nextQueue.length });
    return true;
  }, [syncYouTubeQueue]);

  const account = useAccountState();
  const telemetry = useTelemetryConsent(account.user?.id);
  const [toastNotice, setToastNotice] = useState<ToastNoticeState | null>(null);
  const [toastPaused, setToastPaused] = useState(false);
  const toastSeqRef = useRef(0);
  type MobileSheetId = 'now-playing' | 'lyrics' | 'queue' | 'playlist-add' | 'jam';
  type ClosingMobileSheet = { id: MobileSheetId; zIndex: number };
  const checkMobileViewport = () => (
    typeof window !== 'undefined'
    && ((typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 768px)').matches)
      || (window.innerWidth || 1024) <= 768)
  );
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
  const isMobileSheetOpen = mobileSheetStack.includes('now-playing');
  const hasOpenMobileSheet = mobileSheetStack.length > 0;
  const [mobileLibraryOpen, setMobileLibraryOpen] = useState(false);
  const [mobileGuestAuthPrompt, setMobileGuestAuthPrompt] = useState(false);
  const [mobileLibSearchOpen, setMobileLibSearchOpen] = useState(false);
  const [mobileLibQuery, setMobileLibQuery] = useState('');
  const [mobileLibView, setMobileLibView] = useState<'list' | 'grid'>('list');
  const rightPanelRef = useRef<HTMLElement>(null);
  const rpDragRef = useRef<{ pointerId: number; startY: number; startTime: number; lastDy: number; dragged: boolean } | null>(null);
  const clearSheetCloseTimer = useCallback((id: MobileSheetId) => {
    const timer = sheetCloseTimersRef.current[id];
    if (timer !== undefined) {
      window.clearTimeout(timer);
      delete sheetCloseTimersRef.current[id];
    }
  }, []);
  useEffect(() => () => {
    (Object.keys(sheetCloseTimersRef.current) as MobileSheetId[]).forEach(clearSheetCloseTimer);
  }, [clearSheetCloseTimer]);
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
  const pushMobileSheet = useCallback((id: MobileSheetId) => {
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
  }, [clearSheetCloseTimer]);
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
  const goToLogin = useCallback(() => {
    closeAllMobileSheets();
    setMobileLibraryOpen(false);
    setMobileGuestAuthPrompt(false);
    setPaletteOpen(false);
    const existingFrom = (location.state as { from?: string } | null)?.from;
    const from = isAuthScreen ? (existingFrom ?? '/') : `${pathname}${search}`;
    navigate('/login', { state: { from } });
  }, [closeAllMobileSheets, isAuthScreen, location.state, navigate, pathname, search]);
  const [localTracks, setLocalTracks] = useState<LocalTrack[]>([]);

  const allCuratedSongs = useMemo(() => {
    const shelfTracks = ALL_CURATED_SHELVES.flatMap((s) => s.tracks);
    const albumTracks = CURATED_ALBUMS.flatMap((a) => albumTracksToAllPlayable(a.tracks ?? [], a.cover_url));
    const unique = new Map<string, Track>();
    for (const t of [...ALL_HOT_TRACKS, ...shelfTracks, ...albumTracks]) {
      if (t.youtube_id || t.stream_url) {
        const key = t.youtube_id || t.id;
        if (!unique.has(key)) unique.set(key, t);
      }
    }
    return [...unique.values()];
  }, []);

  const radioPool = useMemo(
    () => buildComprehensiveRadioPool(localTracks, allCuratedSongs),
    [localTracks, allCuratedSongs]
  );
  const nativePool = useMemo(
    () => [...licensedAudio, ...localTracks].filter(isInAppTrack),
    [localTracks]
  );
  const audioById = useMemo(
    () => new Map([...licensedAudio, ...localTracks].filter(isInAppTrack).map((track) => [track.id, track])),
    [localTracks]
  );
  const localByIdentity = useMemo(() => new Map(radioPool.filter((track) => track.localFile)
    .map((track) => [trackIdentity(track), track])), [radioPool]);
  const resolveAudio = useCallback((track: Track) => audioById.get(track.id)
    ?? getOpenCatalogTrack(track.id)
    ?? (track.provider === 'youtube' ? localByIdentity.get(trackIdentity(track)) : undefined)
    ?? (
      isInAppTrack(track)
      && !track.youtube_id
      && !track.id.startsWith('yt-')
      && !track.id.startsWith('local:')
      && typeof track.stream_url === 'string'
      && /^https:\/\//i.test(track.stream_url)
        ? track
        : undefined
    ), [audioById, localByIdentity]);
  const [localLibraryLoading, setLocalLibraryLoading] = useState(true);
  const [localLibraryError, setLocalLibraryError] = useState('');
  const playerState = useDiscretePlayerState();
  const effectiveDesktopStack = isAuthScreen ? [] : desktopPanelStack;
  const effectiveRightPanelMode: RightPanelMode = effectiveDesktopStack[effectiveDesktopStack.length - 1] ?? 'none';
  const canGoBackDesktopPanel = effectiveDesktopStack.length >= 2;
  const nowPlayingPanelOpen = effectiveRightPanelMode === 'now-playing';
  const queueOpen = effectiveRightPanelMode === 'queue' || mobileSheetStack.includes('queue');
  const showLyricsRail = effectiveRightPanelMode === 'lyrics' || mobileSheetStack.includes('lyrics');
  const isPlaylistAddOpen = effectiveRightPanelMode === 'playlist-add' || mobileSheetStack.includes('playlist-add');
  const jamPanelOpen = effectiveRightPanelMode === 'jam' || mobileSheetStack.includes('jam');
  const [extendedPlayer, setExtendedPlayer] = useState(false);

  const clearDesktopCloseTimer = useCallback((id: DesktopPanelId) => {
    const timer = desktopCloseTimersRef.current[id];
    if (timer !== undefined) {
      window.clearTimeout(timer);
      delete desktopCloseTimersRef.current[id];
    }
  }, []);

  useEffect(() => () => {
    (Object.keys(desktopCloseTimersRef.current) as DesktopPanelId[]).forEach(clearDesktopCloseTimer);
  }, [clearDesktopCloseTimer]);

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

  const pushDesktopPanel = useCallback((id: DesktopPanelId) => {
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
  }, [clearDesktopCloseTimer]);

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

  const removeDesktopPanel = useCallback((id: DesktopPanelId) => {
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
  }, [clearDesktopCloseTimer]);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, JSON.stringify(sidebarPrefs));
    } catch {}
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

  const handleSidebarResizeStart = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const resizerEl = event.currentTarget;
    try { resizerEl.setPointerCapture(event.pointerId); } catch {}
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
  }, [sidebarPrefs.width]);

  const handleSidebarResizeReset = useCallback(() => {
    setSidebarPrefs({ mode: 'default', width: DEFAULT_SIDEBAR_WIDTH });
  }, []);

  // Favorites state
  const { user } = account;
  const favorites = account.favorites;
  const currentOwnerId = user?.id ?? null;
  const prevRecentOwnerRef = useRef<string | null>(currentOwnerId);
  const [sidebarPlaylists, setSidebarPlaylists] = useState<UserPlaylist[]>(() => readPersonalPlaylists(currentOwnerId));
  useEffect(() => {
    setSidebarPlaylists(readPersonalPlaylists(currentOwnerId));
    return subscribePersonalPlaylists(currentOwnerId, setSidebarPlaylists);
  }, [currentOwnerId]);
  const recentPlayed = recentPlayedState.ownerId === currentOwnerId
    ? recentPlayedState.tracks
    : readRecentPlayedForAccount(currentOwnerId);

  useEffect(() => {
    setRecentPlayedState({
      ownerId: currentOwnerId,
      tracks: readRecentPlayedForAccount(currentOwnerId),
    });
  }, [currentOwnerId]);
  const queueRef = useRef<TransportQueue>(loadSavedQueue());
  const [queueState, setQueueState] = useState(queueRef.current);
  const updateQueue = useCallback((update: (queue: TransportQueue) => TransportQueue) => {
    const nextQueue = update(queueRef.current);
    if (nextQueue === queueRef.current) return;
    queueRef.current = nextQueue;
    setQueueState(nextQueue);
  }, []);

  // Persist queue state to localStorage
  useEffect(() => {
    if (queueState.entries.length === 0) return;
    try {
      const serializable = {
        entries: queueState.entries.map((e) => ({
          id: e.id,
          context: e.context,
          manual: e.manual,
          ...(e.fromCollection !== undefined ? { fromCollection: e.fromCollection } : {}),
          track: {
            ...e.track,
            localFile: undefined,
            lyricLines: undefined
          }
        })),
        currentId: queueState.currentId,
        shuffleOrder: queueState.shuffleOrder
      };
      localStorage.setItem(queueSessionKey, JSON.stringify(serializable));
    } catch {}
  }, [queueState]);

  // Restore last played audio track on startup
  useEffect(() => {
    try {
      const savedPlayback = localStorage.getItem(lastPlaybackKey);
      if (savedPlayback) {
        const parsed = JSON.parse(savedPlayback);
        if (parsed?.track && !playerState.track && !youtubeSelection) {
          const initialPos = parsed.position || 0;
          const initialDur = parsed.duration || (parsed.track.duration_ms ? parsed.track.duration_ms / 1000 : 0);
          player.restoreTrack(parsed.track, initialPos);
          playbackProgressStore.setProgress({ position: initialPos, duration: initialDur });
        }
      }
    } catch {}
  }, []);

  // Bridge native HTMLAudioEngine progress to playbackProgressStore and throttle persistence
  // without storing position/duration inside App React state (60fps zero-tree-rerender).
  useEffect(() => {
    let lastPersistedBucket = -1;
    let lastPersistedTrackId: string | undefined;

    const syncNativeProgress = () => {
      const snap = player.getSnapshot();
      if (!youtubeActiveRef.current) {
        playbackProgressStore.setProgress({
          position: snap.position,
          duration: snap.duration,
        });
      }
      if (snap.track) {
        const bucket = Math.floor(snap.position / 5);
        if (lastPersistedTrackId !== snap.track.id || lastPersistedBucket !== bucket) {
          lastPersistedTrackId = snap.track.id;
          lastPersistedBucket = bucket;
          try {
            localStorage.setItem(lastPlaybackKey, JSON.stringify({
              track: {
                ...snap.track,
                localFile: undefined,
                lyricLines: undefined,
              },
              position: snap.position,
              duration: snap.duration,
            }));
          } catch {}
        }
      }
    };

    syncNativeProgress();
    return player.subscribe(syncNativeProgress);
  }, []);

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

  useEffect(() => {
    const currentUserId = user?.id ?? null;
    const current: Track | null =
      youtubeSelection && youtubePlayback?.video && youtubePlayback.playing === true
        ? toYouTubeTrack(youtubePlayback.video, playbackProgressStore.getSnapshot().duration)
        : playerState.track && playerState.playing
          ? playerState.track
          : null;
    const sessionKey = current
      ? (youtubeSelection
          ? `yt:${current.id}:${youtubeSelection.playRequestId ?? 0}`
          : `native:${current.id}:${queueState.currentId ?? ''}`)
      : '';

    if (prevRecentOwnerRef.current !== currentUserId) {
      prevRecentOwnerRef.current = currentUserId;
      if (current) {
        lastLoggedTrackRef.current = { trackId: current.id, userId: currentUserId, sessionKey };
        return;
      }
      lastLoggedTrackRef.current = null;
    }

    if (!current) return;
    if (
      lastLoggedTrackRef.current?.trackId === current.id
      && lastLoggedTrackRef.current?.userId === currentUserId
      && lastLoggedTrackRef.current?.sessionKey === sessionKey
    ) {
      return;
    }
    lastLoggedTrackRef.current = { trackId: current.id, userId: currentUserId, sessionKey };

    setRecentPlayedState((prev) => {
      const baseTracks = prev.ownerId === currentUserId
        ? prev.tracks
        : readRecentPlayedForAccount(currentUserId);
      const filtered = baseTracks.filter((t) => t.id !== current.id);
      const updated = [current, ...filtered].slice(0, 30);
      try {
        const accountKey = `swmusic.recently_played.${currentUserId ?? 'guest'}`;
        localStorage.setItem(accountKey, JSON.stringify(updated));
      } catch { }
      return { ownerId: currentUserId, tracks: updated };
    });
  }, [
    playerState.track?.id,
    playerState.playing,
    queueState.currentId,
    youtubeSelection?.id,
    youtubeSelection?.playRequestId,
    youtubePlayback?.video?.id,
    youtubePlayback?.playing,
    user?.id,
  ]);

  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
    setPaletteOpen(false);
    setMobileLibraryOpen(false);
    setMobileGuestAuthPrompt(false);
    if (pathname === '/search') setQuery(urlSearchQuery);
  }, [pathname, search, urlSearchQuery]);

  useEffect(() => {
    try { localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(recentSearches)); } catch { /* Storage is optional. */ }
  }, [recentSearches]);

  useEffect(() => {
    player.setTrackResolver((track) => resolveAudio(track) ?? null);
    return () => player.setTrackResolver(null);
  }, [resolveAudio]);

  useEffect(() => {
    let canceled = false;
    void listLocalTracks().then((tracks) => {
      if (!canceled) {
        setLocalTracks(tracks);
        // Re-attach localFile to restored track if needed
        const restored = player.getSnapshot().track;
        if (restored && restored.id.startsWith('local:') && !restored.localFile) {
          const match = tracks.find((t) => t.id === restored.id);
          if (match?.localFile) {
            player.restoreTrack({
              ...restored,
              localFile: match.localFile,
              lyricLines: match.lyricLines ?? (restored as any).lyricLines
            }, player.getSnapshot().position);
          }
        }
        // Also re-attach localFile to queueState entries
        updateQueue((current) => {
          let modified = false;
          const updatedEntries = current.entries.map((entry) => {
            if (entry.track.id.startsWith('local:') && !entry.track.localFile) {
              const match = tracks.find((t) => t.id === entry.track.id);
              if (match?.localFile) {
                modified = true;
                return {
                  ...entry,
                  track: {
                    ...entry.track,
                    localFile: match.localFile,
                    lyricLines: match.lyricLines ?? entry.track.lyricLines
                  }
                };
              }
            }
            return entry;
          });
          return modified ? { ...current, entries: updatedEntries } : current;
        });
      }
    }).catch(() => {
      if (!canceled) setLocalLibraryError('Không mở được bộ nhớ thư viện của trình duyệt.');
    }).finally(() => {
      if (!canceled) setLocalLibraryLoading(false);
    });
    return () => { canceled = true; };
  }, [updateQueue]);

  const refillNativeQueue = useCallback((queue: TransportQueue) => {
    const sourceContext = queue.entries.find(({manual}) => !manual)?.context.context_id;
    if (sourceContext === licensedAudioContext.context_id) {
      return extendAudioRadioQueue(queue, licensedAudio, licensedAudioContext);
    }
    if (sourceContext === audioRadioContext.context_id) {
      return extendAudioRadioQueue(queue, nativePool, audioRadioContext);
    }
    return extendAudioRadioQueue(queue, nativePool);
  }, [nativePool]);

  const refillNativeOrFallback = useCallback((queue: TransportQueue) => {
    const nativeQueue = refillNativeQueue(queue);
    if (nativeQueue) return nativeQueue;
    const upcoming = upcomingEntries(queue);
    if (upcoming.length < 3 && nativePool.length > 0) {
      const existingIds = new Set(queue.entries.map((e) => e.track.id));
      const candidates = nativePool.filter((song) => !existingIds.has(song.id));
      const poolToUse = candidates.length >= 4 ? candidates : nativePool;
      const shuffled = [...poolToUse].sort(() => Math.random() - 0.5).slice(0, 4);
      let nextQ = queue;
      for (const track of shuffled) {
        nextQ = appendToEndQueue(nextQ, track, audioRadioContext, false);
      }
      return nextQ;
    }
    return queue;
  }, [nativePool, refillNativeQueue]);

  const fillQueue = useCallback((queue: TransportQueue) => {
    if (repeat !== 'off') return queue;
    return refillNativeOrFallback(queue);
  }, [refillNativeOrFallback, repeat]);

  const toggleShuffle = useCallback(() => {
    if (isJamListenerRef.current && !jamSyncDispatchingRef.current) return;
    if (youtubeSelectionRef.current) {
      const curSel = youtubeSelectionRef.current;
      if (curSel.playlist) return;
      const curPlay = youtubePlaybackRef.current;
      const curIdx = curPlay?.index ?? youtubeQueueStateRef.current.index ?? 0;
      const currentQueue = youtubeQueueStateRef.current.queue.length
        ? youtubeQueueStateRef.current.queue
        : (curPlay?.queue ?? curSel.queue ?? []);
      const nextEnabled = !youtubeShuffleRef.current;
      const res = shuffleYouTubeQueue(currentQueue, curIdx, nextEnabled, youtubeShuffleOrderRef.current);
      youtubeShuffleRef.current = nextEnabled;
      setYoutubeShuffle(nextEnabled);
      youtubeShuffleOrderRef.current = res.shuffleOrder;
      syncYouTubeQueue(res.queue);
      return;
    }
    updateQueue((queue) => setQueueShuffle(queue, queue.shuffleOrder === undefined));
  }, [syncYouTubeQueue, updateQueue]);

  const handleCycleRepeat = useCallback(() => {
    if (isJamListenerRef.current && !jamSyncDispatchingRef.current) return;
    setRepeat((prev) => nextRepeatMode(prev));
  }, []);

  const playTrackImplRef = useRef<(
    track: QueueTrack,
    context: PlaybackContext,
    reason?: EndReason,
    queue?: QueueTrack[]
  ) => void>(() => {});
  playTrackImplRef.current = (
    track: QueueTrack,
    context: PlaybackContext,
    reason: EndReason = 'track_switched',
    queue?: QueueTrack[]
  ) => {
    if (isJamListenerRef.current && !jamSyncDispatchingRef.current) {
      showToastRef.current(
        'Bạn đang nghe chung trong phòng — hãy đề xuất bài hát cho chủ phòng hoặc rời phòng để nghe riêng.',
      );
      return;
    }
    if (pendingSeekRef.current && !doesTrackMatchPendingSeek(track, pendingSeekRef.current)) {
      pendingSeekRef.current = null;
    }
    youtubeActiveRef.current = false;
    youtubeControls.current?.pause();
    youtubeQueueStateRef.current = { queue: [], index: 0 };
    youtubeShuffleOrderRef.current = undefined;
    youtubeShuffleRef.current = false;
    setYoutubeShuffle(false);
    setYoutubeSelection(null);
    setYoutubePlayback(null);
    const audio = resolveAudio(track);
    if (!audio) return;
    const candidates = queue ?? (context.context_id === 'favorites' ? favorites : [track]);
    const source = candidates.map(resolveAudio).filter((candidate) => candidate !== undefined);
    updateQueue((current) => setQueueShuffle(fillQueue(selectQueue(current, audio, context, source)), current.shuffleOrder !== undefined));
    void player.load(audio, context, reason);
  };
  const playTrack = useCallback((
    track: QueueTrack,
    context: PlaybackContext,
    reason: EndReason = 'track_switched',
    queue?: QueueTrack[]
  ) => {
    playTrackImplRef.current(track, context, reason, queue);
  }, []);

  const playNextInQueue = useCallback((track: Track, context: PlaybackContext = { context_type: 'queue' }) => {
    if (isJamListenerRef.current) {
      showToast('Bạn đang nghe chung trong phòng — hãy đề xuất bài hát cho chủ phòng hoặc rời phòng để nghe riêng.');
      return;
    }
    if (!isInAppTrack(track)) {
      const video = youtubeTrackSelection(track);
      if (video) {
        if (insertManualYouTubeVideo({ ...video, manual: true }, true)) {
          showToast(`Đã thêm “${track.title}” để phát tiếp theo.`);
        } else {
          openYouTube({ ...video, queue: [video] });
          showToast(`Đang chuyển sang phát “${track.title}” trên YouTube.`);
        }
        return;
      }
    }
    if (youtubeSelectionRef.current) {
      showToast(`Không thể chèn nhạc CC BY 4.0 vào hàng đợi YouTube. Nhấn Phát để chuyển sang bài này.`);
      return;
    }
    const audio = resolveAudio(track);
    const targetTrack = audio ?? track;
    updateQueue((current) => {
      const boundary = currentIndex(current) + 1;
      const dedupedEntries = current.entries.filter((entry, idx) => idx < boundary || entry.manual || entry.track.id !== targetTrack.id);
      const dedupedQueue = dedupedEntries.length === current.entries.length ? current : { ...current, entries: dedupedEntries };
      return insertNextQueue(dedupedQueue, targetTrack, context);
    });
    showToast(`Đã thêm “${track.title}” để phát tiếp theo.`);
  }, [insertManualYouTubeVideo, openYouTube, resolveAudio, showToast, updateQueue]);

  const appendToEndOfQueue = useCallback((track: Track, context: PlaybackContext = { context_type: 'queue' }) => {
    if (isJamListenerRef.current) {
      showToast('Bạn đang nghe chung trong phòng — hãy đề xuất bài hát cho chủ phòng hoặc rời phòng để nghe riêng.');
      return;
    }
    if (!isInAppTrack(track)) {
      const video = youtubeTrackSelection(track);
      if (video) {
        if (insertManualYouTubeVideo({ ...video, manual: true }, false)) {
          showToast(`Đã thêm “${track.title}” vào hàng đợi phát tiếp.`);
        } else {
          openYouTube({ ...video, queue: [video] });
          showToast(`Đang chuyển sang phát “${track.title}” trên YouTube.`);
        }
        return;
      }
    }
    if (youtubeSelectionRef.current) {
      showToast(`Không thể chèn nhạc CC BY 4.0 vào hàng đợi YouTube. Nhấn Phát để chuyển sang bài này.`);
      return;
    }
    const audio = resolveAudio(track);
    const targetTrack = audio ?? track;
    updateQueue((current) => appendToEndQueue(current, targetTrack, context));
    showToast(`Đã thêm “${track.title}” vào cuối hàng đợi.`);
  }, [insertManualYouTubeVideo, openYouTube, resolveAudio, showToast, updateQueue]);

  const appendToQueue = useCallback((track: QueueTrack, context: PlaybackContext = { context_type: 'queue' }) => {
    if (!isInAppTrack(track) && youtubeTrackSelection(track)) {
      appendToEndOfQueue(track, context);
      return;
    }
    if (youtubeSelectionRef.current) {
      showToast(`Không thể chèn nhạc CC BY 4.0 vào hàng đợi YouTube. Nhấn Phát để chuyển sang bài này.`);
      return;
    }
    const audio = resolveAudio(track);
    if (!audio) return;
    updateQueue((current) => appendQueue(current, audio, context));
    showToast(`Đã thêm “${track.title}” vào hàng đợi.`);
  }, [appendToEndOfQueue, resolveAudio, showToast, updateQueue]);

  const playRadio = useCallback(() => {
    const nativeLocalPool = localTracks.filter(isInAppTrack);
    if (nativeLocalPool.length > 0) {
      const currentQueue = queueRef.current;
      const queue = startAudioRadioQueue(currentQueue, nativeLocalPool, player.getSnapshot().track?.id);
      const first = queue.entries[currentIndex(queue)];
      if (first) {
        setRepeat('off');
        updateQueue(() => setQueueShuffle(queue, currentQueue.shuffleOrder !== undefined));
        const audio = resolveAudio(first.track);
        if (audio) {
          if (youtubeSelection) closeYouTube();
          void player.load(audio, first.context);
          return;
        }
      }
    }

    const candidates = fullAutoplayPool.length > 0
      ? fullAutoplayPool
      : radioPool.map(youtubeTrackSelection).filter((v): v is YouTubeVideo => Boolean(v));

    if (candidates.length > 0) {
      player.pause();
      const shuffled = [...candidates];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      const firstVideo = shuffled[0];
      setRepeat('off');
      openYouTube({
        ...firstVideo,
        queue: [firstVideo],
        queueName: 'Radio ngẫu nhiên',
        replaceQueue: true,
      });
      return;
    }

    if (!radioPool.length) return;
    const currentQueue = queueRef.current;
    const queue = startAudioRadioQueue(currentQueue, radioPool, player.getSnapshot().track?.id);
    const first = queue.entries[currentIndex(queue)];
    if (!first) return;

    setRepeat('off');
    updateQueue(() => setQueueShuffle(queue, currentQueue.shuffleOrder !== undefined));

    const audio = resolveAudio(first.track);
    if (audio) {
      if (youtubeSelection) closeYouTube();
      void player.load(audio, first.context);
    }
  }, [closeYouTube, localTracks, openYouTube, player, radioPool, resolveAudio, updateQueue, youtubeSelection]);

  const removeLibraryTrackFromQueue = useCallback((track: LocalTrack) => {
    updateQueue((current) => ({...current, ...deleteFromQueue(current, track.id)}));
    if (player.getSnapshot().track?.id === track.id) player.clear();
  }, [updateQueue]);

  const replaceLocalTracks = useCallback((tracks: LocalTrack[]) => {
    setLocalTracks(tracks);
    setLocalLibraryError('');
  }, []);

  const closeRightPanel = useCallback(() => {
    if (mobileSheetStackRef.current.length > 0 && (isMobileViewport || checkMobileViewport())) {
      popMobileSheet();
      return;
    }
    closeAllDesktopPanels();
  }, [closeAllDesktopPanels, isMobileViewport, popMobileSheet]);

  const toggleRightPanel = useCallback((mode: DesktopPanelId) => {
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
    if (!isTop && typeof window !== 'undefined' && (window.innerWidth || 1440) < 1600 && sidebarModeRef.current === 'expanded') {
      setSidebarPrefs((prev) => (prev.mode === 'expanded' ? { ...prev, mode: 'default' } : prev));
    }
    if (isTop) {
      popDesktopPanel();
    } else {
      pushDesktopPanel(mode);
    }
  }, [isMobileViewport, popDesktopPanel, popMobileSheet, pushDesktopPanel, pushMobileSheet]);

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
      if (document.querySelector('.pl-edit-backdrop, .sheet-action-backdrop, .sp-ctx-menu, .sp-ctx-submenu, .trm-popover, .jam-more-popover, dialog[open]')) return;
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

  useEffect(() => {
    const media = window.matchMedia('(max-width: 768px)');
    const syncViewport = () => {
      const nextMobile = checkMobileViewport();
      setIsMobileViewport(nextMobile);
      if (nextMobile) {
        setCinemaOpen(false);
        const existingPip = pipWindowRef.current;
        if (existingPip && !existingPip.closed) {
          existingPip.close();
        }
        pipWindowRef.current = null;
        setPipWindow(null);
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

  const playQueuedTrack = useCallback((id: string, reason: EndReason = 'track_switched') => {
    const target = queueRef.current.entries.find((entry) => entry.id === id);
    if (!target) return;
    const audio = resolveAudio(target.track);
    if (!audio) {
      const video = youtubeTrackSelection(target.track);
      if (video) {
        player.pause();
        updateQueue((queue) => ({ ...queue, currentId: id }));
        const curIndex = queueRef.current.entries.findIndex((e) => e.id === id);
        const upcomingVideos = queueRef.current.entries
          .slice(curIndex + 1)
          .map((e) => youtubeTrackSelection(e.track))
          .filter((v): v is YouTubeVideo => Boolean(v));
        openYouTube({ ...video, queue: [video, ...upcomingVideos] });
      }
      return;
    }
    if (youtubeSelection) {
      youtubeControls.current?.pause();
      closeYouTube();
    }
    updateQueue((queue) => fillQueue({...queue, currentId: id}));
    void player.load(audio, target.context, reason);
  }, [closeYouTube, fillQueue, openYouTube, resolveAudio, updateQueue, youtubeSelection]);

  const advance = useCallback((naturalEnd: boolean) => {
    // Record client-only interaction signal before moving to next track
    const currentEntry = queueRef.current.entries.find((e) => e.id === queueRef.current.currentId);
    if (currentEntry) {
      const snap = player.getSnapshot();
      const posMs = snap.position * 1000;
      const durMs = currentEntry.track.duration_ms || (snap.duration * 1000) || 180000;
      const ratio = durMs > 0 ? posMs / durMs : 0;
      let sigType: 'completed' | 'partial' | 'early_skip' = 'partial';
      if (naturalEnd || ratio >= 0.8) {
        sigType = 'completed';
      } else if (posMs < Math.min(15000, 0.2 * durMs)) {
        sigType = 'early_skip';
      }
      saveInteractionSignal(user?.id, {
        trackId: currentEntry.track.id,
        artist: currentEntry.track.artist,
        type: sigType
      });
    }

    if (queueRef.current.currentId && !upcomingEntries(queueRef.current).length) updateQueue(fillQueue);
    const target = nextQueueEntry(queueRef.current, repeat, naturalEnd);
    if (target) playQueuedTrack(target.id, naturalEnd ? 'track_switched' : 'user_next');
  }, [fillQueue, playQueuedTrack, repeat, updateQueue, user?.id]);

  const next = useCallback(() => advance(false), [advance]);
  const onEnded = useCallback(() => advance(true), [advance]);

  const handleYouTubeEnded = useCallback(() => {
    const curPlay = youtubePlaybackRef.current;
    const curSel = youtubeSelectionRef.current;
    const currentVideo = curPlay?.video;
    if (currentVideo) {
      saveInteractionSignal(user?.id, {
        trackId: currentVideo.id,
        artist: currentVideo.artist || 'YouTube',
        type: 'completed'
      });
    }

    if (repeat === 'one') {
      youtubeControls.current?.replay?.();
      return;
    }

    const curIdx = curPlay?.index ?? youtubeQueueStateRef.current.index ?? 0;
    const totalCount = curPlay?.count ?? (curSel?.queue?.length ?? 0);

    if (curIdx + 1 < totalCount || (repeat === 'off' && Boolean(curPlay?.canContinue))) {
      youtubeControls.current?.next();
      return;
    }
    if (repeat === 'all' && totalCount > 0) {
      youtubeControls.current?.playAt(0);
      return;
    }
    setYoutubePlayback((prev) => (prev ? { ...prev, playing: false, loading: false, canContinue: false } : null));
  }, [repeat, user?.id]);

  const prev = useCallback(() => {
    const target = previousQueueEntry(queueRef.current, repeat);
    if (target) playQueuedTrack(target.id, 'user_prev');
  }, [playQueuedTrack, repeat]);

  const handleNext = useCallback(() => {
    if (isJamListenerRef.current && !jamSyncDispatchingRef.current) return;
    pendingSeekRef.current = null;
    if (youtubeSelection) {
      if (!youtubeControls.current) return;
      if (youtubePlayback?.video) {
        const { position: curTime, duration: dur } = playbackProgressStore.getSnapshot();
        const ratio = dur > 0 ? curTime / dur : 0;
        const sigType = ratio >= 0.8
          ? 'completed'
          : (dur <= 0 || curTime < Math.min(15, dur * 0.2) ? 'early_skip' : 'partial');
        saveInteractionSignal(user?.id, {
          trackId: youtubePlayback.video.id,
          artist: youtubePlayback.video.artist || 'YouTube',
          type: sigType
        });
      }
      youtubeControls.current.next();
    } else {
      advance(false);
    }
  }, [advance, user?.id, youtubePlayback?.video, youtubeSelection]);

  const handlePrev = useCallback(() => {
    if (isJamListenerRef.current && !jamSyncDispatchingRef.current) return;
    pendingSeekRef.current = null;
    if (youtubeSelection) {
      if (!youtubeControls.current) return;
      if (youtubePlayback?.video) {
        const { position: curTime, duration: dur } = playbackProgressStore.getSnapshot();
        const ratio = dur > 0 ? curTime / dur : 0;
        const sigType = ratio >= 0.8
          ? 'completed'
          : (dur <= 0 || curTime < Math.min(15, dur * 0.2) ? 'early_skip' : 'partial');
        saveInteractionSignal(user?.id, {
          trackId: youtubePlayback.video.id,
          artist: youtubePlayback.video.artist || 'YouTube',
          type: sigType
        });
      }
      youtubeControls.current.previous();
    } else {
      prev();
    }
  }, [prev, user?.id, youtubePlayback?.video, youtubeSelection]);

  const togglePlayback = useCallback(() => {
    if (isJamListenerRef.current && !jamSyncDispatchingRef.current) return;
    if (youtubeSelection) {
      youtubeControls.current?.toggle();
      return;
    }
    const curTrack = player.getSnapshot().track;
    if (curTrack) {
      if (curTrack.id.startsWith('local:') && !curTrack.localFile && localLibraryLoading) {
        showToast('Đang tải thư viện nhạc cục bộ...');
        return;
      }
      void player.toggle();
    } else {
      const upcoming = upcomingEntries(queueRef.current);
      if (upcoming.some((e) => e.manual)) {
        next();
      } else {
        playRadio();
      }
    }
  }, [youtubeSelection, player, localLibraryLoading, showToast, next, playRadio]);

  useEffect(() => {
    if (youtubeSelection) return;
    player.setTransportHandlers(next, prev, togglePlayback, onEnded);
    return () => player.setTransportHandlers();
  }, [next, prev, togglePlayback, onEnded, youtubeSelection]);

  const closePalette = useCallback(() => {
    setPaletteOpen(false);
  }, []);

  const allSearchableTracks: Track[] = useMemo(() => buildSearchableCatalogTracks(), []);

  const catalogMetaMaps = useMemo(() => {
    const byId = new Map<string, { duration_ms: number; artwork_url: string | null }>();
    const byYt = new Map<string, { duration_ms: number; artwork_url: string | null }>();
    for (const item of [...allSearchableTracks, ...licensedAudio]) {
      if (item.duration_ms > 0 || item.artwork_url) {
        byId.set(item.id, { duration_ms: item.duration_ms, artwork_url: item.artwork_url ?? null });
      }
      const rawYt = item.youtube_id || (item.id.startsWith('yt-') ? item.id.slice(3) : (item.provider === 'youtube' ? item.id : ''));
      const normYt = rawYt ? resolveOfficialYouTubeId(rawYt) : '';
      if (normYt && !byYt.has(normYt)) {
        byYt.set(normYt, {
          duration_ms: item.duration_ms,
          artwork_url: item.artwork_url ?? `https://i.ytimg.com/vi/${normYt}/hqdefault.jpg`,
        });
      }
    }
    for (const v of fullAutoplayPool) {
      const normYt = resolveOfficialYouTubeId(v.id);
      if (normYt && (!byYt.has(normYt) || (byYt.get(normYt)!.duration_ms <= 0 && (v.duration_ms ?? 0) > 0))) {
        byYt.set(normYt, {
          duration_ms: v.duration_ms ?? 0,
          artwork_url: v.artwork_url ?? `https://i.ytimg.com/vi/${normYt}/hqdefault.jpg`,
        });
      }
    }
    return { byId, byYt };
  }, [allSearchableTracks]);

  const enrichTrackMeta = useCallback((track: Track): Track => {
    const rawYt = track.youtube_id
      || (track.id.startsWith('yt-') ? track.id.slice(3) : (track.provider === 'youtube' ? track.id : ''))
      || youtubeTrackSelection(track)?.id
      || '';
    const normYt = rawYt ? resolveOfficialYouTubeId(rawYt) : '';
    const found = catalogMetaMaps.byId.get(track.id)
      ?? (normYt ? (catalogMetaMaps.byYt.get(normYt) ?? catalogMetaMaps.byId.get(`yt-${normYt}`)) : undefined);
    const nextDuration = track.duration_ms > 0 ? track.duration_ms : (found?.duration_ms ?? 0);
    const nextArtwork = track.artwork_url
      || found?.artwork_url
      || (normYt && /^[a-zA-Z0-9_-]{11}$/.test(normYt) ? `https://i.ytimg.com/vi/${normYt}/hqdefault.jpg` : null);
    if (nextDuration === track.duration_ms && nextArtwork === (track.artwork_url ?? null)) {
      return track;
    }
    return {
      ...track,
      duration_ms: nextDuration,
      artwork_url: nextArtwork,
    };
  }, [catalogMetaMaps]);

  const enrichedFavorites = useMemo(
    () => favorites.map(enrichTrackMeta),
    [enrichTrackMeta, favorites],
  );

  const saveRecentSearch = useCallback((entry: RichRecentSearch) => {
    setRecentSearches((previous) => upsertRichRecentSearch(previous, entry));
  }, []);

  const removeRecentSearch = useCallback((keyOrTerm: string) => {
    setRecentSearches((previous) => previous.filter((entry) => entry.key !== keyOrTerm && entry.query !== keyOrTerm));
  }, []);

  const clearRecentSearches = useCallback(() => {
    setRecentSearches([]);
  }, []);

  const handleOpenArtist = useCallback((artistName: string) => {
    const href = getPrimaryArtistHref(artistName) ?? buildArtistProfilePath(artistName);
    navigate(href ?? `/search?q=${encodeURIComponent(artistName)}`);
  }, [navigate]);

  const toggleFavorite = (track: Track) => {
    if (!user) {
      goToLogin();
      return;
    }
    let targetTrack = track;
    const isDirectMatch = favorites.some((fav) => fav.id === track.id);
    if (!isDirectMatch) {
      const rawYt = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : (track.provider === 'youtube' ? track.id : ''));
      const normYt = rawYt ? resolveOfficialYouTubeId(rawYt) : '';
      const matchedFav = normYt
        ? favorites.find((fav) => {
            const favRaw = fav.youtube_id || (fav.id.startsWith('yt-') ? fav.id.slice(3) : (fav.provider === 'youtube' ? fav.id : ''));
            return favRaw ? resolveOfficialYouTubeId(favRaw) === normYt : false;
          })
        : undefined;
      if (matchedFav) {
        targetTrack = matchedFav;
      } else {
        targetTrack = enrichTrackMeta(track);
      }
    }
    void account.toggleFavorite(targetTrack).then((result) => {
      if (result === 'saved') showToast(`Đã thêm “${track.title}” vào Yêu thích.`);
      if (result === 'removed') showToast(`Đã bỏ “${track.title}” khỏi Yêu thích.`);
    }).catch((error: Error) => showToast(error.message));
  };

  const handlePlayAlbum = useCallback((album: AlbumDetailData, tracks: Track[]) => {
    if (!tracks.length) return;
    const first = tracks[0];
    const isYt = first.provider === 'youtube' || Boolean(first.youtube_id);
    if (isYt) {
      const videoQueue = tracks
        .map((t) => youtubeTrackSelection(t))
        .filter((v): v is NonNullable<typeof v> => v !== null)
        .map((v) => ({ ...v, fromCollection: true }));
      if (videoQueue.length > 0) {
        const allAlbumVideoIds = videoQueue.map((v) => resolveOfficialYouTubeId(v.id));
        openYouTube({
          ...videoQueue[0],
          queue: videoQueue,
          queueName: album.release_title,
          replaceQueue: true,
          deferAutoplay: true,
          collectionIds: allAlbumVideoIds,
        });
      }
    } else {
      playTrack(first, { context_type: 'album_detail', context_id: album.release_id, rank: 1 }, 'track_switched', tracks);
    }
    showToast(`Bắt đầu phát album “${album.release_title}”.`);
  }, [openYouTube, playTrack, showToast]);

  const handlePlayAlbumTrack = useCallback((track: Track, context: PlaybackContext, tracks?: Track[], _replaceQueue = false) => {
    const isYt = track.provider === 'youtube' || Boolean(track.youtube_id);
    if (isYt) {
      const video = youtubeTrackSelection(track);
      if (video) {
        const allTracks = tracks ?? [track];
        const allAlbumVideos = allTracks.map((t) => youtubeTrackSelection(t)).filter((v): v is NonNullable<typeof v> => v !== null);
        const allAlbumVideoIds = allAlbumVideos.length > 0
          ? allAlbumVideos.map((v) => resolveOfficialYouTubeId(v.id))
          : [resolveOfficialYouTubeId(video.id)];
        const clickedIdx = allTracks.findIndex((t) => t.id === track.id || t.youtube_id === track.youtube_id);
        const remainingTracks = clickedIdx >= 0 ? allTracks.slice(clickedIdx) : allTracks;
        const queue = remainingTracks
          .map((t) => youtubeTrackSelection(t))
          .filter((v): v is NonNullable<typeof v> => v !== null)
          .map((v) => ({ ...v, fromCollection: true }));
        const albumName = (context.context_id ? CURATED_ALBUMS.find((a) => a.release_id === context.context_id)?.release_title : undefined) ?? track.album;
        openYouTube({
          ...video,
          fromCollection: true,
          queue: queue.length ? queue : [{ ...video, fromCollection: true }],
          queueName: albumName,
          replaceQueue: true,
          deferAutoplay: true,
          collectionIds: allAlbumVideoIds,
        });
      }
    } else {
      playTrack(track, context, 'track_switched', tracks);
    }
  }, [openYouTube, playTrack]);

  const activeTrack: Track | null = useMemo(() => {
    if (youtubeSelection) {
      return youtubePlayback?.video
        ? toYouTubeTrack(
            youtubePlayback.video,
            youtubePlayback.video.duration_ms ? youtubePlayback.video.duration_ms / 1000 : undefined,
          )
        : toYouTubeTrack({ id: youtubeSelection.id, title: youtubeSelection.title, artist: youtubeSelection.artist }, 0);
    }
    return playerState.track;
  }, [youtubeSelection, youtubePlayback?.video, playerState.track]);
  const activePlaying = youtubeSelection ? Boolean(youtubePlayback?.playing) : playerState.playing;
  useEffect(() => {
    playbackProgressStore.setInterpolating(activePlaying);
  }, [activePlaying]);
  useEffect(() => () => playbackProgressStore.setInterpolating(false), []);
  const activeSeek = (sec: number) => {
    if (isJamListenerRef.current && !jamSyncDispatchingRef.current) return;
    if (youtubeSelection) {
      youtubeControls.current?.seek(sec);
    } else {
      player.seek(sec);
    }
  };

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
        if (isAuthScreen || hasOpenMobileSheet || mobileLibraryOpen || document.querySelector('dialog[open]:not(.cmd-palette)')) return;
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      const isFShortcut = key === 'f' && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;
      const isF11Shortcut = event.key === 'F11' && !event.repeat && !event.ctrlKey && !event.altKey && !event.metaKey;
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
      if (event.repeat || event.metaKey || event.altKey || event.shiftKey || isAuthScreen || hasOpenMobileSheet || mobileLibraryOpen) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, button, a, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="slider"]')) return;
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
        if (event.key === 'ArrowRight') { event.preventDefault(); handleNext(); }
        if (event.key === 'ArrowLeft') { event.preventDefault(); handlePrev(); }
        return;
      }
      if (event.code === 'Space' || event.key === ' ' || key === 'k') { event.preventDefault(); togglePlayback(); }
      if (key === 'n') { event.preventDefault(); handleNext(); }
      if (key === 'p') { event.preventDefault(); handlePrev(); }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTrack, cinemaOpen, hasOpenMobileSheet, isAuthScreen, isMobileViewport, mobileLibraryOpen, paletteOpen, toggleCinemaStage, togglePlayback, handleNext, handlePrev]);

  const handleToggleDocumentPip = useCallback(() => {
    const existing = pipWindowRef.current;
    if (existing && !existing.closed) {
      existing.close();
      pipWindowRef.current = null;
      setPipWindow(null);
      return;
    }
    if (!activeTrack || isMobileViewport || checkMobileViewport()) return;
    const dpip = (window as Window & {
      documentPictureInPicture?: {
        requestWindow: (opts?: { width?: number; height?: number }) => Promise<Window>;
      };
    }).documentPictureInPicture;
    if (!dpip || typeof dpip.requestWindow !== 'function') return;

    // Synchronous invocation inside the user click handler preserves transient user activation
    void dpip.requestWindow({ width: 360, height: 184 }).then((win) => {
      pipWindowRef.current = win;
      setPipWindow(win);
      const onHide = () => {
        pipWindowRef.current = null;
        setPipWindow((prev) => (prev === win ? null : prev));
      };
      win.addEventListener('pagehide', onHide, { once: true });
    }).catch(() => {
      showToast('Không thể mở cửa sổ trình phát nổi.');
    });
  }, [activeTrack, isMobileViewport, showToast]);

  const handlePlayArtistTracks = useCallback((
    tracks: Track[],
    artistName: string,
    startIndex = 0,
    shuffleMode = false,
  ) => {
    if (!tracks.length) return;
    let ordered = [...tracks];
    let targetIdx = Math.max(0, Math.min(startIndex, ordered.length - 1));
    if (shuffleMode && ordered.length > 1) {
      for (let i = ordered.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [ordered[i], ordered[j]] = [ordered[j], ordered[i]];
      }
      targetIdx = 0;
    }

    const clicked = ordered[targetIdx] ?? ordered[0];
    const ytVideos = ordered
      .map((t) => {
        const v = youtubeTrackSelection(t);
        return v ? { ...v, artwork_url: t.artwork_url, duration_ms: t.duration_ms, fromCollection: true } : null;
      })
      .filter((v): v is NonNullable<typeof v> => v !== null);
    const clickedYt = youtubeTrackSelection(clicked);

    if (clickedYt && ytVideos.length > 0) {
      if (shuffleMode) {
        youtubeShuffleRef.current = true;
        setYoutubeShuffle(true);
      }
      const normClicked = resolveOfficialYouTubeId(clickedYt.id);
      const ytStart = ytVideos.findIndex((v) => resolveOfficialYouTubeId(v.id) === normClicked);
      const queueSlice = ytStart >= 0 ? ytVideos.slice(ytStart) : ytVideos;
      openYouTube({
        ...(queueSlice[0] ?? clickedYt),
        fromCollection: true,
        queue: queueSlice,
        queueName: artistName,
        replaceQueue: true,
        deferAutoplay: true,
        collectionIds: ytVideos.map((v) => resolveOfficialYouTubeId(v.id)),
      });
    } else {
      playTrack(
        clicked,
        { context_type: 'home_shelf', context_id: `artist:${artistName}`, rank: targetIdx + 1 },
        'track_switched',
        ordered,
      );
      if (shuffleMode) {
        updateQueue((q) => setQueueShuffle(q, true));
      }
    }
  }, [openYouTube, playTrack, updateQueue]);

  // Deep-Link (?play=<trackId>&t=<sec>) intake & URL cleanup
  const favoritesHydrating = Boolean(user && !account.favoritesReady && !account.favoritesError);
  useEffect(() => {
    const parsed = parseDeepLinkParams(search);
    if (!parsed) return;
    const resolved = resolveDeepLinkTrack(parsed.playId, [...localTracks, ...favorites, ...recentPlayed]);
    if (
      (!resolved || parsed.playId.startsWith('local:'))
      && (localLibraryLoading || account.sessionLoading || favoritesHydrating)
    ) {
      return;
    }
    navigate(`${pathname}${parsed.cleanedSearch}`, { replace: true });
    if (!resolved) {
      pendingSeekRef.current = null;
      return;
    }

    pendingSeekRef.current = createPendingSeekLock(resolved, parsed.timeSec);
    const ytSel = youtubeTrackSelection(resolved);
    if (!resolveAudio(resolved) && ytSel) {
      openYouTube({
        ...ytSel,
        artwork_url: resolved.artwork_url,
        duration_ms: resolved.duration_ms,
        queue: [{ ...ytSel, artwork_url: resolved.artwork_url, duration_ms: resolved.duration_ms }],
        replaceQueue: true,
      });
      if (isPlaceholderYouTubeMeta(resolved.title, resolved.artist)) {
        const rawYtId = resolveOfficialYouTubeId(ytSel.id);
        void fetch('/api/youtube/resolve?q=' + encodeURIComponent(rawYtId))
          .then(async (res) => {
            if (!res.ok) return;
            const data = await res.json() as { track?: { title?: string; artist?: string } };
            if (!data?.track?.title || isPlaceholderYouTubeMeta(data.track.title, data.track.artist || 'YouTube')) {
              return;
            }
            const cleanArtist = cleanYouTubeChannelAuthor(data.track.artist);
            const cleanTitle = stripRedundantArtistPrefix(
              cleanMusicTitle(data.track.title) || data.track.title,
              cleanArtist,
            );
            const patchQueue = (list?: YouTubeVideo[]) =>
              list?.map((v) =>
                resolveOfficialYouTubeId(v.id) === rawYtId && isPlaceholderYouTubeMeta(v.title, v.artist)
                  ? { ...v, title: cleanTitle, artist: cleanArtist }
                  : v,
              );
            if (youtubeQueueStateRef.current.queue.length) {
              youtubeQueueStateRef.current = {
                ...youtubeQueueStateRef.current,
                queue: patchQueue(youtubeQueueStateRef.current.queue) ?? youtubeQueueStateRef.current.queue,
              };
            }
            setYoutubeSelection((prev) => {
              if (!prev) return prev;
              const matchesHead = resolveOfficialYouTubeId(prev.id) === rawYtId;
              const nextQ = patchQueue(prev.queue);
              if (!matchesHead && nextQ === prev.queue) return prev;
              return {
                ...prev,
                ...(matchesHead && isPlaceholderYouTubeMeta(prev.title, prev.artist)
                  ? { title: cleanTitle, artist: cleanArtist }
                  : {}),
                ...(nextQ ? { queue: nextQ } : {}),
              };
            });
            setYoutubePlayback((prev) => {
              if (!prev) return prev;
              const matchesCur = resolveOfficialYouTubeId(prev.video.id) === rawYtId;
              const nextQ = patchQueue(prev.queue);
              if (!matchesCur && nextQ === prev.queue) return prev;
              return {
                ...prev,
                ...(matchesCur && isPlaceholderYouTubeMeta(prev.video.title, prev.video.artist)
                  ? { video: { ...prev.video, title: cleanTitle, artist: cleanArtist } }
                  : {}),
                ...(nextQ ? { queue: nextQ } : {}),
              };
            });
          })
          .catch(() => {
            // Best-effort metadata hydration; YouTubeEmbedPlayer getVideoData provides secondary fallback
          });
      }
    } else {
      playTrack(resolved, { context_type: 'home_shelf', context_id: 'deep_link' }, 'track_switched', [resolved]);
    }
  }, [
    account.sessionLoading,
    favorites,
    favoritesHydrating,
    localLibraryLoading,
    localTracks,
    navigate,
    openYouTube,
    pathname,
    playTrack,
    recentPlayed,
    resolveAudio,
    search,
  ]);

  // Execute locked pendingSeek strictly once for the exact deep-linked trackId
  useEffect(() => {
    const lock = pendingSeekRef.current;
    if (!lock) return;
    if (activeTrack && !doesTrackMatchPendingSeek(activeTrack, lock)) {
      pendingSeekRef.current = null;
      return;
    }
    if (!activeTrack || !doesTrackMatchPendingSeek(activeTrack, lock)) return;

    if (youtubeSelection) {
      const ytReady = Boolean(youtubePlayback?.ready || youtubePlayback?.playing || (youtubePlayback?.duration ?? 0) > 0);
      if (ytReady && youtubeControls.current) {
        pendingSeekRef.current = null;
        youtubeControls.current.seek(lock.timeSec);
        playbackProgressStore.setProgress({ position: lock.timeSec });
      }
      return;
    }

    if (playerState.track && playerState.phase !== 'loading' && playerState.phase !== 'idle') {
      pendingSeekRef.current = null;
      player.seek(lock.timeSec);
      playbackProgressStore.setProgress({ position: lock.timeSec });
    }
  }, [
    activeTrack,
    playerState.phase,
    playerState.playing,
    playerState.track,
    youtubePlayback?.duration,
    youtubePlayback?.playing,
    youtubePlayback?.ready,
    youtubePlayback?.video?.id,
    youtubeSelection,
  ]);

  // Pause Listener playback immediately upon player ready if Host's room is currently paused
  useEffect(() => {
    const pendingKey = jamListenerPendingPauseRef.current;
    if (!pendingKey || !isJamListenerRef.current) return;
    if (jamRoom?.playing) {
      jamListenerPendingPauseRef.current = null;
      return;
    }
    const activeKey = resolveJamTrackKey(activeTrack) ?? activeTrack?.id ?? null;
    if (!activeKey || activeKey !== pendingKey) return;

    if (youtubeSelection) {
      const ytReady = Boolean(youtubePlayback?.ready || youtubePlayback?.playing || (youtubePlayback?.duration ?? 0) > 0);
      if (ytReady && youtubeControls.current) {
        jamListenerPendingPauseRef.current = null;
        youtubeControls.current.pause();
      }
      return;
    }

    if (playerState.track && playerState.phase !== 'loading' && playerState.phase !== 'idle') {
      jamListenerPendingPauseRef.current = null;
      player.pause();
    }
  }, [
    activeTrack,
    jamRoom?.playing,
    playerState.phase,
    playerState.track,
    youtubePlayback?.duration,
    youtubePlayback?.playing,
    youtubePlayback?.ready,
    youtubeSelection,
  ]);

  const handleMvOutroAdvance = useCallback(() => {
    if (isJamListenerRef.current && !jamSyncDispatchingRef.current) return;
    pendingSeekRef.current = null;
    const curPlay = youtubePlaybackRef.current;
    const curSel = youtubeSelectionRef.current;
    if (curPlay?.video) {
      saveInteractionSignal(user?.id, {
        trackId: curPlay.video.id,
        artist: curPlay.video.artist || 'YouTube',
        type: 'completed',
      });
    }
    const curIdx = curPlay?.index ?? youtubeQueueStateRef.current.index ?? 0;
    const totalCount = curPlay?.count ?? (curSel?.queue?.length ?? 0);
    if (curIdx + 1 < totalCount || (repeat === 'off' && Boolean(curPlay?.canContinue))) {
      youtubeControls.current?.next();
      return;
    }
    if (repeat === 'all' && totalCount > 0) {
      youtubeControls.current?.playAt(0);
      return;
    }
    setYoutubePlayback((prev) => (prev ? { ...prev, playing: false, loading: false, canContinue: false } : null));
  }, [repeat, user?.id]);

  const activeSkipYtId = youtubeSelection
    ? resolveOfficialYouTubeId(youtubePlayback?.video?.id ?? youtubeSelection.id)
    : null;
  useMvAutoSkip({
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

  const currentTrack = activeTrack;
  const queueIndex = currentIndex(queueState);
  const upcomingQueue = useMemo(() => upcomingEntries(queueState), [queueState]);
  const activeUpcoming = useMemo(() => {
    if (youtubeSelection) {
      const q = youtubePlayback?.queue ?? youtubeSelection.queue ?? [];
      const currentIdx = youtubePlayback?.index ?? 0;
      const upcomingVideos = q.slice(currentIdx + 1);
      return upcomingVideos.map((video, idx) => {
        const base = toYouTubeTrack(video);
        const isGenericYtThumb = !video.artwork_url || /i\.ytimg\.com\/vi\/[^/]+\/(?:mq|hq)default\.jpg/i.test(video.artwork_url);
        const enriched = enrichTrackMeta(isGenericYtThumb ? { ...base, artwork_url: null } : base);
        const resolvedDuration = video.duration_ms && video.duration_ms > 0
          ? video.duration_ms
          : enriched.duration_ms;
        const resolvedArtwork = (!isGenericYtThumb ? video.artwork_url : enriched.artwork_url)
          || enriched.artwork_url
          || base.artwork_url;
        return {
          id: `yt-queue-${video.id}-${idx}`,
          track: {
            ...enriched,
            duration_ms: resolvedDuration,
            artwork_url: resolvedArtwork,
          },
          context: { context_type: 'queue' as const, context_id: youtubeSelection.queueName || 'youtube' },
          manual: Boolean(video.manual),
          fromCollection: Boolean(video.fromCollection),
        };
      });
    }
    return upcomingQueue;
  }, [enrichTrackMeta, youtubeSelection, youtubePlayback?.queue, youtubePlayback?.index, upcomingQueue]);

  const removeQueuedTrack = useCallback((id: string) => {
    if (id.startsWith('yt-queue-') && youtubeSelectionRef.current) {
      const match = id.match(/^yt-queue-.*?-(\d+)$/);
      if (match) {
        const remainingIdx = parseInt(match[1], 10);
        const curSel = youtubeSelectionRef.current;
        const curPlay = youtubePlaybackRef.current;
        const curIdx = curPlay?.index ?? youtubeQueueStateRef.current.index ?? 0;
        const targetIdx = curIdx + 1 + remainingIdx;
        const currentQueue = youtubeQueueStateRef.current.queue.length
          ? youtubeQueueStateRef.current.queue
          : (curPlay?.queue ?? curSel.queue ?? []);
        const nextQueue = currentQueue.filter((_, i) => i !== targetIdx);
        syncYouTubeQueue(nextQueue, { count: Math.max(1, (curPlay?.count ?? nextQueue.length + 1) - 1) });
        return;
      }
    }
    updateQueue((current) => editUpcoming(current, id));
  }, [syncYouTubeQueue, updateQueue]);

  const reorderQueuedTrack = useCallback((fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex || fromIndex < 0 || toIndex < 0) return;
    if (youtubeSelectionRef.current) {
      const curSel = youtubeSelectionRef.current;
      const curPlay = youtubePlaybackRef.current;
      const curIdx = curPlay?.index ?? youtubeQueueStateRef.current.index ?? 0;
      const currentQueue = youtubeQueueStateRef.current.queue.length
        ? youtubeQueueStateRef.current.queue
        : (curPlay?.queue ?? curSel.queue ?? []);
      const from = curIdx + 1 + fromIndex;
      const to = curIdx + 1 + toIndex;
      if (from > curIdx && from < currentQueue.length && to > curIdx && to < currentQueue.length) {
        const targetItem = currentQueue[to];
        const targetIsManual = Boolean(targetItem?.manual);
        const targetIsCollection = !targetIsManual && Boolean(targetItem?.fromCollection);
        const nextQueue = [...currentQueue];
        const [moved] = nextQueue.splice(from, 1);
        const updatedMoved: YouTubeVideo = {
          ...moved,
          manual: targetIsManual,
          fromCollection: targetIsCollection,
        };
        nextQueue.splice(to, 0, updatedMoved);
        syncYouTubeQueue(nextQueue);
      }
      return;
    }
    updateQueue((current) => {
      const boundary = currentIndex(current) + 1;
      const from = boundary + fromIndex;
      const to = boundary + toIndex;
      if (from < boundary || from >= current.entries.length || to < boundary || to >= current.entries.length) {
        return current;
      }
      const targetEntry = current.entries[to];
      const targetIsManual = Boolean(
        targetEntry?.manual || targetEntry?.context?.context_id === 'play_next',
      );
      const targetIsCollection = !targetIsManual && Boolean(targetEntry?.fromCollection);
      const entries = [...current.entries];
      const [moved] = entries.splice(from, 1);
      const nextContext =
        !targetIsManual && moved.context?.context_id === 'play_next'
          ? { ...moved.context, context_id: targetEntry?.context?.context_id ?? 'queue' }
          : moved.context;
      const updatedMoved: QueueEntry = {
        ...moved,
        manual: targetIsManual,
        fromCollection: targetIsCollection,
        context: nextContext,
      };
      entries.splice(to, 0, updatedMoved);
      return { ...current, entries };
    });
  }, [syncYouTubeQueue, updateQueue]);

  const closeQueuePanel = closeRightPanel;

  const handleQueuePlay = useCallback((id: string) => {
    if (isJamListenerRef.current) {
      showToast('Bạn đang nghe chung trong phòng — hãy đề xuất bài hát cho chủ phòng hoặc rời phòng để nghe riêng.');
      return;
    }
    if (youtubeSelection) {
      const remainingIndex = activeUpcoming.findIndex((item) => item.id === id);
      if (remainingIndex >= 0) {
        const currentIdx = youtubePlayback?.index ?? 0;
        const targetIdx = currentIdx + 1 + remainingIndex;
        youtubeControls.current?.playAt(targetIdx);
        return;
      }
    }
    playQueuedTrack(id);
  }, [activeUpcoming, playQueuedTrack, showToast, youtubePlayback?.index, youtubeSelection]);

  const handleQueuePlayRecent = useCallback((track: Track) => {
    if (isJamListenerRef.current) {
      showToast('Bạn đang nghe chung trong phòng — hãy đề xuất bài hát cho chủ phòng hoặc rời phòng để nghe riêng.');
      return;
    }
    if (track.provider === 'youtube') {
      const video: YouTubeVideo = {
        id: track.youtube_id || track.id,
        title: track.title,
        artist: track.artist,
        artwork_url: track.artwork_url,
        duration_ms: track.duration_ms
      };
      openYouTube({ ...video, queue: [video] });
    } else {
      playTrack(track, { context_type: 'queue' });
    }
  }, [openYouTube, playTrack]);

  const hasQueueUpcoming = Boolean(nextQueueEntry(queueState, repeat));
  const hasQueuePrevious = Boolean(previousQueueEntry(queueState, repeat));
  const hasNext = youtubeSelection
    ? (youtubePlayback ? (youtubePlayback.index + 1 < youtubePlayback.count || Boolean(youtubePlayback.canContinue) || (repeat === 'all' && youtubePlayback.count > 0)) : true)
    : (hasQueueUpcoming || (repeat === 'off' && queueIndex >= 0 && radioPool.length > 0));
  const hasPrevious = youtubeSelection
    ? (youtubePlayback ? (youtubePlayback.index > 0 || (repeat === 'all' && youtubePlayback.count > 0)) : false)
    : hasQueuePrevious;
  const currentLiked = useMemo(() => {
    if (!currentTrack) return false;
    if (favorites.some((track) => track.id === currentTrack.id)) return true;
    const rawYt = currentTrack.youtube_id
      || (currentTrack.id.startsWith('yt-') ? currentTrack.id.slice(3) : (currentTrack.provider === 'youtube' ? currentTrack.id : ''));
    const normYt = rawYt ? resolveOfficialYouTubeId(rawYt) : '';
    if (!normYt) return false;
    return favorites.some((fav) => {
      const favRaw = fav.youtube_id || (fav.id.startsWith('yt-') ? fav.id.slice(3) : (fav.provider === 'youtube' ? fav.id : ''));
      return favRaw ? resolveOfficialYouTubeId(favRaw) === normYt : false;
    });
  }, [currentTrack, favorites]);
  const favoriteCurrent = currentTrack && !('localFile' in currentTrack && Boolean((currentTrack as { localFile?: unknown }).localFile))
    ? () => {
        let trackToSave = currentTrack;
        if (trackToSave.duration_ms <= 0 || !trackToSave.artwork_url) {
          const liveDurationMs = Math.round(playbackProgressStore.getSnapshot().duration * 1000);
          const enriched = enrichTrackMeta(trackToSave);
          const resolvedDurationMs = trackToSave.duration_ms > 0
            ? trackToSave.duration_ms
            : (liveDurationMs > 0 ? liveDurationMs : enriched.duration_ms);
          trackToSave = {
            ...enriched,
            duration_ms: resolvedDurationMs,
          };
        }
        toggleFavorite(trackToSave);
      }
    : undefined;
  const toggleQueue = () => {
    toggleRightPanel('queue');
  };

  // --- SW Live Jam Orchestration (Host-Authoritative Queue + 3000ms Listener Grace) ---
  const isJamHost = Boolean(jamSession?.hostToken && jamRoom);
  const isJamListener = Boolean(jamRoom && !isJamHost);
  isJamListenerRef.current = isJamListener;
  const hostHasLocalTrackWarning = Boolean(
    isJamHost && activeTrack && isLocalJamUnsupportedTrack(activeTrack),
  );
  const defaultJamDisplayName = useMemo(
    () => user?.displayName?.trim() || jamSession?.guestName || readSavedJamGuestName() || '',
    [jamSession?.guestName, user?.displayName],
  );

  const activePlaybackRefs = useRef({
    activeTrack,
    activePlaying,
    activeSeek,
    activeUpcoming,
  });
  activePlaybackRefs.current = {
    activeTrack,
    activePlaying,
    activeSeek,
    activeUpcoming,
  };

  const resetJamState = useCallback(() => {
    if (jamHostSyncTimerRef.current !== null) {
      window.clearTimeout(jamHostSyncTimerRef.current);
      jamHostSyncTimerRef.current = null;
    }
    clearStoredJamSession();
    jamSyncGuardRef.current.reset();
    jamAddedByRef.current.clear();
    jamProcessedReqIdsRef.current.clear();
    jamSessionRef.current = null;
    jamRoomRef.current = null;
    jamAudioUnlockedRef.current = false;
    lastSyncedHostTrackIdRef.current = null;
    jamListenerPendingPauseRef.current = null;
    setJamSession(null);
    setJamRoom(null);
    setJamAudioUnlocked(false);
    setJamReactions([]);
  }, []);

  const pushHostJamSyncNow = useCallback(async () => {
    const sess = jamSessionRef.current;
    const curRoom = jamRoomRef.current;
    if (!sess?.hostToken || !curRoom) return;

    const { activeTrack: curTrack, activePlaying: curPlaying, activeUpcoming: curUpcoming } = activePlaybackRefs.current;
    const isLocalCur = Boolean(curTrack && isLocalJamUnsupportedTrack(curTrack));
    const syncTrack = curTrack && !isLocalCur ? prepareTrackForJamSync(curTrack) : (isLocalCur ? curRoom.track : null);

    const syncUpcoming = curUpcoming
      .slice(0, 50)
      .map((entry) => {
        const key = resolveJamTrackKey(entry.track) ?? entry.track.id;
        const addedBy = jamAddedByRef.current.get(key);
        return prepareTrackForJamSync(entry.track, addedBy);
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    const syncTrackKey = syncTrack ? (resolveJamTrackKey(syncTrack) ?? syncTrack.id) : null;
    const isFirstSyncForNewTrack = Boolean(syncTrackKey && syncTrackKey !== lastSyncedHostTrackIdRef.current);
    const rawPos = playbackProgressStore.getSnapshot().position;
    const resolvedBasePos = isLocalCur
      ? curRoom.basePositionSec
      : (isFirstSyncForNewTrack ? 0 : rawPos);
    lastSyncedHostTrackIdRef.current = syncTrackKey;

    jamHostLastSyncMsRef.current = Date.now();
    try {
      const res = await fetch(`/api/jam/${encodeURIComponent(sess.roomCode)}/sync`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-jam-host-token': sess.hostToken,
        },
        body: JSON.stringify({
          hostToken: sess.hostToken,
          track: syncTrack,
          playing: isLocalCur ? false : curPlaying,
          basePositionSec: resolvedBasePos,
          upcoming: syncUpcoming,
        }),
      });
      if (res.status === 404 || res.status === 403) {
        resetJamState();
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as { room?: JamRoomSnapshot };
        if (data.room) {
          const stamped = stampJamSnapshot(data.room);
          jamRoomRef.current = stamped;
          setJamRoom(stamped);
        }
      }
    } catch {
      // ignore transient sync network hiccup
    }
  }, [resetJamState]);

  const scheduleHostJamSync = useCallback(() => {
    if (!jamSessionRef.current?.hostToken || !jamRoomRef.current) return;
    if (jamHostSyncTimerRef.current !== null) {
      window.clearTimeout(jamHostSyncTimerRef.current);
      jamHostSyncTimerRef.current = null;
    }
    const elapsed = Date.now() - jamHostLastSyncMsRef.current;
    const delay = elapsed >= 400 ? 40 : Math.max(40, 400 - elapsed);
    jamHostSyncTimerRef.current = window.setTimeout(() => {
      jamHostSyncTimerRef.current = null;
      void pushHostJamSyncNow();
    }, delay);
  }, [pushHostJamSyncNow]);

  const applyListenerJamSync = useCallback(
    (roomSnap: JamRoomSnapshot, forceManual = false) => {
      if (jamSessionRef.current?.hostToken) return;
      if (!jamAudioUnlockedRef.current && !forceManual) return;

      const { activeTrack: curTrack, activePlaying: curPlaying, activeSeek: curSeek } = activePlaybackRefs.current;
      const isBufferingOrLoading = youtubeSelectionRef.current
        ? Boolean(youtubePlaybackRef.current?.loading || !youtubePlaybackRef.current?.ready)
        : player.getSnapshot().phase === 'loading' || player.getSnapshot().phase === 'buffering';

      const evaluation = jamSyncGuardRef.current.evaluate({
        room: roomSnap,
        localTrack: curTrack,
        localPlaying: curPlaying,
        localPositionSec: playbackProgressStore.getSnapshot().position,
        isBufferingOrLoading,
        forceManual,
      });

      if (evaluation.action === 'load_track' && roomSnap.track) {
        const enriched = enrichTrackMeta(roomSnap.track);
        const startPos = evaluation.shouldSeek ? evaluation.targetPosSec : 0;
        playbackProgressStore.setProgress({ position: startPos });
        pendingSeekRef.current = evaluation.shouldSeek
          ? createPendingSeekLock(enriched, evaluation.targetPosSec)
          : null;
        jamListenerPendingPauseRef.current = !evaluation.shouldPlay
          ? (resolveJamTrackKey(enriched) ?? enriched.id)
          : null;

        const ytSel = youtubeTrackSelection(enriched);
        jamSyncDispatchingRef.current = true;
        try {
          if (!resolveAudio(enriched) && ytSel) {
            openYouTube({
              ...ytSel,
              artwork_url: enriched.artwork_url,
              duration_ms: enriched.duration_ms,
              startPaused: !evaluation.shouldPlay,
              queue: [{ ...ytSel, artwork_url: enriched.artwork_url, duration_ms: enriched.duration_ms }],
              queueName: `Live Jam ${roomSnap.code}`,
              replaceQueue: true,
            });
          } else {
            playTrack(
              enriched,
              { context_type: 'queue', context_id: `jam:${roomSnap.code}` },
              'track_switched',
              [enriched],
            );
            if (!evaluation.shouldPlay) {
              player.pause();
            }
          }
        } finally {
          jamSyncDispatchingRef.current = false;
        }
        return;
      }

      const applyExplicitPlayState = (shouldPlay: boolean) => {
        if (youtubeSelectionRef.current) {
          if (shouldPlay) {
            youtubeControls.current?.play();
          } else {
            youtubeControls.current?.pause();
          }
          return;
        }
        if (shouldPlay) {
          const snap = player.getSnapshot();
          if (!snap.playing && snap.phase !== 'loading') {
            void player.toggle();
          }
        } else {
          player.pause();
        }
      };

      if (evaluation.action === 'seek_and_play_state') {
        jamListenerPendingPauseRef.current = null;
        jamSyncDispatchingRef.current = true;
        try {
          if (evaluation.shouldSeek) {
            curSeek(evaluation.targetPosSec);
            playbackProgressStore.setProgress({ position: evaluation.targetPosSec });
          }
          if (curPlaying !== evaluation.shouldPlay || !evaluation.shouldPlay) {
            applyExplicitPlayState(evaluation.shouldPlay);
          }
        } finally {
          jamSyncDispatchingRef.current = false;
        }
        return;
      }

      if (evaluation.action === 'play_state_only' && curPlaying !== evaluation.shouldPlay) {
        jamListenerPendingPauseRef.current = null;
        jamSyncDispatchingRef.current = true;
        try {
          applyExplicitPlayState(evaluation.shouldPlay);
        } finally {
          jamSyncDispatchingRef.current = false;
        }
      }
    },
    [enrichTrackMeta, openYouTube, playTrack, resolveAudio],
  );

  const insertGuestContributionNext = useCallback(
    (guestTrack: Track, contributorName: string) => {
      const key = resolveJamTrackKey(guestTrack) ?? guestTrack.id;
      jamAddedByRef.current.set(key, contributorName);

      if (!isInAppTrack(guestTrack)) {
        const video = youtubeTrackSelection(guestTrack);
        if (video) {
          if (!insertManualYouTubeVideo({ ...video, manual: true }, true)) {
            openYouTube({ ...video, queue: [video] });
          }
          showToast(`${contributorName} vừa thêm “${guestTrack.title}” vào phòng.`);
          return;
        }
      }
      if (!youtubeSelectionRef.current) {
        const audio = resolveAudio(guestTrack) ?? guestTrack;
        updateQueue((current) => {
          const boundary = currentIndex(current) + 1;
          const dedupedEntries = current.entries.filter(
            (entry, idx) => idx < boundary || entry.manual || entry.track.id !== audio.id,
          );
          const dedupedQueue =
            dedupedEntries.length === current.entries.length ? current : { ...current, entries: dedupedEntries };
          return insertNextQueue(dedupedQueue, audio, { context_type: 'queue', context_id: 'jam' });
        });
      }
      showToast(`${contributorName} vừa thêm “${guestTrack.title}” vào phòng.`);
    },
    [insertManualYouTubeVideo, openYouTube, resolveAudio, showToast, updateQueue],
  );

  const handleCreateJamRoom = useCallback(
    async (displayName: string) => {
      if (jamBusy) return;
      setJamBusy(true);
      setJamError(null);
      writeSavedJamGuestName(displayName);
      try {
        const { activeTrack: curTrack, activePlaying: curPlaying, activeUpcoming: curUpcoming } =
          activePlaybackRefs.current;
        const syncTrack = curTrack && !isLocalJamUnsupportedTrack(curTrack) ? prepareTrackForJamSync(curTrack) : null;
        const syncUpcoming = curUpcoming
          .slice(0, 50)
          .map((e) => prepareTrackForJamSync(e.track))
          .filter((item): item is NonNullable<typeof item> => item !== null);

        const res = await fetch('/api/jam', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            displayName,
            track: syncTrack,
            playing: syncTrack ? curPlaying : false,
            basePositionSec: syncTrack ? playbackProgressStore.getSnapshot().position : 0,
            upcoming: syncUpcoming,
          }),
        });
        if (!res.ok) {
          const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
          if (res.status === 401 || errBody?.error === 'authentication_required') {
            setJamError('Vui lòng đăng nhập để mở phòng Nghe chung.');
            return;
          }
          if (res.status === 409 && errBody?.error === 'host_room_limit_reached') {
            setJamError('Mỗi tài khoản chỉ mở tối đa 1 phòng Nghe chung cùng lúc.');
            return;
          }
          setJamError('Không thể tạo phòng Nghe chung lúc này.');
          return;
        }
        const data = (await res.json()) as {
          room: JamRoomSnapshot;
          hostToken: string;
          participantId: string;
          participantToken?: string;
        };
        const stampedRoom = stampJamSnapshot(data.room);
        const stored: StoredJamSession = {
          roomCode: stampedRoom.code,
          participantId: data.participantId,
          participantToken: data.participantToken ?? null,
          hostToken: data.hostToken,
          guestName: displayName,
        };
        writeStoredJamSession(stored);
        jamSyncGuardRef.current.reset();
        lastSyncedHostTrackIdRef.current = syncTrack ? (resolveJamTrackKey(syncTrack) ?? syncTrack.id) : null;
        jamSessionRef.current = stored;
        jamRoomRef.current = stampedRoom;
        jamAudioUnlockedRef.current = true;
        setJamSession(stored);
        setJamRoom(stampedRoom);
        setJamAudioUnlocked(true);
        setPendingJamInviteCode(null);
        showToast(`Đã mở phòng Nghe chung ${stampedRoom.code}.`);
      } catch {
        setJamError('Không thể kết nối tới máy chủ Live Jam.');
      } finally {
        setJamBusy(false);
      }
    },
    [jamBusy, showToast],
  );

  const handleJoinJamRoom = useCallback(
    async (rawCode: string, displayName: string) => {
      const cleanCode = normalizeJamCodeInput(rawCode);
      if (!cleanCode) {
        setJamError('Mã phòng gồm 6 chữ số (ví dụ: 482-916).');
        return;
      }
      setJamBusy(true);
      setJamError(null);
      writeSavedJamGuestName(displayName);
      try {
        const reconnectSession =
          jamSessionRef.current?.roomCode === cleanCode && jamSessionRef.current.participantToken
            ? jamSessionRef.current
            : null;
        const res = await fetch(`/api/jam/${encodeURIComponent(cleanCode)}/join`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(reconnectSession?.participantToken
              ? { 'x-jam-participant-token': reconnectSession.participantToken }
              : {}),
          },
          body: JSON.stringify({
            displayName,
            participantId: reconnectSession?.participantId,
            ...(reconnectSession?.participantToken
              ? { participantToken: reconnectSession.participantToken }
              : {}),
          }),
        });
        if (res.status === 400) {
          setJamError('Vui lòng nhập tên hiển thị của bạn trước khi vào phòng.');
          return;
        }
        if (res.status === 403) {
          setJamError('Bạn không thể tham gia lại phòng Nghe chung này.');
          return;
        }
        if (res.status === 404) {
          setJamError('Phòng không tồn tại hoặc đã kết thúc.');
          return;
        }
        if (res.status === 409) {
          setJamError('Phòng Nghe chung này đã đủ 16 thành viên.');
          return;
        }
        if (res.status === 429) {
          setJamError('Quá nhiều thiết bị cùng mạng đang trong phòng này.');
          return;
        }
        if (!res.ok) {
          setJamError('Không thể tham gia phòng lúc này.');
          return;
        }
        const data = (await res.json()) as {
          room: JamRoomSnapshot;
          participantId: string;
          participantToken?: string;
        };
        const stampedRoom = stampJamSnapshot(data.room);
        const stored: StoredJamSession = {
          roomCode: stampedRoom.code,
          participantId: data.participantId,
          participantToken: data.participantToken ?? null,
          hostToken: null,
          guestName: displayName,
        };
        writeStoredJamSession(stored);
        jamSyncGuardRef.current.reset();
        lastSyncedHostTrackIdRef.current = null;
        jamListenerPendingPauseRef.current = null;
        jamSessionRef.current = stored;
        jamRoomRef.current = stampedRoom;
        jamAudioUnlockedRef.current = false;
        setJamSession(stored);
        setJamRoom(stampedRoom);
        setJamAudioUnlocked(false);
        setPendingJamInviteCode(null);
        showToast(`Đã vào phòng Nghe chung ${stampedRoom.code}.`);
      } catch {
        setJamError('Không thể kết nối tới máy chủ Live Jam.');
      } finally {
        setJamBusy(false);
      }
    },
    [showToast],
  );

  const handleLeaveJamRoom = useCallback(async () => {
    const sess = jamSessionRef.current;
    resetJamState();
    if (!sess) return;
    try {
      await fetch(`/api/jam/${encodeURIComponent(sess.roomCode)}/leave`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sess.hostToken ? { 'x-jam-host-token': sess.hostToken } : {}),
          ...(sess.participantToken ? { 'x-jam-participant-token': sess.participantToken } : {}),
        },
        body: JSON.stringify({
          participantId: sess.participantId,
          ...(sess.hostToken ? { hostToken: sess.hostToken } : {}),
          ...(sess.participantToken ? { participantToken: sess.participantToken } : {}),
        }),
      });
    } catch {}
    showToast(sess.hostToken ? 'Đã kết thúc phòng Nghe chung.' : 'Đã rời phòng Nghe chung.');
  }, [resetJamState, showToast]);

  const handleUnlockJamAudio = useCallback(() => {
    jamAudioUnlockedRef.current = true;
    setJamAudioUnlocked(true);
    if (jamRoomRef.current) {
      applyListenerJamSync(jamRoomRef.current, true);
    }
  }, [applyListenerJamSync]);

  const handleResyncJamListener = useCallback(() => {
    jamAudioUnlockedRef.current = true;
    setJamAudioUnlocked(true);
    if (jamRoomRef.current) {
      applyListenerJamSync(jamRoomRef.current, true);
      showToast('Đã đồng bộ lại theo nhịp chủ phòng.');
    }
  }, [applyListenerJamSync, showToast]);

  const handleContributeJamTrack = useCallback(
    async (track: Track) => {
      const sess = jamSessionRef.current;
      const curRoom = jamRoomRef.current;
      if (!sess || !curRoom) return;
      const prepared = prepareTrackForJamSync(track);
      if (!prepared) {
        showToast('Chỉ bài hát trực tuyến mới có thể góp vào phòng Nghe chung.');
        return;
      }

      if (sess.hostToken) {
        insertGuestContributionNext(prepared, user?.displayName || sess.guestName || 'Chủ phòng');
        scheduleHostJamSync();
        return;
      }

      try {
        const res = await fetch(`/api/jam/${encodeURIComponent(sess.roomCode)}/request`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(sess.participantToken ? { 'x-jam-participant-token': sess.participantToken } : {}),
          },
          body: JSON.stringify({
            participantId: sess.participantId,
            ...(sess.participantToken ? { participantToken: sess.participantToken } : {}),
            kind: 'queue_add',
            track: prepared,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { room?: JamRoomSnapshot };
          if (data.room) {
            const stamped = stampJamSnapshot(data.room);
            jamRoomRef.current = stamped;
            setJamRoom(stamped);
          }
          setJamRequestCooldownUntilMs(Date.now() + 15_000);
          showToast(`Đã đề xuất “${track.title}” chờ chủ phòng duyệt.`);
        } else if (res.status === 429) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string; retryAfterSec?: number };
          if (errData.error === 'pending_limit_reached') {
            showToast('Bạn đã gửi tối đa 2 bài đang chờ chủ phòng duyệt.');
          } else if (errData.error === 'request_cooldown') {
            const waitSec = Math.max(1, Number(errData.retryAfterSec) || 15);
            setJamRequestCooldownUntilMs(Date.now() + waitSec * 1000);
            showToast(`Vui lòng đợi ${waitSec} giây trước khi đề xuất tiếp.`);
          } else {
            showToast('Thao tác quá nhanh, vui lòng thử lại sau giây lát.');
          }
        }
      } catch {
        showToast('Không thể gửi bài hát vào phòng lúc này.');
      }
    },
    [insertGuestContributionNext, scheduleHostJamSync, showToast, user?.displayName],
  );

  const handleModerateJamRequest = useCallback(
    async (requestId: string, decision: 'approve' | 'reject') => {
      const sess = jamSessionRef.current;
      if (!sess?.hostToken) return;
      try {
        const res = await fetch(`/api/jam/${encodeURIComponent(sess.roomCode)}/moderate`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-jam-host-token': sess.hostToken,
          },
          body: JSON.stringify({ requestId, decision }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { approvedTrack?: Track & { jam_added_by?: string }; room?: JamRoomSnapshot };
        if (data.room) {
          const stamped = stampJamSnapshot(data.room);
          jamRoomRef.current = stamped;
          setJamRoom(stamped);
        }
        if (decision === 'approve' && data.approvedTrack) {
          insertGuestContributionNext(
            data.approvedTrack,
            data.approvedTrack.jam_added_by || 'Thành viên',
          );
          scheduleHostJamSync();
        } else if (decision === 'reject') {
          showToast('Đã bỏ qua đề xuất bài hát.');
        }
      } catch {
        showToast('Không thể xử lý đề xuất lúc này.');
      }
    },
    [insertGuestContributionNext, scheduleHostJamSync, showToast],
  );

  const handleWithdrawJamRequest = useCallback(
    async (requestId: string) => {
      const sess = jamSessionRef.current;
      if (!sess || sess.hostToken) return;
      try {
        const res = await fetch(`/api/jam/${encodeURIComponent(sess.roomCode)}/request`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(sess.participantToken ? { 'x-jam-participant-token': sess.participantToken } : {}),
          },
          body: JSON.stringify({
            participantId: sess.participantId,
            ...(sess.participantToken ? { participantToken: sess.participantToken } : {}),
            kind: 'queue_withdraw',
            requestId,
          }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { room?: JamRoomSnapshot };
        if (data.room) {
          const stamped = stampJamSnapshot(data.room);
          jamRoomRef.current = stamped;
          setJamRoom(stamped);
        }
        showToast('Đã thu hồi bài hát chờ duyệt.');
      } catch {
        showToast('Không thể thu hồi đề xuất lúc này.');
      }
    },
    [showToast],
  );

  const resolveHostUpcomingIndex = useCallback((upcomingIndex: number, track: Track): number => {
    const list = activePlaybackRefs.current.activeUpcoming;
    const targetKey = resolveJamTrackKey(track) ?? track.id;
    const direct = list[upcomingIndex];
    if (direct && ((resolveJamTrackKey(direct.track) ?? direct.track.id) === targetKey)) {
      return upcomingIndex;
    }
    const found = list.findIndex((entry) => (resolveJamTrackKey(entry.track) ?? entry.track.id) === targetKey);
    return found >= 0 ? found : (direct ? upcomingIndex : -1);
  }, []);

  const handleJamPlayUpcomingAt = useCallback(
    (upcomingIndex: number, track: Track) => {
      if (!jamSessionRef.current?.hostToken) return;
      const idx = resolveHostUpcomingIndex(upcomingIndex, track);
      const entry = idx >= 0 ? activePlaybackRefs.current.activeUpcoming[idx] : undefined;
      if (!entry) return;
      handleQueuePlay(entry.id);
      scheduleHostJamSync();
    },
    [handleQueuePlay, resolveHostUpcomingIndex, scheduleHostJamSync],
  );

  const handleJamMoveUpcomingToNext = useCallback(
    (upcomingIndex: number, track: Track) => {
      if (!jamSessionRef.current?.hostToken) return;
      const idx = resolveHostUpcomingIndex(upcomingIndex, track);
      if (idx <= 0) return;
      reorderQueuedTrack(idx, 0);
      scheduleHostJamSync();
      showToast(`Đã đưa “${cleanMusicTitle(track.title) || track.title}” lên phát tiếp theo.`);
    },
    [reorderQueuedTrack, resolveHostUpcomingIndex, scheduleHostJamSync, showToast],
  );

  const handleJamRemoveUpcomingAt = useCallback(
    (upcomingIndex: number, track: Track) => {
      if (!jamSessionRef.current?.hostToken) return;
      const idx = resolveHostUpcomingIndex(upcomingIndex, track);
      const entry = idx >= 0 ? activePlaybackRefs.current.activeUpcoming[idx] : undefined;
      if (!entry) return;
      removeQueuedTrack(entry.id);
      scheduleHostJamSync();
      showToast(`Đã xóa “${cleanMusicTitle(track.title) || track.title}” khỏi hàng đợi phòng.`);
    },
    [removeQueuedTrack, resolveHostUpcomingIndex, scheduleHostJamSync, showToast],
  );

  const handleKickJamMember = useCallback(
    async (targetParticipantId: string, memberName: string) => {
      const sess = jamSessionRef.current;
      if (!sess?.hostToken) return;
      try {
        const res = await fetch(`/api/jam/${encodeURIComponent(sess.roomCode)}/kick`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-jam-host-token': sess.hostToken,
          },
          body: JSON.stringify({ targetParticipantId }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { room?: JamRoomSnapshot };
        if (data.room) {
          const stamped = stampJamSnapshot(data.room);
          jamRoomRef.current = stamped;
          setJamRoom(stamped);
        }
        showToast(`Đã mời ${memberName} rời khỏi phòng.`);
      } catch {
        showToast('Không thể mời thành viên rời phòng lúc này.');
      }
    },
    [showToast],
  );

  const appendUniqueJamReaction = useCallback((rx: JamReactionEvent) => {
    setJamReactions((prev) => (prev.some((item) => item.id === rx.id) ? prev : [...prev.slice(-15), rx]));
  }, []);

  const handleSendJamReaction = useCallback(async (kind: JamReactionKind) => {
    const sess = jamSessionRef.current;
    if (!sess) return;
    try {
      const res = await fetch(`/api/jam/${encodeURIComponent(sess.roomCode)}/react`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(sess.participantToken ? { 'x-jam-participant-token': sess.participantToken } : {}),
        },
        body: JSON.stringify({
          participantId: sess.participantId,
          ...(sess.participantToken ? { participantToken: sess.participantToken } : {}),
          kind,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as { reaction?: JamReactionEvent };
        if (data.reaction) {
          appendUniqueJamReaction(data.reaction);
        }
      }
    } catch {}
  }, [appendUniqueJamReaction]);

  // Hydrate stored sessionStorage Jam session on tab reload & subscribe to SSE stream
  useEffect(() => {
    if (!jamSession) return;
    let active = true;

    if (!jamRoomRef.current || jamRoomRef.current.code !== jamSession.roomCode) {
      void fetch(`/api/jam/${encodeURIComponent(jamSession.roomCode)}`)
        .then(async (res) => {
          if (!active) return;
          if (res.status === 404) {
            resetJamState();
            return;
          }
          if (res.ok) {
            const data = (await res.json()) as { room?: JamRoomSnapshot };
            if (data.room && active) {
              const stamped = stampJamSnapshot(data.room);
              jamRoomRef.current = stamped;
              setJamRoom(stamped);
            }
          }
        })
        .catch(() => {});
    }

    const disconnect = connectJamEventStream(
      jamSession.roomCode,
      jamSession.participantId,
      {
        onSnapshot: (snap) => {
          if (!active) return;
          jamRoomRef.current = snap;
          setJamRoom(snap);
          if (!jamSession.hostToken) {
            applyListenerJamSync(snap, false);
          }
        },
        onMemberJoined: (snap) => {
          if (!active) return;
          jamRoomRef.current = snap;
          setJamRoom(snap);
        },
        onMemberLeft: (snap) => {
          if (!active) return;
          jamRoomRef.current = snap;
          setJamRoom(snap);
        },
        onMemberKicked: (ev) => {
          if (!active) return;
          if (ev.participantId === jamSession.participantId) {
            resetJamState();
            showToast('Bạn đã bị chủ phòng mời ra khỏi phòng Nghe chung.');
          }
        },
        onReaction: (rx) => {
          if (!active) return;
          appendUniqueJamReaction(rx);
        },
        onRoomEnded: () => {
          if (!active) return;
          const wasHost = Boolean(jamSession.hostToken);
          resetJamState();
          if (!wasHost) {
            showToast('Chủ phòng đã kết thúc phiên Nghe chung.');
          }
        },
      },
      jamSession.participantToken,
    );

    return () => {
      active = false;
      disconnect();
    };
  }, [
    appendUniqueJamReaction,
    applyListenerJamSync,
    jamSession,
    resetJamState,
    showToast,
  ]);

  // Host: automatically push /sync (400ms throttled) when discrete track, play/pause, or upcoming queue changes
  useEffect(() => {
    if (!isJamHost) return;
    scheduleHostJamSync();
  }, [activePlaying, activeTrack?.id, activeUpcoming, isJamHost, scheduleHostJamSync]);

  // Host: detect user scrubbing/seeking without subscribing App.tsx to 60fps progress state
  useEffect(() => {
    if (!isJamHost) return;
    let lastPos = playbackProgressStore.getSnapshot().position;
    let lastTs = Date.now();
    return playbackProgressStore.subscribe(() => {
      const now = Date.now();
      const pos = playbackProgressStore.getSnapshot().position;
      const expectedDelta = Math.max(0, (now - lastTs) / 1000);
      if (Math.abs(pos - lastPos - expectedDelta) > 1.8) {
        scheduleHostJamSync();
      }
      lastPos = pos;
      lastTs = now;
    });
  }, [isJamHost, scheduleHostJamSync]);

  // Listener: periodic post-grace drift check (respecting 3000ms grace & 2500ms seek cooldown)
  useEffect(() => {
    if (isJamHost || !jamRoom || !jamAudioUnlocked) return;
    const interval = window.setInterval(() => {
      if (jamRoomRef.current && jamAudioUnlockedRef.current) {
        applyListenerJamSync(jamRoomRef.current, false);
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [applyListenerJamSync, isJamHost, jamAudioUnlocked, jamRoom]);

  // Route /jam/:code intake -> navigate cleanly to '/', open 'jam' lobby with prefilled code (no auto-join)
  useEffect(() => {
    const match = /^\/jam\/([^/?#]+)\/?$/i.exec(pathname);
    if (!match) return;
    const rawCode = decodeURIComponent(match[1]);
    const normalized = normalizeJamCodeInput(rawCode);
    navigate('/', { replace: true });
    if (isMobileViewport || checkMobileViewport()) {
      pushMobileSheet('jam');
    } else {
      pushDesktopPanel('jam');
    }
    if (!normalized) {
      setJamError('Mã phòng mời không hợp lệ.');
      return;
    }
    setJamError(null);
    setPendingJamInviteCode(normalized);
  }, [isMobileViewport, navigate, pathname, pushDesktopPanel, pushMobileSheet]);

  // Render individual track row
  const renderTrackRow = (
    rawTrack: Track,
    index: number,
    context: PlaybackContext = { context_type: 'home_shelf' }
  ) => {
    const track = enrichTrackMeta(rawTrack);
    const audio = resolveAudio(track);
    const ytSelection = youtubeTrackSelection(track);
    const canPlay = Boolean(audio || ytSelection);
    const isCurrent = youtubeSelection
      ? Boolean(ytSelection && resolveOfficialYouTubeId(youtubeSelection.id) === resolveOfficialYouTubeId(ytSelection.id))
      : Boolean(audio && playerState.track?.id === audio.id);
    const isPlaying = youtubeSelection
      ? isCurrent && Boolean(youtubePlayback?.playing)
      : isCurrent && playerState.playing;
    const failed = !youtubeSelection && isCurrent && playerState.phase === 'error';
    const isLiked = favorites.some((t) => t.id === track.id);
    const effectiveDurationMs = track.duration_ms > 0
      ? track.duration_ms
      : (isCurrent ? Math.round(playbackProgressStore.getSnapshot().duration * 1000) : 0);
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
          const favQueue = clickedIdx >= 0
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
      <article className={`track-row ${isPlaying ? 'is-playing' : ''}${isCurrent ? ' is-current' : ''}`} key={track.id}>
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
              onError={(event) => { event.currentTarget.hidden = true; }}
            />
          )}
        </div>

        <button
          type="button"
          className="track-main-info"
          data-track-id={track.id} data-context-type={context.context_type} data-context-id={context.context_id} data-rank={index + 1}
          disabled={!canPlay}
          onClick={handleRowPlay}
        >
          <strong className="track-title">{track.title}</strong>
          <span className="track-artist">{track.artist}{!canPlay && ' · Cần bản audio'}{isPlaying && ' · Đang phát'}{failed && ' · Tạm thời không phát được'}</span>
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
          {!audioById.get(track.id)?.localFile && <button
            type="button"
            className={`track-action-btn track-save-action ${isLiked ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              toggleFavorite(track);
            }}
            aria-label={isLiked ? 'Bỏ yêu thích' : 'Yêu thích'}
          >
            <Heart size={16} fill={isLiked ? 'var(--accent)' : 'none'} color={isLiked ? 'var(--accent)' : 'currentColor'} />
          </button>}

          {track.provider !== 'youtube' && <AttributionBadge track={track} />}
        </div>

        <span className="track-duration-col">
          {effectiveDurationMs > 0 ? `${durationMin}:${durationSec}` : '—'}
        </span>

      </article>
    );
  };

  const libraryTracksList = useMemo(() => [...audioById.values()], [audioById]);

  const activeSidebarPlaylistId = useMemo(() => {
    if (pathname === '/playlists') return new URLSearchParams(search).get('id') ?? '';
    if (pathname.startsWith('/playlists/')) return decodeURIComponent(pathname.slice('/playlists/'.length));
    return '';
  }, [pathname, search]);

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
    activeTrack?.id,
    activeTrack?.title,
    activeTrack?.artist,
    activeTrack?.album,
    activeTrack?.artwork_url,
    activePlaying,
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

  useEffect(() => {
    if (user) setGuestPopoverOpen(false);
  }, [user]);

  const closeGuestPopover = useCallback((restoreFocus = false) => {
    if (supportsPopover && guestPopoverRef.current?.matches(':popover-open')) {
      try { guestPopoverRef.current.hidePopover(); } catch {}
    }
    setGuestPopoverOpen(false);
    if (restoreFocus && sidebarAddBtnRef.current?.isConnected) {
      queueMicrotask(() => sidebarAddBtnRef.current?.focus({ preventScroll: true }));
    }
  }, []);

  useLayoutEffect(() => {
    if (!guestPopoverOpen || user) return;
    const popEl = guestPopoverRef.current;
    const btnEl = sidebarAddBtnRef.current;
    if (!popEl || !btnEl) return;
    if (supportsPopover && !popEl.matches(':popover-open')) {
      try {
        (popEl as unknown as { showPopover(opts?: { source?: Element }): void }).showPopover({ source: btnEl });
      } catch {
        try { popEl.showPopover(); } catch {}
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
  }, [guestPopoverOpen, user]);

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

  const closeSidebarMenu = useCallback((restoreFocus = false) => {
    const triggerEl = sidebarMenu?.triggerEl;
    if (supportsPopover && sidebarMenuRef.current?.matches(':popover-open')) {
      try { sidebarMenuRef.current.hidePopover(); } catch {}
    }
    setSidebarMenu(null);
    if (restoreFocus && triggerEl && triggerEl.isConnected) {
      queueMicrotask(() => triggerEl.focus({ preventScroll: true }));
    }
  }, [sidebarMenu?.triggerEl]);

  useLayoutEffect(() => {
    if (!sidebarMenu) return;
    const el = sidebarMenuRef.current;
    if (!el) return;
    if (supportsPopover && !el.matches(':popover-open')) {
      try { el.showPopover(); } catch {}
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

  const handlePlayPlaylistTracks = useCallback((
    tracks: Track[],
    playlistName: string,
    startIndex = 0,
    replaceQueue = true,
  ) => {
    const clicked = tracks[startIndex] || tracks[0];
    if (!clicked) return;
    const videos = tracks
      .map((t) => youtubeTrackSelection(t))
      .filter((v): v is YouTubeVideo => v !== null)
      .map((v) => (replaceQueue ? { ...v, fromCollection: true } : v));
    const clickedVideo = youtubeTrackSelection(clicked);
    const startVideo = clickedVideo
      ? (replaceQueue ? { ...clickedVideo, fromCollection: true } : clickedVideo)
      : videos[0];
    if (startVideo) {
      const collectionIds = videos.map((v) => resolveOfficialYouTubeId(v.id));
      const ytStartIdx = videos.findIndex((v) => resolveOfficialYouTubeId(v.id) === resolveOfficialYouTubeId(startVideo.id));
      const queueSlice = replaceQueue && ytStartIdx >= 0 ? videos.slice(ytStartIdx) : videos;
      openYouTube({
        ...startVideo,
        queue: queueSlice.length ? queueSlice : [startVideo],
        queueName: playlistName,
        replaceQueue,
        ...(replaceQueue ? { deferAutoplay: true, collectionIds } : {}),
      });
    } else {
      playTrack(clicked, { context_type: 'playlist', context_id: playlistName, rank: startIndex + 1 }, 'track_switched', tracks);
    }
  }, [openYouTube, playTrack]);

  const handleAddPlaylistToQueue = useCallback((targetPlaylist: UserPlaylist) => {
    if (!targetPlaylist.videos.length) return;
    const tracks = targetPlaylist.videos.map((v) => playlistItemToTrack(v, targetPlaylist.name));
    const ytVideos = tracks
      .map((t) => youtubeTrackSelection(t))
      .filter((v): v is YouTubeVideo => v !== null)
      .map((v) => ({ ...v, manual: true }));

    if (youtubeSelectionRef.current) {
      if (ytVideos.length === 0) {
        showToast('Không thể chèn nhạc CC BY 4.0 vào hàng đợi YouTube.');
        return;
      }
      const curSel = youtubeSelectionRef.current;
      const curPlay = youtubePlaybackRef.current;
      const curQueue = youtubeQueueStateRef.current.queue.length
        ? youtubeQueueStateRef.current.queue
        : (curPlay?.queue ?? curSel.queue ?? [curSel]);
      const curIdx = curPlay?.index ?? youtubeQueueStateRef.current.index ?? 0;
      let insertIdx = curIdx + 1;
      while (insertIdx < curQueue.length && curQueue[insertIdx]?.manual) insertIdx++;
      const nextQueue = [...curQueue.slice(0, insertIdx), ...ytVideos, ...curQueue.slice(insertIdx)];
      syncYouTubeQueue(nextQueue, { count: nextQueue.length });
      showToast(`Đã thêm ${ytVideos.length} bài hát từ “${targetPlaylist.name}” vào hàng đợi.`);
      return;
    }

    const nativeAudioTracks = tracks.map((t) => resolveAudio(t)).filter((t): t is QueueTrack => t !== undefined);
    if (player.getSnapshot().track && nativeAudioTracks.length > 0) {
      updateQueue((current) => {
        let next = current;
        for (const audioTrack of nativeAudioTracks) {
          next = appendToEndQueue(next, audioTrack, { context_type: 'playlist', context_id: targetPlaylist.name });
        }
        return next;
      });
      showToast(`Đã thêm ${nativeAudioTracks.length} bài hát từ “${targetPlaylist.name}” vào hàng đợi.`);
      return;
    }

    if (ytVideos.length > 0) {
      const collectionIds = ytVideos.map((v) => resolveOfficialYouTubeId(v.id));
      openYouTube({
        ...ytVideos[0],
        queue: ytVideos,
        queueName: targetPlaylist.name,
        replaceQueue: true,
        deferAutoplay: true,
        collectionIds,
      });
      showToast(`Đã thêm ${ytVideos.length} bài hát từ “${targetPlaylist.name}” vào hàng đợi.`);
      return;
    }

    if (nativeAudioTracks.length > 0) {
      updateQueue((current) => {
        let next = current;
        for (const audioTrack of nativeAudioTracks) {
          next = appendToEndQueue(next, audioTrack, { context_type: 'playlist', context_id: targetPlaylist.name });
        }
        return next;
      });
      showToast(`Đã thêm ${nativeAudioTracks.length} bài hát từ “${targetPlaylist.name}” vào hàng đợi.`);
    }
  }, [openYouTube, resolveAudio, showToast, syncYouTubeQueue, updateQueue]);

  const handleSidebarDeletePlaylist = useCallback((targetPlaylist: UserPlaylist) => {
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
    const viewingDeleted = (pathname === '/playlists' || pathname.startsWith('/playlists/'))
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
  }, [activeSidebarPlaylistId, navigate, pathname, showToast, user]);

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
  }, [navigate, showToast, user]);

  function openSidebarMenuFromButton(event: ReactMouseEvent<HTMLButtonElement>, pl: UserPlaylist) {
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
  }

  function openSidebarMenuAtPoint(event: ReactMouseEvent<HTMLLIElement>, pl: UserPlaylist) {
    event.preventDefault();
    event.stopPropagation();
    const triggerEl = event.currentTarget.querySelector<HTMLButtonElement>('.sidebar-pl-more');
    setSidebarMenu({
      playlist: pl,
      point: { x: event.clientX, y: event.clientY },
      triggerEl,
    });
  }

  function handleSidebarMenuKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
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

  const matchesSidebarQuery = useCallback((label: string) => {
    if (!sidebarPlFilterOpen || !sidebarPlFilter.trim()) return true;
    const normTerm = normalizeMusicQuery(sidebarPlFilter);
    const rawTerm = sidebarPlFilter.trim().toLocaleLowerCase('vi');
    return normTerm
      ? normalizeMusicQuery(label).includes(normTerm)
      : label.toLocaleLowerCase('vi').includes(rawTerm);
  }, [sidebarPlFilter, sidebarPlFilterOpen]);

  const matchesMobileQuery = useCallback((label: string) => {
    if (!mobileLibSearchOpen || !mobileLibQuery.trim()) return true;
    const normTerm = normalizeMusicQuery(mobileLibQuery);
    const rawTerm = mobileLibQuery.trim().toLocaleLowerCase('vi');
    return normTerm
      ? normalizeMusicQuery(label).includes(normTerm)
      : label.toLocaleLowerCase('vi').includes(rawTerm);
  }, [mobileLibQuery, mobileLibSearchOpen]);

  const filteredMobilePlaylists = useMemo(() => {
    const filtered = sidebarPlaylists.filter((pl) => matchesMobileQuery(pl.name));
    if (sidebarSortMode === 'alpha') {
      return [...filtered].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    }
    return filtered;
  }, [matchesMobileQuery, sidebarPlaylists, sidebarSortMode]);

  const showMobilePinnedFavorites = (sidebarCategory === 'all' || sidebarCategory === 'favorites')
    && matchesMobileQuery('Bài hát yêu thích');
  const showMobilePinnedLocal = (sidebarCategory === 'all' || sidebarCategory === 'local')
    && matchesMobileQuery('Thư viện cục bộ');
  const showMobilePlaylistItems = sidebarCategory === 'all' || sidebarCategory === 'playlists';
  const showMobileSavedFallback = showMobilePlaylistItems
    && (!user || sidebarPlaylists.length === 0)
    && matchesMobileQuery('Danh sách đã lưu');
  const hasVisibleMobileItems = showMobilePinnedFavorites
    || showMobilePinnedLocal
    || (Boolean(user) && showMobilePlaylistItems && filteredMobilePlaylists.length > 0)
    || showMobileSavedFallback;

  const filteredSidebarPlaylists = useMemo(() => {
    const filtered = sidebarPlaylists.filter((pl) => matchesSidebarQuery(pl.name));
    if (sidebarSortMode === 'alpha') {
      return [...filtered].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    }
    return filtered;
  }, [matchesSidebarQuery, sidebarPlaylists, sidebarSortMode]);

  const showPinnedFavorites = (sidebarCategory === 'all' || sidebarCategory === 'favorites')
    && matchesSidebarQuery('Bài hát yêu thích');
  const showPinnedLocal = (sidebarCategory === 'all' || sidebarCategory === 'local')
    && matchesSidebarQuery('Thư viện cục bộ');
  const showPlaylistItems = sidebarCategory === 'all' || sidebarCategory === 'playlists';
  const showSavedPlaylistsFallback = showPlaylistItems
    && (!user || sidebarPlaylists.length === 0)
    && matchesSidebarQuery('Danh sách đã lưu');
  const hasVisibleSidebarItems = showPinnedFavorites
    || showPinnedLocal
    || (Boolean(user) && showPlaylistItems && filteredSidebarPlaylists.length > 0)
    || showSavedPlaylistsFallback;

  const handleToggleAddPanel = useCallback((playlistId?: string) => {
    if (playlistId) setAddPanelPlaylistId(playlistId);
    toggleRightPanel('playlist-add');
  }, [toggleRightPanel]);

  const handleActivePlaylistChange = useCallback((playlistId: string | null) => {
    setAddPanelPlaylistId(playlistId);
    if (!playlistId) {
      removeDesktopPanel('playlist-add');
    }
  }, [removeDesktopPanel]);

  const handlePlaylistDeleted = useCallback(() => {
    removeDesktopPanel('playlist-add');
  }, [removeDesktopPanel]);

  const activeAddPlaylist = useMemo(() => {
    if (!sidebarPlaylists.length) return null;
    if (addPanelPlaylistId) {
      return sidebarPlaylists.find((p) => p.id === addPanelPlaylistId) ?? sidebarPlaylists[0];
    }
    return sidebarPlaylists[0];
  }, [addPanelPlaylistId, sidebarPlaylists]);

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
      : (pathname.startsWith('/album/') || pathname.startsWith('/artist/'))
        ? pathname
        : `/${pathname.split('/')[1] || ''}`;

  const routeTint = pathname === '/'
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
      <a className="skip-link" href="#main">Đến nội dung chính</a>

      {/* Full-Width Topbar */}
      <header className="topbar">
        <div className="topbar-left">
          <Link className="brand" to="/" aria-label="SW Music · Trang chủ">
            <AudioLines className="brand-glyph" size={20} aria-hidden="true" />
            <span>SW<span> Music</span></span>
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
          <nav className="topbar-global-nav" aria-label="Điều hướng chính">
            <NavLink to="/" end className="topbar-home-btn" aria-label="Khám phá" title="Khám phá">
              <Home size={20} aria-hidden="true" />
            </NavLink>
            <NavLink
              to="/albums"
              className={({ isActive }) => `topbar-album-btn${isActive || pathname.startsWith('/album/') ? ' active' : ''}`}
              aria-label="Album"
              title="Album"
            >
              <Disc3 size={18} aria-hidden="true" />
              <span>Album</span>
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
          <Link to="/settings" className="topbar-icon" aria-label="Cài đặt" title="Cài đặt"><Settings size={19} /></Link>
          {user ? (
            <Link to="/account" className="account-trigger" data-account-trigger aria-label="Tài khoản" title={user.displayName}>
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
              state={{ from: isAuthScreen ? ((location.state as { from?: string } | null)?.from ?? '/') : `${pathname}${search}` }}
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
            <button
              type="button"
              className="sidebar-heading"
              onClick={toggleSidebarCollapse}
            >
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
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => closeGuestPopover(true)}
                  >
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
            <div
              className="sidebar-lib-chips"
              role="group"
              aria-label="Lọc mục Thư viện"
            >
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
              {SIDEBAR_FILTER_CHIPS.filter((chip) => sidebarCategory === 'all' || sidebarCategory === chip.id).map((chip) => {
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
              })}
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
                      if (!sidebarPlFilter.trim() && !(nextEl instanceof Element && nextEl.closest('.sidebar-pl-filter'))) {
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

              {user && showPlaylistItems && filteredSidebarPlaylists.map((pl) => {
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

        {/* Main Content Area */}
        <main id="main" ref={main} tabIndex={-1}>

          {/* Routes */}
          <div key={routeStageKey} className="route-stage-enter">
          <Routes>
            <Route path="/" element={<DiscoveryView tracks={licensedAudio} user={user} favorites={favorites} recentPlayed={recentPlayed} onPlayRadio={localLibraryLoading ? undefined : playRadio}
              onPlayAudio={(track) => playTrack(track, licensedAudioContext, 'track_switched', licensedAudio)}
              onPlayYouTube={openYouTube}
              onPlayAlbum={handlePlayAlbum}
              activeQueueName={youtubeSelection?.queueName}
              activeTrackId={youtubeSelection ? resolveOfficialYouTubeId(youtubePlayback?.video?.id ?? youtubeSelection.id) : null}
              activeArtworkUrl={activeTrack?.artwork_url ?? null}
              activePlaying={activePlaying}
              onTogglePlayback={youtubeSelection ? () => youtubeControls.current?.toggle() : togglePlayback} />} />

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
                    onPlayTrack={(track, context, explicitQueue) => playTrack(track, context, 'track_switched', explicitQueue)}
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

            <Route path="/favorites" element={
              <Suspense fallback={<DetailHeroTracksSkeleton label="Đang tải bài hát yêu thích" />}>
                <FavoritesPage tracks={enrichedFavorites} hasProfile={Boolean(user)} checkingAvailability={false}
                  canPlayTrack={(track) => Boolean(resolveAudio(track) || youtubeTrackSelection(track))}
                  loading={account.sessionLoading || Boolean(user && !account.favoritesReady && !account.favoritesError)}
                  loadError={account.favoritesError} onRetry={account.retryFavorites}
                  onOpenProfile={goToLogin}
                  onPlay={(track, context, queue, replaceQueue = true) => {
                    const audio = resolveAudio(track);
                    const ytVideo = youtubeTrackSelection(track);
                    if (!audio && ytVideo) {
                      const ytQueue = (queue ?? [track]).flatMap((t): YouTubeVideo[] => {
                        const v = youtubeTrackSelection(t);
                        return v ? [{ ...v, artwork_url: t.artwork_url, duration_ms: t.duration_ms, ...(replaceQueue ? { fromCollection: true } : {}) }] : [];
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
                  onTogglePlayback={youtubeSelection ? () => youtubeControls.current?.toggle() : togglePlayback} />
              </Suspense>
            } />
            <Route path="/playlists" element={playlistsRouteElement} />
            <Route path="/playlists/:id" element={playlistsRouteElement} />

            <Route
              path="/login"
              element={
                <Suspense fallback={<AuthRouteSkeleton />}>
                  <AuthPage
                    mode="login"
                    user={user}
                    onLogin={async (fields) => { await account.login(fields); showToast('Đã đăng nhập.'); }}
                    onRegister={async (fields) => { await account.register(fields); showToast('Đã tạo tài khoản.'); }}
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
                    onLogin={async (fields) => { await account.login(fields); showToast('Đã đăng nhập.'); }}
                    onRegister={async (fields) => { await account.register(fields); showToast('Đã tạo tài khoản.'); }}
                  />
                </Suspense>
              }
            />

            <Route path="/account" element={user ? (
              <Suspense fallback={<DetailHeroTracksSkeleton rows={4} label="Đang tải tài khoản" />}>
                <AccountPage key={user.id} user={user} onUpdateProfile={account.updateProfile} onChangePassword={account.changePassword}
                  onDeleteTelemetry={async () => {
                    await telemetry.erase();
                    clearInteractionSignals(user.id);
                    clearInteractionSignals('guest');
                  }}
                  onLogout={async () => {
                    clearInteractionSignals(user.id);
                    await account.logout();
                    showToast('Đã đăng xuất.');
                  }}>
                  <DemoFavoritesImport onImport={account.importFavorites} />
                </AccountPage>
              </Suspense>
            ) : (
              <section className="account-page" aria-labelledby="signed-out-account-title">
                <header className="account-page-header"><h1 id="signed-out-account-title">Tài khoản</h1></header>
                <p>{account.sessionLoading ? 'Đang kiểm tra phiên đăng nhập…' : account.sessionError || 'Đăng nhập để quản lý hồ sơ và bài yêu thích.'}</p>
                <button type="button" className="account-primary" onClick={goToLogin}>Đăng nhập</button>
              </section>
            )} />

            <Route
              path="/library"
              element={
                <Suspense fallback={<DetailHeroTracksSkeleton rows={5} label="Đang tải thư viện" />}>
                  <LocalLibraryPage tracks={localTracks} onChange={replaceLocalTracks} activeId={playerState.track?.id} playing={playerState.playing}
                    loading={localLibraryLoading} loadError={localLibraryError} onTogglePlayback={togglePlayback}
                    onPlayTrack={(track, context, tracks) => playTrack(track, context, 'track_switched', tracks)}
                    onAddToQueue={appendToQueue} onTrackRemoved={removeLibraryTrackFromQueue} onNotify={showToast} />
                </Suspense>
              }
            />

            {/* SETTINGS PAGE */}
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

            <Route path="/analytics" element={<Suspense fallback={<DetailHeroTracksSkeleton rows={6} label="Đang tải Analytics Studio" />}><AnalyticsStudioView /></Suspense>} />
            <Route path="/studio" element={<Suspense fallback={<DetailHeroTracksSkeleton rows={6} label="Đang tải Analytics Studio" />}><AnalyticsStudioView /></Suspense>} />
            <Route path="/albums" element={<Suspense fallback={<AlbumsGridSkeleton />}><AlbumsPage onPlayAlbum={handlePlayAlbum} onAddToQueue={(track, context) => appendToQueue(track, context)} /></Suspense>} />
            <Route path="/album/:id" element={
              <Suspense fallback={<DetailHeroTracksSkeleton label="Đang tải album" />}>
                <AlbumDetailView
                  onPlayTrack={handlePlayAlbumTrack}
                  onPlayQueue={(track, context, queue, replaceQueue) => handlePlayAlbumTrack(track, context, queue, replaceQueue)}
                  onAddToQueue={(track, context) => appendToQueue(track, context)}
                  onTogglePlayback={youtubeSelection ? () => youtubeControls.current?.toggle() : togglePlayback}
                  activeTrackId={activeTrack?.id ?? null}
                  activePlaying={activePlaying}
                />
              </Suspense>
            } />

            <Route path="/artist/:slug" element={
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
                  onTogglePlayback={youtubeSelection ? () => youtubeControls.current?.toggle() : togglePlayback}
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
            } />

            <Route path="/jam/:code" element={null} />

            {/* 404 CATCH-ALL */}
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
        onTogglePlayback={youtubeSelection ? () => youtubeControls.current?.toggle() : togglePlayback}
        checkingAvailability={false}
        canStartQueued={hasNext || radioPool.length > 0}
        queueCount={activeUpcoming.length}
        queueOpen={queueOpen}
        onToggleQueue={toggleQueue}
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
            onTogglePlayback={youtubeSelection ? () => youtubeControls.current?.toggle() : togglePlayback}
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
            onTogglePlayback={youtubeSelection ? () => youtubeControls.current?.toggle() : togglePlayback}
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
            onOpenShareStudio={activeTrack ? () => {
              try {
                window.focus();
              } catch {
                // Ignore focus restriction on secondary window
              }
              setShareStudioTrack(activeTrack);
              setShareStudioOpen(true);
            } : undefined}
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
          key={youtubeSelection.playlist ? `playlist:${youtubeSelection.playlist.watchUrl ?? youtubeSelection.playlist.id}` : 'sw-queue'}
          audioOnly={true}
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

      {/* Unified Right Panel Shell (Queue · Lyrics · Add to Playlist) */}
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
            onPointerDown={(event) => {
              if (!event.isPrimary || rpDragRef.current) return;
              const shell = rightPanelRef.current;
              if (!shell) return;
              try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
              shell.style.transition = 'none';
              rpDragRef.current = {
                pointerId: event.pointerId,
                startY: event.clientY,
                startTime: performance.now(),
                lastDy: 0,
                dragged: false,
              };
            }}
            onPointerMove={(event) => {
              const drag = rpDragRef.current;
              const shell = rightPanelRef.current;
              if (!drag || drag.pointerId !== event.pointerId || !shell) return;
              const rawDy = event.clientY - drag.startY;
              const dy = rawDy < 0 ? rawDy * 0.2 : rawDy;
              if (Math.abs(rawDy) > 6) drag.dragged = true;
              drag.lastDy = Math.max(0, dy);
              shell.style.transform = `translateY(${dy}px)`;
            }}
            onPointerUp={(event) => {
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
            }}
            onPointerCancel={() => {
              rpDragRef.current = null;
              if (rightPanelRef.current) {
                rightPanelRef.current.style.transition = '';
                rightPanelRef.current.style.transform = '';
              }
            }}
            onClick={(event) => {
              if (event.detail === 0) closeRightPanel();
            }}
          >
            <span aria-hidden="true" />
          </button>
          {!isMobileViewport && !isAuthScreen && [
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
                    onTogglePlayback={youtubeSelection ? () => youtubeControls.current?.toggle() : togglePlayback}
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
                            {activeTrack.title}{activeTrack.artist ? ` • ${activeTrack.artist}` : ''}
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
          className={`mobile-nav-lib-btn${mobileLibraryOpen || pathname.startsWith('/favorites') || pathname.startsWith('/library') || pathname.startsWith('/playlists') ? ' active' : ''}`}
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
        <section
          id="mobile-library-sheet"
          className="mobile-library-sheet"
          aria-label="Thư viện"
        >
          <header className="mobile-library-header">
            <div className="mobile-library-title-wrap">
              <Link
                to={user ? '/account' : '/login'}
                className="mobile-lib-avatar"
                aria-label={user ? 'Tài khoản' : 'Đăng nhập'}
                onClick={() => setMobileLibraryOpen(false)}
              >
                {user
                  ? ((user.displayName || user.email || 'U').trim().charAt(0).toUpperCase() || 'U')
                  : 'S'}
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
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setMobileGuestAuthPrompt(false)}
                >
                  Để sau
                </button>
                <button type="button" className="btn-primary" onClick={goToLogin}>
                  Đăng nhập
                </button>
              </div>
            </div>
          )}

          <div className="sidebar-lib-chips mobile-library-chips" role="group" aria-label="Lọc mục Thư viện trên điện thoại">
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
            {SIDEBAR_FILTER_CHIPS.filter((chip) => sidebarCategory === 'all' || sidebarCategory === chip.id).map((chip) => {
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
            })}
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
              {mobileLibView === 'list' ? <LayoutGrid size={17} aria-hidden="true" /> : <List size={17} aria-hidden="true" />}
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
                    <NavLink
                      to="/library"
                      className="mobile-lib-item"
                      onClick={() => setMobileLibraryOpen(false)}
                    >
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

                {user && showMobilePlaylistItems && filteredMobilePlaylists.map((pl) => {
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
                          <PlaylistCoverArtwork videos={pl.videos} variant={mobileLibView === 'grid' ? 'hero' : 'thumb'} />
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

      {/* Mobile Layered Sheet Stack (NowPlaying · Lyrics · Queue · AddToPlaylist) */}
      {!isAuthScreen && [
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
          <div
            className="mobile-sheet-surface"
            ref={(el) => {
              if (el) mobileSurfaceRefs.current[sheet.id] = el;
              else delete mobileSurfaceRefs.current[sheet.id];
            }}
          >
            <button
              type="button"
              className="rp-sheet-handle"
              aria-label="Kéo xuống hoặc chạm để đóng"
              onPointerDown={(event) => {
                if (!event.isPrimary || sheetDragRef.current || sheet.state !== 'open' || sheet.depth !== 0) return;
                const surface = mobileSurfaceRefs.current[sheet.id];
                if (!surface) return;
                try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
                surface.style.transition = 'none';
                sheetDragRef.current = {
                  sheetId: sheet.id,
                  pointerId: event.pointerId,
                  startY: event.clientY,
                  startTime: performance.now(),
                  lastDy: 0,
                  dragged: false,
                };
              }}
              onPointerMove={(event) => {
                const drag = sheetDragRef.current;
                const surface = mobileSurfaceRefs.current[sheet.id];
                if (!drag || drag.pointerId !== event.pointerId || drag.sheetId !== sheet.id || !surface) return;
                const rawDy = event.clientY - drag.startY;
                const dy = rawDy < 0 ? rawDy * 0.2 : rawDy;
                if (Math.abs(rawDy) > 6) drag.dragged = true;
                drag.lastDy = Math.max(0, dy);
                surface.style.transform = `translate3d(0, ${dy}px, 0)`;
              }}
              onPointerUp={(event) => {
                const drag = sheetDragRef.current;
                if (!drag || drag.pointerId !== event.pointerId || drag.sheetId !== sheet.id) return;
                sheetDragRef.current = null;
                const surface = mobileSurfaceRefs.current[sheet.id];
                const elapsed = Math.max(1, performance.now() - drag.startTime);
                const velocity = drag.lastDy / elapsed;
                const shouldDismiss = !drag.dragged || drag.lastDy > 90 || (drag.lastDy > 24 && velocity > 0.35);
                if (surface) {
                  surface.style.transition = '';
                  surface.style.transform = shouldDismiss ? 'translate3d(0, 100%, 0)' : '';
                }
                if (shouldDismiss) popMobileSheet();
              }}
              onPointerCancel={() => {
                const drag = sheetDragRef.current;
                if (!drag || drag.sheetId !== sheet.id) return;
                sheetDragRef.current = null;
                const surface = mobileSurfaceRefs.current[sheet.id];
                if (surface) {
                  surface.style.transition = '';
                  surface.style.transform = '';
                }
              }}
              onClick={(event) => {
                if (event.detail === 0 && sheet.state === 'open' && sheet.depth === 0) popMobileSheet();
              }}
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
                    : (hasNext ? handleNext : undefined)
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
                        {activeTrack.title}{activeTrack.artist ? ` • ${activeTrack.artist}` : ''}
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
