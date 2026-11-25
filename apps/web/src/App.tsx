import { useCallback, useRef, useState, useEffect, useSyncExternalStore, useMemo } from 'react';
import { NavLink, Route, Routes, Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AudioLines,
  ListPlus,
  ListStart,
  Disc3,
  Heart,
  Library,
  Settings,
  Music,
  CheckCircle,
  User,
  X,
  BarChart3,
  ListMusic
} from 'lucide-react';
import type { EndReason, Track, PlaybackContext } from '@swmusic/contracts';
import { player } from './player/engine';
import { PlayerBar } from './components/PlayerBar';
import { QueuePanel } from './components/QueuePanel';
import { AuthModal } from './components/AuthModal';
import { AccountPage } from './components/AccountPage';
import { DemoFavoritesImport } from './components/DemoFavoritesImport';
import { NowPlayingSheet } from './components/NowPlayingSheet';
import { SyncedLyricsView } from './components/SyncedLyricsView';
import { LocalLibraryPage } from './components/LocalLibraryPage';
import { FavoritesPage } from './components/FavoritesPage';
import { AnalyticsStudioView } from './components/AnalyticsStudioView';
import { AlbumDetailView, type AlbumDetailData } from './components/AlbumDetailView';
import { AlbumsPage } from './components/AlbumsPage';
import { DiscoveryView } from './components/DiscoveryView';
import { YouTubePlaylistsPage } from './components/YouTubePlaylistsPage';
import { YouTubeEmbedPlayer, type YouTubeControls, type YouTubePlayback } from './components/YouTubeEmbedPlayer';
import { CommandPaletteSearch } from './components/CommandPaletteSearch';
import { TopbarSearch } from './components/TopbarSearch';
import { SearchResultsPage } from './components/SearchResultsPage';
import {
  RECENT_SEARCH_KEY,
  readRichRecentSearches,
  upsertRichRecentSearch,
  type RichRecentSearch,
} from './components/useUnifiedSearch';
import { AttributionBadge } from './components/AttributionBadge';
import { listLocalTracks, type LocalTrack } from './player/localLibrary';
import { appendQueue, appendToEndQueue, currentIndex, deleteFromQueue, editUpcoming, insertNextQueue, selectQueue, upcomingEntries, type QueueTrack } from './player/playbackQueue';
import { audioRadioContext, audioRadioPool, buildComprehensiveRadioPool, extendAudioRadioQueue, licensedAudioContext, startAudioRadioQueue } from './player/audioRadio';
import { nextQueueEntry, nextRepeatMode, previousQueueEntry, setQueueShuffle, type RepeatMode, type TransportQueue } from './player/queueTransport';
import { useTelemetryConsent } from './analytics/useTelemetryConsent';
import { getOpenCatalogTrack, normalizeMusicQuery, openCatalogShelves } from './data/openCatalog';
import { ALL_HOT_TRACKS, ALL_CURATED_SHELVES } from './data/curatedTracks';
import { CURATED_ALBUMS, albumTracksToAllPlayable } from './data/curatedAlbums';
import { youtubeCuratedSongPool } from './data/youtubeDiscoveryCatalog';
import { youtubeTrackSelection, parseYouTubeSelection, resolveOfficialYouTubeId, isInAppTrack, type YouTubeSelection, type YouTubeVideo } from './player/trackSources';
import { MAX_HISTORY, MAX_SEEN_HISTORY, TARGET_UPCOMING, shuffleYouTubeQueue, transitionYouTubeQueue } from './player/youtubeAutoplay';
import { saveInteractionSignal, clearInteractionSignals } from './player/personalRecommender';
import { useAccountState } from './account/useAccountState';

const queueSessionKey = 'swmusic.queue_session.v1';
const lastPlaybackKey = 'swmusic.last_playback.v1';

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

export function toYouTubeTrack(video: YouTubeVideo, durationSeconds: number = 0): Track {
  const cleanId = resolveOfficialYouTubeId(video.id);
  return {
    id: cleanId,
    title: video.title,
    artist: video.artist || 'YouTube',
    artwork_url: `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`,
    provider: 'youtube',
    youtube_id: cleanId,
    source_url: `https://www.youtube.com/watch?v=${cleanId}`,
    streamable: true,
    analytics_allowed: false,
    duration_ms: Math.round(durationSeconds * 1000),
  };
}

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
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  const main = useRef<HTMLElement>(null);

  // Search state
  const [query, setQuery] = useState('');
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [recentSearches, setRecentSearches] = useState<RichRecentSearch[]>(readRichRecentSearches);
  const recentSearchTerms = useMemo(() => recentSearches.map((entry) => entry.query), [recentSearches]);
  const urlSearchQuery = useMemo(() => (pathname === '/search' ? new URLSearchParams(search).get('q') ?? '' : ''), [pathname, search]);

  // Auth & UI state
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isLyricsOpen, setIsLyricsOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const lastLoggedTrackRef = useRef<{ trackId: string; userId: string | null } | null>(null);
  const [recentPlayed, setRecentPlayed] = useState<Track[]>(() => {
    try {
      const stored = localStorage.getItem('swmusic.recently_played.guest') ?? localStorage.getItem('swmusic.recently_played');
      if (!stored) return [];
      const parsed = JSON.parse(stored) as Track[];
      return parsed.filter((track) => track && typeof track.id === 'string');
    } catch {
      return [];
    }
  });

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
        queueName: selection.queueName ?? curSel?.queueName,
        playRequestId: nextPlayReqId,
      };
    }

    const nextCount = (finalQueue?.length ?? 0) || 1;
    const nextIndex = selection.playlist ? 0 : youtubeQueueStateRef.current.index;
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
  }, []);

  const updateYouTubePlayback = useCallback((patch: Partial<YouTubePlayback>) => {
    if (!youtubeActiveRef.current) return;
    setYoutubePlayback((prev) => {
      const nextState = prev ? { ...prev, ...patch } : null;
      if (nextState) {
        youtubeQueueStateRef.current = {
          queue: nextState.queue ?? youtubeQueueStateRef.current.queue,
          index: typeof nextState.index === 'number' ? nextState.index : youtubeQueueStateRef.current.index,
        };
      }
      return nextState;
    });
  }, []);

  const handleBotPlay = useCallback(async (queryOrUrl: string) => {
    try {
      const parsed = parseYouTubeSelection(queryOrUrl);
      if (parsed) {
        openYouTube({ ...parsed, queue: parsed.playlist ? undefined : [parsed] });
        return { ok: true, title: parsed.title };
      }
      // Match against official curated library first for song/artist queries
      const clean = queryOrUrl.trim().replace(/^(?:!play|\/play|!p|\/p)\s+/i, '');
      const norm = normalizeMusicQuery(clean);
      if (norm) {
        const matched = youtubeAutoplayPool.find(
          (song) => normalizeMusicQuery(song.title).includes(norm) || normalizeMusicQuery(`${song.title} ${song.artist ?? ''}`).includes(norm)
        );
        if (matched) {
          openYouTube({ ...matched, queue: [matched] });
          return { ok: true, title: matched.title };
        }
      }
      const res = await fetch(`/api/youtube/resolve?q=${encodeURIComponent(queryOrUrl)}`);
      if (res.ok) {
        const data = await res.json() as { track?: { id?: string; title?: string; artist?: string } };
        if (data.track?.id) {
          const selection: YouTubeSelection = {
            id: data.track.id,
            title: data.track.title || queryOrUrl,
            artist: data.track.artist,
          };
          openYouTube({ ...selection, queue: [selection] });
          return { ok: true, title: selection.title };
        }
      }
      return { ok: false, error: 'Không tìm thấy bài hát trên YouTube.' };
    } catch {
      return { ok: false, error: 'Lỗi kết nối khi tìm bài hát.' };
    }
  }, [openYouTube]);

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

  const handleBotQueue = useCallback(async (queryOrUrl: string) => {
    try {
      const parsed = parseYouTubeSelection(queryOrUrl);
      if (parsed) {
        const manualParsed: YouTubeVideo = { ...parsed, manual: true };
        if (!insertManualYouTubeVideo(manualParsed, false)) {
          openYouTube({ ...parsed, queue: parsed.playlist ? undefined : [parsed] });
        }
        showToast(`Đã thêm “${parsed.title}” vào hàng đợi.`);
        return { ok: true, title: parsed.title };
      }
      // Match against official curated library first for song/artist queries
      const clean = queryOrUrl.trim().replace(/^(?:!play|\/play|!p|\/p)\s+/i, '');
      const norm = normalizeMusicQuery(clean);
      if (norm) {
        const matched = youtubeAutoplayPool.find(
          (song) => normalizeMusicQuery(song.title).includes(norm) || normalizeMusicQuery(`${song.title} ${song.artist ?? ''}`).includes(norm)
        );
        if (matched) {
          const manualMatched: YouTubeVideo = { ...matched, manual: true };
          if (!insertManualYouTubeVideo(manualMatched, false)) {
            openYouTube({ ...matched, queue: [matched] });
          }
          showToast(`Đã thêm “${matched.title}” vào hàng đợi.`);
          return { ok: true, title: matched.title };
        }
      }
      const res = await fetch(`/api/youtube/resolve?q=${encodeURIComponent(queryOrUrl)}`);
      if (res.ok) {
        const data = await res.json() as { track?: { id?: string; title?: string; artist?: string } };
        if (data.track?.id) {
          const video: YouTubeVideo = {
            id: data.track.id,
            title: data.track.title || queryOrUrl,
            artist: data.track.artist,
            manual: true,
          };
          if (insertManualYouTubeVideo(video, false)) {
            // Added cleanly to active YouTube queue
          } else if (playerState.playing || playerState.track) {
            showToast(`Đã thêm “${video.title}” vào danh sách chờ.`);
            return { ok: true, title: video.title };
          } else {
            openYouTube({ ...video, queue: [video] });
          }
          showToast(`Đã thêm “${video.title}” vào hàng đợi.`);
          return { ok: true, title: video.title };
        }
      }
      return { ok: false, error: 'Không tìm thấy bài hát trên YouTube.' };
    } catch {
      return { ok: false, error: 'Lỗi kết nối khi thêm vào hàng đợi.' };
    }
  }, [insertManualYouTubeVideo, openYouTube]);

  const account = useAccountState();
  const telemetry = useTelemetryConsent(account.user?.id);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [isMobileSheetOpen, setIsMobileSheetOpen] = useState(false);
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
    ?? (track.provider === 'youtube' ? localByIdentity.get(trackIdentity(track)) : undefined), [audioById, localByIdentity]);
  const [localLibraryLoading, setLocalLibraryLoading] = useState(true);
  const [localLibraryError, setLocalLibraryError] = useState('');
  const playerState = useSyncExternalStore(player.subscribe, player.getSnapshot);
  const showLyricsRail = isLyricsOpen;
  const [extendedPlayer, setExtendedPlayer] = useState(false);

  // Favorites state
  const { user } = account;
  const favorites = account.favorites;

  useEffect(() => {
    lastLoggedTrackRef.current = null;
    const accountKey = `swmusic.recently_played.${user ? user.id : 'guest'}`;
    try {
      const stored = localStorage.getItem(accountKey);
      if (stored) {
        const parsed = JSON.parse(stored) as Track[];
        setRecentPlayed(parsed.filter((track) => track && typeof track.id === 'string'));
      } else {
        setRecentPlayed([]);
      }
    } catch {
      setRecentPlayed([]);
    }
  }, [user?.id]);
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
          player.restoreTrack(parsed.track, parsed.position || 0);
        }
      }
    } catch {}
  }, []);

  // Persist playback state on track / position changes
  useEffect(() => {
    if (!playerState.track) return;
    try {
      localStorage.setItem(lastPlaybackKey, JSON.stringify({
        track: {
          ...playerState.track,
          localFile: undefined,
          lyricLines: undefined
        },
        position: playerState.position,
        duration: playerState.duration
      }));
    } catch {}
  }, [playerState.track?.id, Math.floor(playerState.position / 5)]);

  const showToast = useCallback((msg: string) => setToastMessage(msg), []);

  useEffect(() => {
    if (!toastMessage) return;
    const timeout = setTimeout(() => setToastMessage(null), 3500);
    return () => clearTimeout(timeout);
  }, [toastMessage]);

  useEffect(() => {
    const current: Track | null = youtubeSelection && youtubePlayback?.video
      ? toYouTubeTrack(youtubePlayback.video, youtubePlayback.duration)
      : playerState.track && playerState.playing ? playerState.track : null;

    if (!current) return;
    const currentUserId = user?.id ?? null;
    if (lastLoggedTrackRef.current?.trackId === current.id && lastLoggedTrackRef.current?.userId === currentUserId) {
      return;
    }
    lastLoggedTrackRef.current = { trackId: current.id, userId: currentUserId };

    setRecentPlayed((prev) => {
      const filtered = prev.filter((t) => t.id !== current.id);
      const updated = [current, ...filtered].slice(0, 30);
      try {
        const accountKey = `swmusic.recently_played.${currentUserId ?? 'guest'}`;
        localStorage.setItem(accountKey, JSON.stringify(updated));
      } catch { }
      return updated;
    });
  }, [playerState.track?.id, playerState.playing, youtubeSelection?.id, youtubePlayback?.video?.id, youtubePlayback?.playing, user?.id]);

  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
    setPaletteOpen(false);
    if (pathname === '/search') setQuery(urlSearchQuery);
  }, [pathname, urlSearchQuery]);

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
    setRepeat((prev) => nextRepeatMode(prev));
  }, []);

  function playTrack(
    track: QueueTrack,
    context: PlaybackContext,
    reason: EndReason = 'track_switched',
    queue?: QueueTrack[]
  ) {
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
  }

  const playNextInQueue = useCallback((track: Track, context: PlaybackContext = { context_type: 'queue' }) => {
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

  function closeLyrics() {
    setIsLyricsOpen(false);
    if (document.activeElement?.closest('.lyrics-rail')) {
      document.querySelector<HTMLButtonElement>('.player-lyrics-toggle')?.focus();
    }
  }

  useEffect(() => {
    const media = window.matchMedia('(max-width: 768px)');
    const closeHiddenPanels = (event: MediaQueryListEvent) => {
      if (event.matches) setIsLyricsOpen(false);
      else setIsMobileSheetOpen(false);
    };
    media.addEventListener('change', closeHiddenPanels);
    return () => media.removeEventListener('change', closeHiddenPanels);
  }, []);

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
    if (youtubeSelection) {
      if (!youtubeControls.current) return;
      if (youtubePlayback?.video) {
        const curTime = youtubePlayback.position ?? 0;
        const dur = youtubePlayback.duration ?? 0;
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
  }, [advance, user?.id, youtubePlayback?.duration, youtubePlayback?.position, youtubePlayback?.video, youtubeSelection]);

  const handlePrev = useCallback(() => {
    if (youtubeSelection) {
      if (!youtubeControls.current) return;
      if (youtubePlayback?.video) {
        const curTime = youtubePlayback.position ?? 0;
        const dur = youtubePlayback.duration ?? 0;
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
  }, [prev, user?.id, youtubePlayback?.duration, youtubePlayback?.position, youtubePlayback?.video, youtubeSelection]);

  const togglePlayback = useCallback(() => {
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

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === 'k') {
        if (isAuthOpen || isMobileSheetOpen || document.querySelector('dialog[open]:not(.cmd-palette)')) return;
        event.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      if (document.querySelector('dialog[open]')) return;
      if (event.key === 'Escape' && isLyricsOpen) closeLyrics();
      if (event.repeat || event.metaKey || event.altKey || event.shiftKey || isAuthOpen || isMobileSheetOpen) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, button, a, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="slider"]')) return;
      if (event.ctrlKey) {
        if (event.key === 'ArrowRight') { event.preventDefault(); handleNext(); }
        if (event.key === 'ArrowLeft') { event.preventDefault(); handlePrev(); }
        return;
      }
      if (event.code === 'Space' || event.key === ' ') { event.preventDefault(); togglePlayback(); }
      if (key === 'n') { event.preventDefault(); handleNext(); }
      if (key === 'p') { event.preventDefault(); handlePrev(); }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isLyricsOpen, isAuthOpen, isMobileSheetOpen, togglePlayback, handleNext, handlePrev]);

  const allSearchableTracks: Track[] = useMemo(() => {
    const seen = new Set<string>();
    const list: Track[] = [];
    const pushTrack = (track: Track) => {
      const rawYt = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : '');
      const key = (track.provider === 'youtube' || track.youtube_id) && rawYt
        ? `yt:${resolveOfficialYouTubeId(rawYt)}`
        : `id:${track.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        list.push(track);
      }
    };

    for (const track of ALL_HOT_TRACKS) pushTrack(track);
    for (const shelf of ALL_CURATED_SHELVES) {
      for (const track of shelf.tracks) pushTrack(track);
    }
    for (const album of CURATED_ALBUMS) {
      for (const t of albumTracksToAllPlayable(album.tracks ?? [], album.cover_url)) {
        pushTrack({ ...t, album: t.album ?? album.release_title });
      }
    }
    for (const video of youtubeCuratedSongPool) {
      pushTrack(toYouTubeTrack(video, (video.duration_ms ?? 210000) / 1000));
    }
    for (const shelf of openCatalogShelves) {
      for (const track of shelf.tracks) {
        pushTrack({ ...track, album: track.album ?? shelf.title });
      }
    }

    return list;
  }, []);

  const saveRecentSearch = useCallback((entry: RichRecentSearch) => {
    setRecentSearches((previous) => upsertRichRecentSearch(previous, entry));
  }, []);

  const removeRecentSearch = useCallback((keyOrTerm: string) => {
    setRecentSearches((previous) => previous.filter((entry) => entry.key !== keyOrTerm && entry.query !== keyOrTerm));
  }, []);

  const clearRecentSearches = useCallback(() => {
    setRecentSearches([]);
  }, []);

  const toggleFavorite = (track: Track) => {
    if (!user) {
      setIsAuthOpen(true);
      return;
    }
    let targetTrack = track;
    if (!favorites.some((fav) => fav.id === track.id)) {
      const rawYt = track.youtube_id || (track.id.startsWith('yt-') ? track.id.slice(3) : (track.provider === 'youtube' ? track.id : ''));
      const normYt = rawYt ? resolveOfficialYouTubeId(rawYt) : '';
      if (normYt) {
        const matchedFav = favorites.find((fav) => {
          const favRaw = fav.youtube_id || (fav.id.startsWith('yt-') ? fav.id.slice(3) : (fav.provider === 'youtube' ? fav.id : ''));
          return favRaw ? resolveOfficialYouTubeId(favRaw) === normYt : false;
        });
        if (matchedFav) targetTrack = matchedFav;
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
      const videoQueue = tracks.map((t) => youtubeTrackSelection(t)).filter((v): v is NonNullable<typeof v> => v !== null);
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
  }, [openYouTube, showToast]);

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
        const queue = remainingTracks.map((t) => youtubeTrackSelection(t)).filter((v): v is NonNullable<typeof v> => v !== null);
        openYouTube({
          ...video,
          queue: queue.length ? queue : [video],
          replaceQueue: true,
          deferAutoplay: true,
          collectionIds: allAlbumVideoIds,
        });
      }
    } else {
      playTrack(track, context, 'track_switched', tracks);
    }
  }, [openYouTube]);

  const activeTrack: Track | null = useMemo(() => {
    if (youtubeSelection) {
      return youtubePlayback?.video
        ? toYouTubeTrack(youtubePlayback.video, youtubePlayback.duration)
        : toYouTubeTrack({ id: youtubeSelection.id, title: youtubeSelection.title, artist: youtubeSelection.artist }, 0);
    }
    return playerState.track;
  }, [youtubeSelection, youtubePlayback?.video, youtubePlayback?.duration, playerState.track]);
  const activePlaying = youtubeSelection ? Boolean(youtubePlayback?.playing) : playerState.playing;
  const activePosition = youtubeSelection ? (youtubePlayback?.position ?? 0) : playerState.position;
  const activeDuration = youtubeSelection ? (youtubePlayback?.duration ?? 0) : playerState.duration;
  const activeSeek = youtubeSelection ? ((sec: number) => youtubeControls.current?.seek(sec)) : ((sec: number) => player.seek(sec));

  const currentTrack = activeTrack;
  const queueIndex = currentIndex(queueState);
  const upcomingQueue = useMemo(() => upcomingEntries(queueState), [queueState]);
  const activeUpcoming = useMemo(() => {
    if (youtubeSelection) {
      const q = youtubePlayback?.queue ?? youtubeSelection.queue ?? [];
      const currentIdx = youtubePlayback?.index ?? 0;
      const upcomingVideos = q.slice(currentIdx + 1);
      return upcomingVideos.map((video, idx) => ({
        id: `yt-queue-${video.id}-${idx}`,
        track: toYouTubeTrack(video),
        context: { context_type: 'queue' as const, context_id: youtubeSelection.queueName || 'youtube' },
        manual: Boolean(video.manual)
      }));
    }
    return upcomingQueue;
  }, [youtubeSelection, youtubePlayback?.queue, youtubePlayback?.index, upcomingQueue]);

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
        const nextQueue = [...currentQueue];
        const [moved] = nextQueue.splice(from, 1);
        nextQueue.splice(to, 0, moved);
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
      const entries = [...current.entries];
      const [moved] = entries.splice(from, 1);
      entries.splice(to, 0, moved);
      return { ...current, entries };
    });
  }, [syncYouTubeQueue, updateQueue]);

  const closeQueuePanel = useCallback(() => setQueueOpen(false), []);

  const handleQueuePlay = useCallback((id: string) => {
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
  }, [activeUpcoming, playQueuedTrack, youtubePlayback?.index, youtubeSelection]);

  const handleQueuePlayRecent = useCallback((track: Track) => {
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
  }, [openYouTube]);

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
    ? () => toggleFavorite(currentTrack)
    : undefined;
  const toggleQueue = () => {
    setIsLyricsOpen(false);
    setQueueOpen((open) => !open);
  };

  // Render individual track row
  const renderTrackRow = (
    track: Track,
    index: number,
    context: PlaybackContext = { context_type: 'home_shelf' }
  ) => {
    const audio = resolveAudio(track);
    const ytSelection = youtubeTrackSelection(track);
    const canPlay = Boolean(audio || ytSelection);
    const isCurrent = youtubeSelection
      ? Boolean(ytSelection && resolveOfficialYouTubeId(youtubeSelection.id) === ytSelection.id)
      : Boolean(audio && playerState.track?.id === audio.id);
    const isPlaying = youtubeSelection
      ? isCurrent && Boolean(youtubePlayback?.playing)
      : isCurrent && playerState.playing;
    const failed = !youtubeSelection && isCurrent && playerState.phase === 'error';
    const isLiked = favorites.some((t) => t.id === track.id);
    const durationMin = Math.floor(track.duration_ms / 60000);
    const durationSec = String(Math.floor((track.duration_ms / 1000) % 60)).padStart(2, '0');

    return (
      <article className={`track-row ${isPlaying ? 'is-playing' : ''}`} key={track.id}>
        <div className="track-index-col">
          {isPlaying ? (
            <div className="equalizer-wave">
              <span className="eq-bar" />
              <span className="eq-bar" />
              <span className="eq-bar" />
            </div>
          ) : (
            String(index + 1).padStart(2, '0')
          )}
        </div>

        <div className="track-artwork-thumb">
          <Music size={18} color="var(--accent)" aria-hidden="true" />
          {track.artwork_url && <img src={track.artwork_url} alt="" loading="lazy"
            onError={(event) => { event.currentTarget.hidden = true; }} />}
        </div>

        <button
          type="button"
          className="track-main-info"
          data-track-id={track.id} data-context-type={context.context_type} data-context-id={context.context_id} data-rank={index + 1}
          disabled={!canPlay}
          onClick={() => {
            if (audio) {
              playTrack(track, { ...context, rank: index + 1 });
            } else if (ytSelection) {
              openYouTube({
                ...ytSelection,
                queue: [ytSelection],
                queueName: context.context_id === 'favorites' ? 'Bài hát yêu thích' : undefined,
                replaceQueue: false,
              });
            }
          }}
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
          {track.duration_ms > 0 ? `${durationMin}:${durationSec}` : '—'}
        </span>

      </article>
    );
  };

  const libraryTracksList = useMemo(() => [...audioById.values()], [audioById]);

  return (
    <div className={'app' + (showLyricsRail ? ' app-with-lyrics' : '') + (queueOpen ? ' app-with-queue' : '')}>
      <a className="skip-link" href="#main">Đến nội dung chính</a>

      {/* Desktop Left Sidebar */}
      <aside className="sidebar">
        <Link className="sidebar-brand" to="/" aria-label="SW Music · Trang chủ"><AudioLines className="brand-glyph" size={22} aria-hidden="true" /><span>SW Music</span></Link>
        <div className="nav-group">
          <span className="nav-label">Nghe nhạc</span>
          <nav aria-label="Nghe nhạc">
            <NavLink to="/" end aria-label="Khám phá" title="Khám phá">
              <Disc3 size={18} aria-hidden="true" />
              <span>Khám phá</span>
            </NavLink>
            <NavLink to="/albums" aria-label="Album" title="Album">
              <Disc3 size={18} aria-hidden="true" />
              <span>Album</span>
            </NavLink>
            <NavLink to="/favorites" aria-label="Yêu thích" title="Yêu thích">
              <Heart size={18} aria-hidden="true" />
              <span>Yêu thích</span>
            </NavLink>
            <NavLink to="/library" aria-label="Thư viện" title="Thư viện">
              <Library size={18} aria-hidden="true" />
              <span>Thư viện</span>
            </NavLink>
            <NavLink to="/playlists" aria-label="Danh sách đã lưu" title="Danh sách đã lưu">
              <ListMusic size={18} aria-hidden="true" />
              <span>Danh sách đã lưu</span>
            </NavLink>
          </nav>
        </div>

      </aside>

      {/* Workspace Column: Ambient Glow + Sticky Topbar + Main */}
      <div className="app-center">
        <div
          className="ambient-artwork-glow"
          aria-hidden="true"
          style={activeTrack?.artwork_url ? { backgroundImage: `url(${activeTrack.artwork_url})`, opacity: 0.16 } : { opacity: 0 }}
        />

        <header className="topbar">
          <Link className="brand" to="/" aria-label="SW Music · Trang chủ">
            <AudioLines className="brand-glyph" size={22} aria-hidden="true" />
            <span>SW<span> Music</span></span>
          </Link>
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
            albums={CURATED_ALBUMS}
            curatedTracks={allSearchableTracks}
            libraryTracks={libraryTracksList}
            onPlayTrack={(track, context, explicitQueue) => playTrack(track, context, 'track_switched', explicitQueue)}
            onPlayYouTube={openYouTube}
            onPlayAlbum={handlePlayAlbum}
            onAddToQueue={(track) => appendToEndOfQueue(track, { context_type: 'search_results' })}
            onOpenAlbum={(albumId) => navigate(`/album/${albumId}`)}
          />
          <div className="topbar-actions">
            <Link to="/settings" className="topbar-icon" aria-label="Cài đặt" title="Cài đặt"><Settings size={19} /></Link>
            {user ? <Link to="/account" className="btn-login account-trigger" data-account-trigger aria-label="Tài khoản" title={user.displayName}>
              <User size={16} aria-hidden="true" /><span>{user.displayName}</span>
            </Link> : (
              <button type="button" className="btn-login" data-account-trigger onClick={() => setIsAuthOpen(true)}>Đăng nhập</button>
            )}
          </div>
        </header>

        {/* Main Content Area */}
        <main id="main" ref={main} tabIndex={-1}>

          {/* Routes */}
          <Routes>
            <Route path="/" element={<DiscoveryView tracks={licensedAudio} user={user} favorites={favorites} recentPlayed={recentPlayed} onPlayRadio={localLibraryLoading ? undefined : playRadio}
              onPlayAudio={(track) => playTrack(track, licensedAudioContext, 'track_switched', licensedAudio)}
              onPlayYouTube={openYouTube} />} />

            <Route
              path="/search"
              element={
                <SearchResultsPage
                  albums={CURATED_ALBUMS}
                  curatedTracks={allSearchableTracks}
                  libraryTracks={libraryTracksList}
                  favorites={favorites}
                  onToggleFavorite={toggleFavorite}
                  onPlayTrack={(track, context, explicitQueue) => playTrack(track, context, 'track_switched', explicitQueue)}
                  onPlayYouTube={openYouTube}
                  onPlayAlbum={handlePlayAlbum}
                  onAddToQueue={(track) => appendToEndOfQueue(track, { context_type: 'search_results' })}
                  onOpenAlbum={(albumId) => navigate(`/album/${albumId}`)}
                />
              }
            />

            <Route path="/favorites" element={
              <FavoritesPage tracks={favorites} hasProfile={Boolean(user)} checkingAvailability={false}
                canPlayTrack={(track) => Boolean(resolveAudio(track) || youtubeTrackSelection(track))}
                loading={account.sessionLoading || Boolean(user && !account.favoritesReady && !account.favoritesError)}
                loadError={account.favoritesError} onRetry={account.retryFavorites}
                onOpenProfile={() => setIsAuthOpen(true)}
                onPlay={(track, context, queue, replaceQueue) => {
                  const audio = resolveAudio(track);
                  const ytVideo = youtubeTrackSelection(track);
                  if (!audio && ytVideo) {
                    const ytQueue = (queue ?? [track]).map((t) => youtubeTrackSelection(t)).filter((v): v is YouTubeVideo => v !== null);
                    openYouTube({
                      ...ytVideo,
                      queue: ytQueue.length ? ytQueue : [ytVideo],
                      queueName: 'Bài hát yêu thích',
                      replaceQueue: replaceQueue ?? false,
                    });
                    return;
                  }
                  playTrack(track, context, 'track_switched', queue);
                }}
                renderTrack={renderTrackRow} />
            } />
            <Route path="/playlists" element={
              <YouTubePlaylistsPage
                onPlayTracks={(tracks, playlistName, startIndex = 0, replaceQueue = true) => {
                  const clicked = tracks[startIndex] || tracks[0];
                  if (!clicked) return;
                  const videos = tracks.map((t) => youtubeTrackSelection(t)).filter((v): v is YouTubeVideo => v !== null);
                  const startVideo = youtubeTrackSelection(clicked) ?? videos[0];
                  if (startVideo) {
                    const collectionIds = videos.map((v) => resolveOfficialYouTubeId(v.id));
                    const queueSlice = replaceQueue ? videos.slice(startIndex) : videos;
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
                }}
                onPlayYouTubeVideo={(video, queue, queueName, replaceQueue = true) => {
                  const collectionIds = queue.map((v) => resolveOfficialYouTubeId(v.id));
                  openYouTube({
                    ...video,
                    queue: queue.length ? queue : [video],
                    queueName,
                    replaceQueue,
                    ...(replaceQueue ? { deferAutoplay: true, collectionIds } : {}),
                  });
                }}
              />
            } />

            <Route path="/account" element={user ? (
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
            ) : (
              <section className="account-page" aria-labelledby="signed-out-account-title">
                <header className="account-page-header"><h1 id="signed-out-account-title">Tài khoản</h1></header>
                <p>{account.sessionLoading ? 'Đang kiểm tra phiên đăng nhập…' : account.sessionError || 'Đăng nhập để quản lý hồ sơ và bài yêu thích.'}</p>
                <button type="button" className="account-primary" onClick={() => setIsAuthOpen(true)}>Đăng nhập</button>
              </section>
            )} />

            <Route
              path="/library"
              element={
                <>
                  <LocalLibraryPage tracks={localTracks} onChange={replaceLocalTracks} activeId={playerState.track?.id} playing={playerState.playing}
                    loading={localLibraryLoading} loadError={localLibraryError} onTogglePlayback={togglePlayback}
                    onPlayTrack={(track, context, tracks) => playTrack(track, context, 'track_switched', tracks)}
                    onAddToQueue={appendToQueue} onTrackRemoved={removeLibraryTrackFromQueue} />
                  <Link className="chip local-favorites-link" to="/favorites">Bài hát yêu thích</Link>
                </>
              }
            />

            {/* SETTINGS PAGE */}
            <Route
              path="/settings"
              element={
                <>
                  <h1 style={{ fontSize: '28px', fontWeight: 700, margin: '0 0 20px' }}>Cài đặt & Quyền riêng tư</h1>
                  <section className="settings-panel">
                    <h2>Đo lường chất lượng phát</h2>
                    <p>
                      Nếu bạn đồng ý, SW Music lưu nguồn nhạc, mã bài, thời gian phát và lỗi phát bằng mã đo lường riêng của tài khoản.
                      Tắt tùy chọn để ngừng thu thập, hoặc xóa sự kiện đã lưu trong mục Tài khoản.
                    </p>
                    {!user && <p>Đăng nhập để quản lý tùy chọn của tài khoản.</p>}
                    {user && telemetry.pending && <p role="status">Đang kiểm tra tùy chọn đo lường…</p>}
                    {telemetry.error && (
                      <p role="alert">{telemetry.error} <button type="button" onClick={telemetry.refresh}>Kiểm tra lại</button></p>
                    )}
                    {telemetry.consent && (telemetry.consent.eligible || telemetry.consent.enabled) && (
                      <label>
                        <input type="checkbox" checked={telemetry.consent.enabled && !telemetry.error}
                          disabled={telemetry.pending || Boolean(telemetry.error)}
                          onChange={(event) => {void telemetry.setEnabled(event.currentTarget.checked).catch(() => {});}} />
                        {' '}Tôi đồng ý gửi dữ liệu đo lường ({telemetry.consent.policyVersion})
                      </label>
                    )}
                    {telemetry.consent && !telemetry.consent.eligible && <p>Máy chủ hiện tạm dừng đo lường cho tài khoản này.</p>}
                    <Link className="chip settings-studio-link" to="/analytics">
                      <BarChart3 size={16} aria-hidden="true" /> Analytics Studio
                    </Link>
                  </section>
                  <section className="settings-panel">
                    <h2>Trình phát</h2>
                    <p>Phát nền và điều khiển từ màn hình khóa phụ thuộc thiết bị và trình duyệt.</p>
                    <p>Khi nghe audio trực tiếp, dùng <kbd>Space</kbd> để phát hoặc tạm dừng, <kbd>Ctrl + ←</kbd> và <kbd>Ctrl + →</kbd> để đổi bài, <kbd>Ctrl + ↑</kbd> và <kbd>Ctrl + ↓</kbd> để chỉnh âm lượng, <kbd>M</kbd> để bật hoặc tắt tiếng.</p>
                    <label><input type="checkbox" checked={extendedPlayer} onChange={(event) => {
                      setExtendedPlayer(event.currentTarget.checked);
                      if (!event.currentTarget.checked) { setIsLyricsOpen(false); setIsMobileSheetOpen(false); }
                    }} /> Hiện màn hình đang phát và lời bài hát</label>
                  </section>
                  <section className="settings-panel">
                    <h2>Liên hệ dự án</h2>
                    {supportLink ? <p><a href={supportLink}>Yêu cầu gỡ nội dung hoặc xóa dữ liệu nghe</a></p> : <p>Địa chỉ tiếp nhận yêu cầu gỡ nội dung và xóa dữ liệu đang chờ cấu hình.</p>}
                  </section>
                </>
              }
            />

            <Route path="/analytics" element={<AnalyticsStudioView />} />
            <Route path="/studio" element={<AnalyticsStudioView />} />
            <Route path="/albums" element={<AlbumsPage onPlayAlbum={handlePlayAlbum} onAddToQueue={(track, context) => appendToQueue(track, context)} />} />
            <Route path="/album/:id" element={
              <AlbumDetailView
                onPlayTrack={handlePlayAlbumTrack}
                onPlayQueue={(track, context, queue, replaceQueue) => handlePlayAlbumTrack(track, context, queue, replaceQueue)}
                onAddToQueue={(track, context) => appendToQueue(track, context)}
                activeTrackId={activeTrack?.id ?? null}
                activePlaying={activePlaying}
              />
            } />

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
        onOpenMobileSheet={() => setIsMobileSheetOpen(true)}
        onToggleLyrics={() => { setQueueOpen(false); setIsLyricsOpen(!isLyricsOpen); }}
        lyricsOpen={showLyricsRail}
        liked={currentLiked}
        onFavorite={favoriteCurrent}
        shuffle={youtubeSelection ? youtubeShuffle : queueState.shuffleOrder !== undefined}
        onToggleShuffle={toggleShuffle}
        repeat={repeat}
        onCycleRepeat={handleCycleRepeat}
        shortcutsEnabled={!isAuthOpen && !isMobileSheetOpen}
        youtube={youtubePlayback}
        onYouTubeSeek={(seconds) => youtubeControls.current?.seek(seconds)}
        onYouTubeVolume={handleVolumeChange}
        volume={audibleVolume}
        muted={muted}
        onVolumeChange={handleVolumeChange}
        onToggleMute={handleToggleMute}
      />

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
          continuous={true}
          repeat={repeat}
          onEnded={handleYouTubeEnded}
          seenHistoryRef={youtubeSeenHistoryRef}
          unavailableIdsRef={youtubeUnavailableIdsRef}
        />
      )}

      {queueOpen && (
        <QueuePanel
          current={currentTrack}
          upcoming={activeUpcoming}
          playing={activePlaying}
          onClose={closeQueuePanel}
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
          onResolvePlay={handleBotPlay}
          onResolveQueue={handleBotQueue}
        />
      )}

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
      />

      {showLyricsRail && (
        <aside className="lyrics-rail" id="desktop-lyrics" aria-labelledby="lyrics-rail-heading">
          <header className="lyrics-rail-header">
            <div>
              <h2 id="lyrics-rail-heading">Đang phát</h2>
              {activeTrack && <p title={activeTrack.title}>{activeTrack.title}</p>}
            </div>
            <button type="button" className="ctrl-btn" onClick={closeLyrics} aria-label="Đóng lời bài hát">
              <X size={19} />
            </button>
          </header>
          <SyncedLyricsView track={activeTrack} position={activePosition} duration={activeDuration} onSeek={activeSeek} />
        </aside>
      )}

      {/* Mobile Navigation Bar */}
      <nav className="mobile-nav" aria-label="Điều hướng trên điện thoại">
        <NavLink to="/" end>
          <Disc3 size={20} />
          <span>Khám phá</span>
        </NavLink>
        <NavLink to="/albums">
          <Disc3 size={20} aria-hidden="true" />
          <span>Album</span>
        </NavLink>
        <NavLink to="/favorites">
          <Heart size={20} aria-hidden="true" />
          <span>Yêu thích</span>
        </NavLink>
        <NavLink to="/library">
          <Library size={20} aria-hidden="true" />
          <span>Thư viện</span>
        </NavLink>
        <NavLink to="/playlists" aria-label="Playlist cá nhân">
          <ListMusic size={20} aria-hidden="true" />
          <span>Playlist</span>
        </NavLink>
      </nav>

      {/* Mobile Full-Screen Now Playing Sheet */}
      <NowPlayingSheet
        isOpen={isMobileSheetOpen}
        onClose={() => setIsMobileSheetOpen(false)}
        next={hasNext ? handleNext : undefined}
        prev={hasPrevious ? handlePrev : undefined}
        onTogglePlayback={youtubeSelection ? () => youtubeControls.current?.toggle() : togglePlayback}
        liked={currentLiked}
        onFavorite={favoriteCurrent}
        currentTrack={activeTrack}
        playing={activePlaying}
        position={activePosition}
        duration={activeDuration}
        onSeek={activeSeek}
        nextTrack={activeUpcoming[0]?.track ?? null}
        loading={youtubeSelection ? Boolean(youtubePlayback?.loading) : playerState.phase === 'loading'}
        error={youtubeSelection ? (youtubePlayback?.error ?? null) : playerState.error}
        onRetry={youtubeSelection ? () => youtubeControls.current?.toggle() : () => player.toggle()}
      />

      {/* Authentication Modal */}
      <AuthModal
        isOpen={isAuthOpen}
        onClose={() => setIsAuthOpen(false)}
        onLogin={async (fields) => { await account.login(fields); showToast('Đã đăng nhập.'); }}
        onRegister={async (fields) => { await account.register(fields); showToast('Đã tạo tài khoản.'); }}
      />

      {/* Toast Notice */}
      {toastMessage && (
        <div className="toast-notice" role="status" aria-live="polite">
          <CheckCircle size={18} color="var(--accent)" />
          <span>{toastMessage}</span>
        </div>
      )}

    </div>
  );
}
