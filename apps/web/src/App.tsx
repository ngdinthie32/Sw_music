import { useCallback, useRef, useState, useEffect, useSyncExternalStore, useMemo } from 'react';
import { NavLink, Navigate, Route, Routes, Link, useLocation } from 'react-router-dom';
import {
  Search,
  AudioLines,
  ArrowUpRight,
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
  ListMusic,
  Play,
  LoaderCircle
} from 'lucide-react';
import { isMusicTrackCandidate, type EndReason, type Track, type PlaybackContext } from '@swmusic/contracts';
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
import { SearchHistory } from './components/SearchBrowse';
import { AttributionBadge } from './components/AttributionBadge';
import { listLocalTracks, type LocalTrack } from './player/localLibrary';
import { appendQueue, appendToEndQueue, currentIndex, deleteFromQueue, editUpcoming, insertNextQueue, selectQueue, upcomingEntries, type QueueTrack } from './player/playbackQueue';
import { audioRadioContext, audioRadioPool, buildComprehensiveRadioPool, extendAudioRadioQueue, licensedAudioContext, startAudioRadioQueue } from './player/audioRadio';
import { nextQueueEntry, nextRepeatMode, previousQueueEntry, setQueueShuffle, type RepeatMode, type TransportQueue } from './player/queueTransport';
import { useTelemetryConsent } from './analytics/useTelemetryConsent';
import { normalizeMusicQuery } from './data/openCatalog';
import { ALL_HOT_TRACKS, ALL_CURATED_SHELVES } from './data/curatedTracks';
import { CURATED_ALBUMS, albumTracksToAllPlayable } from './data/curatedAlbums';
import { youtubeTrackSelection, parseYouTubeSelection, resolveOfficialYouTubeId, cleanMusicTitle, isInAppTrack, type YouTubeSelection, type YouTubeVideo } from './player/trackSources';
import { saveInteractionSignal, clearInteractionSignals } from './player/personalRecommender';
import { useAccountState } from './account/useAccountState';

const recentSearchKey = 'swmusic.recent-searches';
const recentSearchLimit = 6;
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

const fullAutoplayPool: YouTubeVideo[] = (() => {
  const shelfVideos = ALL_CURATED_SHELVES.flatMap((s) => s.tracks)
    .map(youtubeTrackSelection)
    .filter((v): v is YouTubeVideo => Boolean(v));
  const hotVideos = ALL_HOT_TRACKS.map(youtubeTrackSelection).filter((v): v is YouTubeVideo => Boolean(v));
  const seen = new Set<string>();
  const list: YouTubeVideo[] = [];
  for (const v of [...hotVideos, ...shelfVideos]) {
    if (!seen.has(v.id)) {
      seen.add(v.id);
      list.push(v);
    }
  }
  return list;
})();
const youtubeAutoplayPool = fullAutoplayPool;
const licensedAudio = audioRadioPool([]);
const trackIdentity = (track: Track) => `${normalizeMusicQuery(track.title)}|${normalizeMusicQuery(track.artist)}`;

function toYouTubeTrack(video: YouTubeVideo, durationSeconds: number = 0): Track {
  const cleanId = resolveOfficialYouTubeId(video.id);
  return {
    id: cleanId,
    title: video.title,
    artist: video.artist || 'YouTube',
    artwork_url: `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`,
    provider: 'youtube',
    source_url: `https://www.youtube.com/watch?v=${cleanId}`,
    streamable: true,
    duration_ms: Math.round(durationSeconds * 1000),
  };
}

function readRecentSearches(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(recentSearchKey) ?? '[]');
    if (Array.isArray(stored)) {
      return stored.filter((value): value is string => typeof value === 'string' && Boolean(value.trim()) && value.length <= 120)
        .slice(0, recentSearchLimit);
    }
  } catch { /* The current session can still remember search terms. */ }
  return [];
}

export default function App() {
  const { pathname } = useLocation();
  const main = useRef<HTMLElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const searchBox = useRef<HTMLDivElement>(null);

  // Search state
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [recentSearches, setRecentSearches] = useState(readRecentSearches);

  // Auth & UI state
  const [isAuthOpen, setIsAuthOpen] = useState(false);
  const [isLyricsOpen, setIsLyricsOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [continuous, setContinuous] = useState(true);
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

  // YouTube audio-only playback state
  const [youtubeSelection, setYoutubeSelection] = useState<YouTubeSelection | null>(null);
  const [youtubePlayback, setYoutubePlayback] = useState<YouTubePlayback | null>(null);
  const [youtubeNonce, setYoutubeNonce] = useState(0);
  const youtubeControls = useRef<YouTubeControls | null>(null);

  const openYouTube = useCallback((selection: YouTubeSelection) => {
    player.pause();
    setYoutubeNonce((n) => n + 1);
    setYoutubePlayback({
      video: selection,
      playing: false,
      ready: false,
      loading: true,
      volume: 1,
      position: 0,
      duration: 0,
      count: (selection.queue?.length ?? 0) || 1,
      index: 0,
      canContinue: true,
      error: null,
      errorCode: null,
      blockedUrl: null,
      queue: selection.queue ? [...selection.queue] : undefined,
    });
    setYoutubeSelection(selection);
  }, []);

  const closeYouTube = useCallback(() => {
    setYoutubeSelection(null);
    setYoutubePlayback(null);
  }, []);

  const updateYouTubePlayback = useCallback((patch: Partial<YouTubePlayback>) => {
    setYoutubePlayback((prev) => (prev ? { ...prev, ...patch } : (patch as YouTubePlayback)));
  }, []);

  const handleBotPlay = useCallback(async (queryOrUrl: string) => {
    try {
      const parsed = parseYouTubeSelection(queryOrUrl);
      if (parsed) {
        openYouTube({ ...parsed, queue: youtubeAutoplayPool });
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
          openYouTube({ ...matched, queue: youtubeAutoplayPool });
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
            queue: youtubeAutoplayPool,
          };
          openYouTube(selection);
          return { ok: true, title: selection.title };
        }
      }
      return { ok: false, error: 'Không tìm thấy bài hát trên YouTube.' };
    } catch {
      return { ok: false, error: 'Lỗi kết nối khi tìm bài hát.' };
    }
  }, [openYouTube]);

  const handleBotQueue = useCallback(async (queryOrUrl: string) => {
    try {
      const parsed = parseYouTubeSelection(queryOrUrl);
      if (parsed) {
        if (youtubeSelection) {
          setYoutubeSelection((prev) => prev ? {
            ...prev,
            queue: [...(prev.queue ?? []), parsed]
          } : { ...parsed, queue: youtubeAutoplayPool });
        } else {
          openYouTube({ ...parsed, queue: youtubeAutoplayPool });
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
          if (youtubeSelection) {
            setYoutubeSelection((prev) => prev ? {
              ...prev,
              queue: [...(prev.queue ?? []), matched]
            } : { ...matched, queue: youtubeAutoplayPool });
          } else {
            openYouTube({ ...matched, queue: youtubeAutoplayPool });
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
          };
          if (youtubeSelection) {
            setYoutubeSelection((prev) => prev ? {
              ...prev,
              queue: [...(prev.queue ?? []), video]
            } : prev);
            setYoutubePlayback((prev) => prev ? {
              ...prev,
              queue: [...(prev.queue ?? []), video],
              count: (prev.count || 1) + 1
            } : prev);
          } else if (playerState.playing || playerState.track) {
            showToast(`Đã thêm “${video.title}” vào danh sách chờ.`);
            return { ok: true, title: video.title };
          } else {
            setYoutubeSelection({
              ...video,
              queue: [video, ...youtubeAutoplayPool.filter((v) => v.id !== video.id)]
            });
          }
          showToast(`Đã thêm “${video.title}” vào hàng đợi.`);
          return { ok: true, title: video.title };
        }
      }
      return { ok: false, error: 'Không tìm thấy bài hát trên YouTube.' };
    } catch {
      return { ok: false, error: 'Lỗi kết nối khi thêm vào hàng đợi.' };
    }
  }, [openYouTube, youtubeSelection]);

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
    setSearchOpen(false);
    setQuery('');
  }, [pathname]);

  useEffect(() => {
    if (!searchOpen) return;
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Element && !searchBox.current?.contains(event.target) && !event.target.closest('dialog[open]')) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('pointerdown', dismissOutside);
    return () => document.removeEventListener('pointerdown', dismissOutside);
  }, [searchOpen]);

  useEffect(() => {
    try { localStorage.setItem(recentSearchKey, JSON.stringify(recentSearches)); } catch { /* Storage is optional. */ }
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
    if (localTracks.length === 0) return undefined;
    const sourceContext = queue.entries.find(({manual}) => !manual)?.context.context_id;
    if (sourceContext === licensedAudioContext.context_id) {
      return extendAudioRadioQueue(queue, licensedAudio, licensedAudioContext);
    }
    if (sourceContext === audioRadioContext.context_id) {
      return extendAudioRadioQueue(queue, nativePool, audioRadioContext);
    }
    return extendAudioRadioQueue(queue, nativePool);
  }, [localTracks.length, nativePool]);

  const fillQueue = useCallback((queue: TransportQueue) => {
    if (!continuous || repeat !== 'off') return queue;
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
  }, [continuous, nativePool, refillNativeQueue, repeat]);

  const toggleShuffle = () => updateQueue((queue) => setQueueShuffle(queue, queue.shuffleOrder === undefined));

  function playTrack(
    track: QueueTrack,
    context: PlaybackContext,
    reason: EndReason = 'track_switched',
    queue?: QueueTrack[]
  ) {
    if (youtubeSelection) {
      youtubeControls.current?.pause();
      setYoutubeSelection(null);
      setYoutubePlayback(null);
    }
    const audio = resolveAudio(track);
    if (!audio) return;
    const candidates = queue ?? (context.context_type === 'search_results' ? playableResults
      : context.context_id === 'favorites' ? favorites : [track]);
    const source = candidates.map(resolveAudio).filter((candidate) => candidate !== undefined);
    updateQueue((current) => setQueueShuffle(fillQueue(selectQueue(current, audio, context, source)), current.shuffleOrder !== undefined));
    void player.load(audio, context, reason);
  }

  const appendToQueue = useCallback((track: QueueTrack, context: PlaybackContext = { context_type: 'queue' }) => {
    const audio = resolveAudio(track);
    if (!audio) return;
    updateQueue((current) => appendQueue(current, audio, context));
    showToast(`Đã thêm “${track.title}” vào hàng đợi.`);
  }, [resolveAudio, showToast, updateQueue]);

  const playNextInQueue = useCallback((track: Track, context: PlaybackContext = { context_type: 'queue' }) => {
    const audio = resolveAudio(track);
    const targetTrack = audio ?? track;
    updateQueue((current) => insertNextQueue(current, targetTrack, context));
    showToast(`Đã thêm “${track.title}” để phát tiếp theo.`);
  }, [resolveAudio, showToast, updateQueue]);

  const appendToEndOfQueue = useCallback((track: Track, context: PlaybackContext = { context_type: 'queue' }) => {
    const audio = resolveAudio(track);
    const targetTrack = audio ?? track;
    updateQueue((current) => appendToEndQueue(current, targetTrack, context));
    showToast(`Đã thêm “${track.title}” vào cuối hàng đợi.`);
  }, [resolveAudio, showToast, updateQueue]);

  const playRadio = useCallback(() => {
    const nativeLocalPool = localTracks.filter(isInAppTrack);
    if (nativeLocalPool.length > 0) {
      const currentQueue = queueRef.current;
      const queue = startAudioRadioQueue(currentQueue, nativeLocalPool, player.getSnapshot().track?.id);
      const first = queue.entries[currentIndex(queue)];
      if (first) {
        setContinuous(true);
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
      setContinuous(true);
      setRepeat('off');
      openYouTube({
        ...firstVideo,
        queue: shuffled,
        queueName: 'Radio ngẫu nhiên'
      });
      return;
    }

    if (!radioPool.length) return;
    const currentQueue = queueRef.current;
    const queue = startAudioRadioQueue(currentQueue, radioPool, player.getSnapshot().track?.id);
    const first = queue.entries[currentIndex(queue)];
    if (!first) return;

    setContinuous(true);
    setRepeat('off');
    updateQueue(() => setQueueShuffle(queue, currentQueue.shuffleOrder !== undefined));

    const audio = resolveAudio(first.track);
    if (audio) {
      if (youtubeSelection) closeYouTube();
      void player.load(audio, first.context);
    }
  }, [closeYouTube, localTracks, openYouTube, player, radioPool, resolveAudio, updateQueue, youtubeSelection]);

  const toggleContinuous = () => {
    const enable = !continuous || repeat !== 'off';
    setContinuous(enable);
    if (enable) {
      setRepeat('off');
      if (queueRef.current.currentId) {
        updateQueue((queue) => fillQueue(queue));
      }
    }
  };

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
    const curIdx = youtubePlayback?.index ?? 0;
    const totalCount = youtubePlayback?.count ?? (youtubeSelection?.queue?.length ?? 0);
    const currentVideo = youtubePlayback?.video;
    if (currentVideo) {
      saveInteractionSignal(user?.id, {
        trackId: currentVideo.id,
        artist: currentVideo.artist || 'YouTube',
        type: 'completed'
      });
    }

    if (curIdx + 1 < totalCount) {
      youtubeControls.current?.next();
      return;
    }
    if (continuous) {
      const currentVideo = youtubePlayback?.video;
      const artist = currentVideo?.artist?.replace(/\s+official$/i, '').trim() || '';
      const query = artist ? `${artist} bài hát hay nhất` : 'nhạc thịnh hành vpop us uk';

      void fetch(`/api/youtube/search?q=${encodeURIComponent(query)}&fallback=true`)
        .then((res) => (res.ok ? res.json() : null))
        .then((data: any) => {
          if (data?.ok && Array.isArray(data.items) && data.items.length > 0) {
            const currentQueueIds = new Set((youtubePlayback?.queue ?? youtubeSelection?.queue ?? []).map((v: any) => v.id));
            const newVideos = data.items
              .map(youtubeTrackSelection)
              .filter((v: any): v is YouTubeVideo => Boolean(v && !currentQueueIds.has(v.id)))
              .slice(0, 6);

            if (newVideos.length > 0) {
              setYoutubeSelection((prev) => prev ? {
                ...prev,
                queue: [...(prev.queue ?? []), ...newVideos]
              } : prev);
              setYoutubePlayback((prev) => prev ? {
                ...prev,
                queue: [...(prev.queue ?? []), ...newVideos],
                count: (prev.count || 0) + newVideos.length
              } : prev);
              youtubeControls.current?.next();
              return;
            }
          }
          // Fallback to radioPool if YouTube search yields no items
          const freshVideos = radioPool
            .map(youtubeTrackSelection)
            .filter((v): v is YouTubeVideo => Boolean(v))
            .sort(() => Math.random() - 0.5)
            .slice(0, 6);
          if (freshVideos.length > 0) {
            setYoutubeSelection((prev) => prev ? {
              ...prev,
              queue: [...(prev.queue ?? []), ...freshVideos]
            } : prev);
            setYoutubePlayback((prev) => prev ? {
              ...prev,
              queue: [...(prev.queue ?? []), ...freshVideos],
              count: (prev.count || 0) + freshVideos.length
            } : prev);
            youtubeControls.current?.next();
            return;
          }
        })
        .catch(() => {
          const freshVideos = radioPool
            .map(youtubeTrackSelection)
            .filter((v): v is YouTubeVideo => Boolean(v))
            .sort(() => Math.random() - 0.5)
            .slice(0, 6);
          if (freshVideos.length > 0) {
            setYoutubeSelection((prev) => prev ? {
              ...prev,
              queue: [...(prev.queue ?? []), ...freshVideos]
            } : prev);
            setYoutubePlayback((prev) => prev ? {
              ...prev,
              queue: [...(prev.queue ?? []), ...freshVideos],
              count: (prev.count || 0) + freshVideos.length
            } : prev);
            youtubeControls.current?.next();
          }
        });
      return;
    }
    if (upcomingEntries(queueRef.current).length > 0) {
      closeYouTube();
      advance(true);
    }
  }, [advance, closeYouTube, continuous, radioPool, youtubePlayback?.count, youtubePlayback?.index, youtubePlayback?.queue, youtubePlayback?.video, youtubeSelection?.queue]);

  const prev = useCallback(() => {
    const target = previousQueueEntry(queueRef.current, repeat);
    if (target) playQueuedTrack(target.id, 'user_prev');
  }, [playQueuedTrack, repeat]);

  const handleNext = useCallback(() => {
    if (youtubeSelection && youtubeControls.current) {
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
    if (youtubeSelection && youtubeControls.current) {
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

  const openSearch = useCallback(() => {
    setSearchOpen(true);
    searchInput.current?.focus({ preventScroll: true });
  }, []);

  const closeSearch = useCallback(() => {
    if (searchBox.current?.contains(document.activeElement)) searchInput.current?.focus({ preventScroll: true });
    setSearchOpen(false);
  }, []);

  const [showYouTubeVideo, setShowYouTubeVideo] = useState<boolean>(() => {
    try {
      return localStorage.getItem('swmusic.show_youtube_video') === 'true';
    } catch {
      return false;
    }
  });

  const toggleYouTubeVideo = useCallback(() => {
    setShowYouTubeVideo((prev) => {
      const nextVal = !prev;
      try {
        localStorage.setItem('swmusic.show_youtube_video', String(nextVal));
      } catch {
        // Ignore storage error
      }
      showToast(nextVal ? 'Đã bật khung video YouTube.' : 'Đã ẩn video (chế độ chỉ nghe nhạc).');
      return nextVal;
    });
  }, [showToast]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || document.querySelector('dialog[open]')) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === 'k') {
        event.preventDefault();
        openSearch();
        searchInput.current?.select();
        return;
      }
      if (event.key === 'Escape' && searchOpen) {
        event.preventDefault();
        closeSearch();
        return;
      }
      if (event.key === 'Escape' && isLyricsOpen) closeLyrics();
      if (event.repeat || event.metaKey || event.altKey || event.shiftKey || isAuthOpen || isMobileSheetOpen || youtubeSelection) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, button, a, [contenteditable]:not([contenteditable="false"]), [role="button"], [role="slider"]')) return;
      if (event.ctrlKey) {
        if (event.key === 'ArrowRight') { event.preventDefault(); next(); }
        if (event.key === 'ArrowLeft') { event.preventDefault(); prev(); }
        return;
      }
      if (event.code === 'Space') { event.preventDefault(); togglePlayback(); }
      if (key === 'n') { event.preventDefault(); next(); }
      if (key === 'p') { event.preventDefault(); prev(); }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openSearch, closeSearch, searchOpen, isLyricsOpen, isAuthOpen, isMobileSheetOpen, togglePlayback, next, prev, youtubeSelection]);

  const searchTerm = query.trim();
  const normalizedSearch = normalizeMusicQuery(searchTerm);
  const matches = (track: Track) => normalizeMusicQuery(`${track.title} ${track.artist} ${track.album ?? ''}`).includes(normalizedSearch);
  const playableResults = normalizedSearch ? [...audioById.values()].filter(matches).slice(0, 25) : [];

  const allSearchableTracks: Track[] = useMemo(() => {
    const seen = new Set<string>();
    const list: Track[] = [];

    for (const track of ALL_HOT_TRACKS) {
      const key = track.youtube_id || track.id;
      if (!seen.has(key)) {
        seen.add(key);
        list.push(track);
      }
    }

    for (const album of CURATED_ALBUMS) {
      for (const t of album.tracks ?? []) {
        const yId = t.provider_track_id;
        if (yId && !seen.has(yId)) {
          seen.add(yId);
          list.push({
            id: `album_track_${yId}`,
            provider: 'youtube',
            youtube_id: yId,
            title: t.title,
            artist: t.artist,
            album: album.release_title,
            duration_ms: t.duration_ms,
            source_url: `https://www.youtube.com/watch?v=${yId}`,
            artwork_url: album.cover_url || `https://i.ytimg.com/vi/${yId}/hqdefault.jpg`,
            streamable: true
          });
        }
      }
    }

    return list;
  }, []);

  const directYouTubeSelection = useMemo(() => {
    if (!searchTerm) return null;
    return parseYouTubeSelection(searchTerm);
  }, [searchTerm]);

  const youtubeResults = useMemo(() => {
    if (!normalizedSearch) return [];
    return allSearchableTracks.filter(matches).slice(0, 30);
  }, [normalizedSearch, allSearchableTracks]);

  const matchingAlbums = useMemo(() => {
    if (!normalizedSearch) return [];
    return CURATED_ALBUMS.filter((a) =>
      a.release_title.toLowerCase().includes(normalizedSearch) ||
      a.artist_name.toLowerCase().includes(normalizedSearch)
    ).slice(0, 4);
  }, [normalizedSearch]);

  const [onlineYouTubeResults, setOnlineYouTubeResults] = useState<Track[]>([]);
  const [isSearchingOnline, setIsSearchingOnline] = useState(false);
  const searchSeq = useRef(0);
  const searchController = useRef<AbortController | null>(null);

  const searchOnline = useCallback(async (text: string) => {
    const seq = ++searchSeq.current;
    searchController.current?.abort();
    const controller = new AbortController();
    searchController.current = controller;

    if (!text.trim()) {
      setOnlineYouTubeResults([]);
      setIsSearchingOnline(false);
      return;
    }
    setOnlineYouTubeResults([]);
    setIsSearchingOnline(true);
    try {
      const res = await fetch(`/api/youtube/search?q=${encodeURIComponent(text.trim())}&fallback=true`, {
        signal: controller.signal
      });
      if (seq === searchSeq.current) {
        if (res.ok) {
          const data = await res.json() as { ok?: boolean; items?: Track[] };
          if (data.ok && Array.isArray(data.items)) {
            const filtered = data.items.filter((item) => isMusicTrackCandidate({
              title: item.title,
              channel: item.artist,
              durationSec: (item.duration_ms || 0) / 1000
            }));
            setOnlineYouTubeResults(filtered);
          } else {
            setOnlineYouTubeResults([]);
          }
        } else {
          setOnlineYouTubeResults([]);
        }
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'AbortError') return;
      if (seq === searchSeq.current) {
        setOnlineYouTubeResults([]);
      }
    } finally {
      if (seq === searchSeq.current) {
        setIsSearchingOnline(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!searchTerm || searchTerm.length < 2) {
      setOnlineYouTubeResults([]);
      setIsSearchingOnline(false);
      return;
    }

    setIsSearchingOnline(true);
    const timer = setTimeout(() => {
      void searchOnline(searchTerm);
    }, 250);

    return () => clearTimeout(timer);
  }, [searchTerm, searchOnline]);

  const submitSearch = (value: string) => {
    const term = value.trim();
    openSearch();
    if (!term) return;
    const normalizedTerm = term.toLocaleLowerCase('vi');
    if (term.length <= 120) setRecentSearches((previous) => [term, ...previous.filter((entry) => entry.toLocaleLowerCase('vi') !== normalizedTerm)].slice(0, recentSearchLimit));
    setQuery(term);
    void searchOnline(term);
  };

  const toggleFavorite = (track: Track) => {
    if (!user) {
      setIsAuthOpen(true);
      return;
    }
    void account.toggleFavorite(track).then((result) => {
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
        openYouTube({ ...videoQueue[0], queue: videoQueue });
      }
    } else {
      playTrack(first, { context_type: 'album_detail', context_id: album.release_id, rank: 1 }, 'track_switched', tracks);
    }
    showToast(`Bắt đầu phát album “${album.release_title}”.`);
  }, [openYouTube, showToast, youtubeTrackSelection]);

  const handlePlayAlbumTrack = useCallback((track: Track, context: PlaybackContext, tracks?: Track[]) => {
    const isYt = track.provider === 'youtube' || Boolean(track.youtube_id);
    if (isYt) {
      const video = youtubeTrackSelection(track);
      if (video) {
        const allTracks = tracks ?? [track];
        const clickedIdx = allTracks.findIndex((t) => t.id === track.id || t.youtube_id === track.youtube_id);
        const remainingTracks = clickedIdx >= 0 ? allTracks.slice(clickedIdx) : allTracks;
        const queue = remainingTracks.map((t) => youtubeTrackSelection(t)).filter((v): v is NonNullable<typeof v> => v !== null);
        openYouTube({ ...video, queue: queue.length ? queue : [video] });
      }
    } else {
      playTrack(track, context, 'track_switched', tracks);
    }
  }, [openYouTube, youtubeTrackSelection]);

  const activeTrack: Track | null = youtubeSelection
    ? (youtubePlayback?.video
        ? toYouTubeTrack(youtubePlayback.video, youtubePlayback.duration)
        : toYouTubeTrack({ id: youtubeSelection.id, title: youtubeSelection.title, artist: youtubeSelection.artist }, 0))
    : playerState.track;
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
      if (upcomingVideos.length > 0) {
        return upcomingVideos.map((video, idx) => ({
          id: `yt-queue-${video.id}-${idx}`,
          track: toYouTubeTrack(video),
          context: { context_type: 'queue' as const, context_id: youtubeSelection.queueName || 'youtube' },
          manual: false
        }));
      }
    }
    return upcomingQueue;
  }, [youtubeSelection, youtubePlayback?.queue, youtubePlayback?.index, upcomingQueue]);

  const removeQueuedTrack = (id: string) => {
    if (id.startsWith('yt-queue-') && youtubeSelection) {
      const match = id.match(/^yt-queue-.*?-(\d+)$/);
      if (match) {
        const remainingIdx = parseInt(match[1], 10);
        const curIdx = youtubePlayback?.index ?? 0;
        const targetIdx = curIdx + 1 + remainingIdx;
        const currentQueue = youtubePlayback?.queue ?? youtubeSelection.queue ?? [];
        const nextQueue = currentQueue.filter((_, i) => i !== targetIdx);
        setYoutubeSelection((prev) => prev ? { ...prev, queue: nextQueue } : prev);
        setYoutubePlayback((prev) => prev ? { ...prev, queue: nextQueue, count: Math.max(1, prev.count - 1) } : prev);
        return;
      }
    }
    updateQueue((current) => editUpcoming(current, id));
  };

  const moveQueuedTrack = (id: string, direction: -1 | 1) => {
    if (id.startsWith('yt-queue-') && youtubeSelection) {
      const match = id.match(/^yt-queue-.*?-(\d+)$/);
      if (match) {
        const remainingIdx = parseInt(match[1], 10);
        const curIdx = youtubePlayback?.index ?? 0;
        const targetIdx = curIdx + 1 + remainingIdx;
        const newIdx = targetIdx + direction;
        const currentQueue = youtubePlayback?.queue ?? youtubeSelection.queue ?? [];
        if (newIdx > curIdx && newIdx < currentQueue.length) {
          const nextQueue = [...currentQueue];
          const [moved] = nextQueue.splice(targetIdx, 1);
          nextQueue.splice(newIdx, 0, moved);
          setYoutubeSelection((prev) => prev ? { ...prev, queue: nextQueue } : prev);
          setYoutubePlayback((prev) => prev ? { ...prev, queue: nextQueue } : prev);
          return;
        }
      }
      return;
    }
    updateQueue((current) => editUpcoming(current, id, direction));
  };

  const clearUpcomingQueue = () => {
    if (youtubeSelection) {
      const curIdx = youtubePlayback?.index ?? 0;
      const currentQueue = youtubePlayback?.queue ?? youtubeSelection.queue ?? [];
      const trimmed = currentQueue.slice(0, curIdx + 1);
      setYoutubeSelection((prev) => prev ? { ...prev, queue: trimmed } : prev);
      setYoutubePlayback((prev) => prev ? { ...prev, queue: trimmed, count: trimmed.length, canContinue: false } : prev);
    }
    updateQueue((current) => ({...current, entries: current.entries.slice(0, currentIndex(current) + 1)}));
    setContinuous(false);
    setRepeat('off');
  };

  const hasQueueUpcoming = Boolean(nextQueueEntry(queueState, repeat));
  const hasQueuePrevious = Boolean(previousQueueEntry(queueState, repeat));
  const hasNext = youtubeSelection
    ? (youtubePlayback ? (youtubePlayback.index + 1 < youtubePlayback.count || Boolean(youtubePlayback.canContinue)) : true)
    : (hasQueueUpcoming || (continuous && repeat === 'off' && queueIndex >= 0 && radioPool.length > 0));
  const hasPrevious = youtubeSelection
    ? (youtubePlayback ? youtubePlayback.index > 0 : false)
    : hasQueuePrevious;
  const currentLiked = favorites.some((track) => track.id === currentTrack?.id);
  const favoriteCurrent = currentTrack && !('localFile' in currentTrack && Boolean((currentTrack as { localFile?: unknown }).localFile))
    ? () => toggleFavorite(currentTrack)
    : undefined;
  const showSearchPanel = searchOpen && Boolean(searchTerm || recentSearches.length);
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
    const isCurrent = Boolean(audio && playerState.track?.id === audio.id);
    const isPlaying = isCurrent && playerState.playing;
    const failed = isCurrent && playerState.phase === 'error';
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
          disabled={!audio}
          onClick={() => playTrack(track, { ...context, rank: index + 1 })}
        >
          <strong className="track-title">{track.title}</strong>
          <span className="track-artist">{track.artist}{!audio && ' · Cần bản audio'}{isPlaying && ' · Đang phát'}{failed && ' · Tạm thời không phát được'}</span>
        </button>

        <div className="track-badge-col">
          {audio && (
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

  // Render YouTube curated track row
  const renderYouTubeTrackRow = (track: Track, index: number) => {
    const isCurrent = Boolean(youtubeSelection && youtubePlayback?.video?.id === track.youtube_id);
    const isPlaying = isCurrent && Boolean(youtubePlayback?.playing);
    const isLiked = favorites.some((t) => t.id === track.id);
    const durationMin = Math.floor(track.duration_ms / 60000);
    const durationSec = String(Math.floor((track.duration_ms / 1000) % 60)).padStart(2, '0');

    const handlePlay = () => {
      const video = youtubeTrackSelection(track);
      if (video) {
        const queue = [video, ...youtubeAutoplayPool.filter((v) => v.id !== video.id)];
        openYouTube({ ...video, queue });
        closeSearch();
      }
    };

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
          {track.artwork_url && (
            <img
              src={track.artwork_url}
              alt=""
              loading="lazy"
              onError={(event) => { event.currentTarget.hidden = true; }}
            />
          )}
        </div>

        <button
          type="button"
          className="track-main-info"
          data-track-id={track.id}
          onClick={handlePlay}
        >
          <strong className="track-title">{track.title}</strong>
          <span className="track-artist">{track.artist}{isPlaying && ' · Đang phát'}</span>
        </button>

        <div className="track-actions-col">
          <button
            type="button"
            className="track-action-btn track-play-next-action"
            title="Phát tiếp theo"
            aria-label={`Phát ${track.title} tiếp theo`}
            onClick={(e) => {
              e.stopPropagation();
              const video = youtubeTrackSelection(track);
              if (video && youtubeSelection) {
                const curQueue = youtubePlayback?.queue ?? youtubeSelection.queue ?? [youtubeSelection];
                const curIdx = youtubePlayback?.index ?? 0;
                const newQueue = [...curQueue.slice(0, curIdx + 1), video, ...curQueue.slice(curIdx + 1)];
                setYoutubeSelection((prev) => (prev ? { ...prev, queue: newQueue } : prev));
                setYoutubePlayback((prev) => (prev ? { ...prev, queue: newQueue, count: newQueue.length } : prev));
                youtubeControls.current?.syncQueue?.(newQueue);
                showToast(`Đã thêm “${track.title}” để phát tiếp theo.`);
                return;
              }
              playNextInQueue(track);
            }}
          >
            <ListStart size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="track-action-btn track-queue-action"
            title="Thêm vào cuối hàng đợi"
            aria-label={`Thêm ${track.title} vào cuối hàng đợi`}
            onClick={(e) => {
              e.stopPropagation();
              const video = youtubeTrackSelection(track);
              if (video && youtubeSelection) {
                const curQueue = youtubePlayback?.queue ?? youtubeSelection.queue ?? [youtubeSelection];
                const newQueue = [...curQueue, video];
                setYoutubeSelection((prev) => (prev ? { ...prev, queue: newQueue } : prev));
                setYoutubePlayback((prev) => (prev ? { ...prev, queue: newQueue, count: newQueue.length } : prev));
                youtubeControls.current?.syncQueue?.(newQueue);
                showToast(`Đã thêm “${track.title}” vào cuối hàng đợi.`);
                return;
              }
              appendToEndOfQueue(track);
            }}
          >
            <ListPlus size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`track-action-btn track-save-action ${isLiked ? 'active' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              toggleFavorite(track);
            }}
            aria-label={isLiked ? 'Bỏ yêu thích' : 'Yêu thích'}
          >
            <Heart size={16} fill={isLiked ? 'var(--accent)' : 'none'} color={isLiked ? 'var(--accent)' : 'currentColor'} />
          </button>
          {track.source_url && (
            <a
              href={track.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className="track-action-btn track-external-action"
              title="Mở trên YouTube (Tab mới)"
              aria-label={`Mở ${track.title} trên YouTube`}
              onClick={(e) => e.stopPropagation()}
            >
              <ArrowUpRight size={16} aria-hidden="true" />
            </a>
          )}
          <span className="attribution-badge" style={{ fontSize: '10px', color: 'var(--accent)', fontWeight: 600 }}>
            YouTube
          </span>
        </div>

        <span className="track-duration-col">
          {track.duration_ms > 0 ? `${durationMin}:${durationSec}` : '—'}
        </span>
      </article>
    );
  };

  return (
    <div className={'app' + (showLyricsRail ? ' app-with-lyrics' : '') + (queueOpen ? ' app-with-queue' : '')}>
      <a className="skip-link" href="#main">Đến nội dung chính</a>

      <header className="topbar">
        <Link className="brand" to="/" aria-label="SW Music · Trang chủ">
          <AudioLines className="brand-glyph" size={22} aria-hidden="true" />
          <span>SW<span> Music</span></span>
        </Link>
        <div className="global-search" ref={searchBox} onBlur={(event) => {
          const target = event.relatedTarget;
          if (target instanceof Element && !event.currentTarget.contains(target) && !target.closest('dialog[open]')) setSearchOpen(false);
        }}>
          <form className="topbar-search" role="search" onSubmit={(event) => { event.preventDefault(); submitSearch(query); }}>
            <Search size={17} aria-hidden="true" />
            <input
              ref={searchInput}
              id="music-search"
              type="search"
              value={query}
              onFocus={() => setSearchOpen(true)}
              onClick={() => setSearchOpen(true)}
              onChange={(event) => { setQuery(event.currentTarget.value); setSearchOpen(true); }}
              placeholder="Tìm bài hát, nghệ sĩ"
              aria-label="Tìm bài hát, nghệ sĩ"
              aria-controls={showSearchPanel ? 'global-search-panel' : undefined}
              maxLength={512}
              autoComplete="off"
            />
            {query ? <button type="button" className="topbar-search-clear" aria-label="Xóa từ khóa tìm kiếm" onClick={() => {
              setQuery('');
              openSearch();
            }}><X size={17} aria-hidden="true" /></button> : null}
          </form>

          {showSearchPanel && <section className="search-results-panel" id="global-search-panel" aria-labelledby="global-search-title">
            <header className="search-panel-heading">
              <h2 id="global-search-title">{searchTerm ? 'Kết quả tìm kiếm' : 'Tìm kiếm gần đây'}</h2>
              {searchTerm && <span className="search-result-count" role="status">
                {isSearchingOnline
                  ? 'Đang tìm…'
                  : `${playableResults.length + youtubeResults.length + onlineYouTubeResults.length} kết quả`}
              </span>}
              <button type="button" className="topbar-search-clear search-panel-close" aria-label="Đóng kết quả tìm kiếm" onClick={closeSearch}><X size={16} aria-hidden="true" /></button>
            </header>
            <div className="search-panel-body">
              {!searchTerm ? <SearchHistory recent={recentSearches} onSearch={submitSearch} onRemoveRecent={(entry) => {
                openSearch();
                setRecentSearches((previous) => previous.filter((term) => term !== entry));
              }} /> : <>
                {directYouTubeSelection && (
                  <div className="search-direct-link-card" style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    padding: '10px 14px', background: 'rgba(31, 215, 242, 0.08)',
                    border: '1px solid var(--line)', borderRadius: '8px', marginBottom: '14px'
                  }}>
                    <div>
                      <span style={{ fontSize: '11px', fontWeight: 700, color: 'var(--accent)', textTransform: 'uppercase' }}>
                        Liên kết YouTube trực tiếp
                      </span>
                      <div style={{ fontWeight: 600, color: 'var(--text)', fontSize: '13.5px' }}>{directYouTubeSelection.title}</div>
                      <div style={{ fontSize: '11.5px', color: 'var(--text-muted)' }}>Mã video: {directYouTubeSelection.id}</div>
                    </div>
                    <button
                      type="button"
                      className="sp-btn-play-rec"
                      style={{ padding: '6px 14px', fontSize: '13px', display: 'inline-flex', alignItems: 'center', gap: '6px' }}
                      onClick={() => {
                        openYouTube(directYouTubeSelection);
                        closeSearch();
                      }}
                    >
                      <Play size={15} fill="currentColor" /> Phát ngay
                    </button>
                  </div>
                )}
                {isSearchingOnline && playableResults.length === 0 && youtubeResults.length === 0 && onlineYouTubeResults.length === 0 && (
                  <div className="search-panel-status" style={{ padding: '24px 16px', textAlign: 'center' }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: 'var(--accent)' }}>
                      <LoaderCircle size={18} className="animate-spin" />
                      <span>Đang tìm kiếm nhạc trực tuyến…</span>
                    </div>
                  </div>
                )}
                {!isSearchingOnline && playableResults.length === 0 && youtubeResults.length === 0 && onlineYouTubeResults.length === 0 && matchingAlbums.length === 0 && !directYouTubeSelection && (
                  <div className="search-panel-status">
                    <p>Chưa tìm thấy bài phù hợp cho “{searchTerm}”.</p>
                    <Link to="/library" onClick={closeSearch}>Nhập tệp nhạc vào Thư viện</Link>
                  </div>
                )}
                {matchingAlbums.length > 0 && <section className="search-result-group" aria-labelledby="search-album-heading">
                  <h3 id="search-album-heading">Album tuyển chọn</h3>
                  <div style={{display: 'flex', flexDirection: 'column', gap: '4px'}}>
                    {matchingAlbums.map(alb => (
                      <Link
                        key={alb.release_id}
                        to={`/album/${alb.release_id}`}
                        onClick={closeSearch}
                        style={{display: 'flex', alignItems: 'center', gap: '10px', padding: '6px 8px', borderRadius: '6px', color: 'inherit', textDecoration: 'none', background: 'rgba(255, 255, 255, 0.03)'}}
                      >
                        {alb.cover_url && <img src={alb.cover_url} alt="" style={{width: '38px', height: '38px', borderRadius: '4px', objectFit: 'cover'}} onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
                        <div style={{minWidth: 0, flex: 1}}>
                          <div style={{fontWeight: 650, fontSize: '13.5px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'}}>{alb.release_title}</div>
                          <div style={{fontSize: '12px', color: 'var(--text-muted)'}}>{alb.artist_name} · {alb.release_type === 'ep' ? 'EP' : alb.release_type === 'single' ? 'Single' : 'Album'} · {alb.total_tracks} bài</div>
                        </div>
                      </Link>
                    ))}
                  </div>
                </section>}
                {playableResults.length > 0 && <section className="search-result-group" aria-labelledby="search-local-heading">
                  <h3 id="search-local-heading">Bài trong thư viện</h3>
                  {playableResults.map((track, index) => renderTrackRow(track, index, {context_type: 'search_results'}))}
                </section>}
                {youtubeResults.length > 0 && <section className="search-result-group" aria-labelledby="search-youtube-heading">
                  <h3 id="search-youtube-heading">Nhạc tuyển chọn SW Music</h3>
                  {youtubeResults.map((track, index) => renderYouTubeTrackRow(track, index))}
                </section>}
                {onlineYouTubeResults.length > 0 && <section className="search-result-group" aria-labelledby="search-youtube-online-heading">
                  <h3 id="search-youtube-online-heading">Nhạc tìm thấy từ YouTube Music</h3>
                  {onlineYouTubeResults.filter(ot => !youtubeResults.some(yt => yt.youtube_id === ot.youtube_id)).map((track, index) => renderYouTubeTrackRow(track, index))}
                </section>}
              </>}
            </div>
          </section>}
        </div>
        <div className="topbar-actions">
          <button
            type="button"
            className={`topbar-icon topbar-queue-btn ${queueOpen ? 'active' : ''}`}
            aria-label="Hàng đợi phát nhạc"
            title="Hàng đợi phát nhạc"
            aria-expanded={queueOpen}
            aria-controls={queueOpen ? 'playback-queue' : undefined}
            onClick={toggleQueue}
          >
            <ListMusic size={19} aria-hidden="true" />
            {activeUpcoming.length > 0 && <span className="topbar-queue-badge" aria-hidden="true">{activeUpcoming.length}</span>}
          </button>
          <Link to="/settings" className="topbar-icon" aria-label="Cài đặt" title="Cài đặt"><Settings size={19} /></Link>
          {user ? <Link to="/account" className="btn-login account-trigger" data-account-trigger aria-label="Tài khoản" title={user.displayName}>
            <User size={16} aria-hidden="true" /><span>{user.displayName}</span>
          </Link> : (
            <button type="button" className="btn-login" data-account-trigger onClick={() => setIsAuthOpen(true)}>Đăng nhập</button>
          )}
        </div>
      </header>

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

      {/* Main Content Area */}
      <main id="main" ref={main} tabIndex={-1}>

        {/* Routes */}
        <Routes>
          <Route path="/" element={<DiscoveryView tracks={licensedAudio} user={user} favorites={favorites} recentPlayed={recentPlayed} onPlayRadio={localLibraryLoading ? undefined : playRadio}
            onPlayAudio={(track) => playTrack(track, licensedAudioContext, 'track_switched', licensedAudio)}
            onPlayYouTube={openYouTube} />} />

          <Route path="/search" element={<Navigate to="/" replace />} />

          <Route path="/favorites" element={
            <FavoritesPage tracks={favorites} hasProfile={Boolean(user)} checkingAvailability={false}
              canPlayTrack={(track) => Boolean(resolveAudio(track))}
              loading={account.sessionLoading || Boolean(user && !account.favoritesReady && !account.favoritesError)}
              loadError={account.favoritesError} onRetry={account.retryFavorites}
              onOpenProfile={() => setIsAuthOpen(true)} onPlay={(track, context, queue) => playTrack(track, context, 'track_switched', queue)}
              renderTrack={renderTrackRow} />
          } />
          <Route path="/playlists" element={<YouTubePlaylistsPage />} />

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
          <Route path="/albums" element={<AlbumsPage onPlayAlbum={handlePlayAlbum} onAddToQueue={(track, context) => appendToQueue(track, context)} searchQuery={query} />} />
          <Route path="/album/:id" element={<AlbumDetailView onPlayTrack={handlePlayAlbumTrack} onPlayQueue={(track, context, queue) => handlePlayAlbumTrack(track, context, queue)} onAddToQueue={(track, context) => appendToQueue(track, context)} />} />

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
        shuffle={queueState.shuffleOrder !== undefined}
        onToggleShuffle={youtubeSelection ? undefined : toggleShuffle}
        repeat={repeat}
        onCycleRepeat={youtubeSelection ? undefined : () => setRepeat(nextRepeatMode)}
        shortcutsEnabled={!youtubeSelection && !isAuthOpen && !isMobileSheetOpen}
        youtube={youtubePlayback}
        onYouTubeSeek={(seconds) => youtubeControls.current?.seek(seconds)}
        onYouTubeVolume={(vol) => youtubeControls.current?.volume(vol)}
      />

      {youtubeSelection && (
        <YouTubeEmbedPlayer
          key={`${youtubeSelection.id}:${youtubeNonce}`}
          audioOnly={true}
          selection={youtubeSelection}
          onClose={closeYouTube}
          playing={youtubePlayback?.playing}
          queueOpen={false}
          onPlayback={updateYouTubePlayback}
          controls={youtubeControls}
          autoplayPool={youtubeAutoplayPool}
          continuous={continuous && (youtubeSelection !== null || repeat === 'off')}
          onEnded={handleYouTubeEnded}
        />
      )}

      {queueOpen && <QueuePanel current={currentTrack} upcoming={activeUpcoming} playing={activePlaying}
        continuous={continuous && (youtubeSelection !== null || repeat === 'off')} onToggleContinuous={toggleContinuous}
        onClose={() => setQueueOpen(false)}
        onPlay={(id) => {
          if (youtubeSelection) {
            const remainingIndex = activeUpcoming.findIndex((item) => item.id === id);
            if (remainingIndex >= 0) {
              const currentQueue = youtubePlayback?.queue ?? youtubeSelection.queue ?? [];
              const currentIdx = youtubePlayback?.index ?? 0;
              const targetIdx = currentIdx + 1 + remainingIndex;
              const targetTrack = activeUpcoming[remainingIndex].track;
              const targetVideo: YouTubeVideo = {
                id: targetTrack.youtube_id || targetTrack.id,
                title: targetTrack.title,
                artist: targetTrack.artist,
                artwork_url: targetTrack.artwork_url,
                duration_ms: targetTrack.duration_ms
              };
              const remainingQueue = currentQueue.slice(targetIdx + 1);
              openYouTube({
                ...targetVideo,
                queue: [targetVideo, ...remainingQueue],
                queueName: youtubeSelection.queueName
              });
              return;
            }
          }
          playQueuedTrack(id);
        }}
        onMove={moveQueuedTrack}
        onRemove={removeQueuedTrack} onClear={clearUpcomingQueue}
        onPlayRecent={(track) => {
          if (track.provider === 'youtube') {
            openYouTube({ id: track.id, title: track.title, artist: track.artist, queue: youtubeAutoplayPool });
          } else {
            playTrack(track, { context_type: 'queue' });
          }
        }}
        recentPlayed={recentPlayed}
        onResolvePlay={handleBotPlay}
        onResolveQueue={handleBotQueue}
      />}

      {showLyricsRail && (
        <aside className="lyrics-rail" id="desktop-lyrics" aria-labelledby="lyrics-rail-heading">
          <header className="lyrics-rail-header">
            <div>
              <h2 id="lyrics-rail-heading">Đang phát</h2>
              {playerState.track && <p title={playerState.track.title}>{playerState.track.title}</p>}
            </div>
            <button type="button" className="ctrl-btn" onClick={closeLyrics} aria-label="Đóng lời bài hát">
              <X size={19} />
            </button>
          </header>
          <SyncedLyricsView track={playerState.track} position={playerState.position} duration={playerState.duration} />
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
