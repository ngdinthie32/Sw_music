import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { ArrowUpRight, EyeOff, SkipForward, Video, X } from 'lucide-react';
import {
  cleanMusicTitle,
  youtubeWatchUrl,
  OFFICIAL_YOUTUBE_ID_MAP,
  resolveOfficialYouTubeId,
  type YouTubeSelection,
  type YouTubeVideo,
} from '../player/trackSources';
import {
  cleanYouTubeChannelAuthor,
  isPlaceholderYouTubeMeta,
} from '../player/shareLinks';
import {
  appendSeenHistory,
  COLLECTION_AUTOPLAY_THRESHOLD,
  fillSlidingWindowQueue,
  transitionYouTubeQueue,
  MAX_HISTORY,
  MAX_SEEN_HISTORY,
  TARGET_UPCOMING,
} from '../player/youtubeAutoplay';
import { stripRedundantArtistPrefix } from './useUnifiedSearch';
import './youtube-player.css';

type PlayerVideoData = {
  video_id?: string;
  title?: string;
  author?: string;
};

type Player = {
  playVideo(): void;
  pauseVideo(): void;
  destroy(): void;
  cuePlaylist(ids: string[], index: number): void;
  loadPlaylist(ids: string[], index: number, startSeconds: number): void;
  loadVideoById?(id: string, startSeconds?: number): void;
  getVideoData?(): PlayerVideoData | undefined;
  getPlaylist(): string[] | undefined;
  getPlaylistIndex(): number;
  getPlayerState(): number;
  getCurrentTime(): number;
  getDuration(): number;
  getVolume(): number;
  isMuted(): boolean;
  mute(): void;
  unMute(): void;
  playVideoAt(index: number): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(volume: number): void;
};
type PlayerEvent = { target: Player };
type YouTubeApi = {
  Player: new (frame: HTMLIFrameElement, options: {
    events: {
      onReady: (event: PlayerEvent) => void;
      onStateChange: (event: PlayerEvent & { data: number }) => void;
      onError: (event: PlayerEvent & { data: number }) => void;
      onAutoplayBlocked: () => void;
    }
  }) => Player
};
type YouTubeWindow = Window & { YT?: YouTubeApi; onYouTubeIframeAPIReady?: () => void };
let apiRequest: Promise<YouTubeApi> | undefined;

const YOUTUBE_IFRAME_API_SRC = 'https://www.youtube.com/iframe_api';

export function preloadYouTubeIframeApi(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const browser: YouTubeWindow = window;
  if (browser.YT?.Player) return;
  if (document.querySelector(`script[src="${YOUTUBE_IFRAME_API_SRC}"]`)) return;
  const script = document.createElement('script');
  script.src = YOUTUBE_IFRAME_API_SRC;
  script.async = true;
  script.addEventListener('error', () => {
    script.dataset.ytApiFailed = '1';
  }, { once: true });
  document.head.append(script);
}

function loadYouTubeApi() {
  const browser: YouTubeWindow = window;
  if (browser.YT?.Player) return Promise.resolve(browser.YT);
  apiRequest ??= new Promise<YouTubeApi>((resolve, reject) => {
    const foundScript = document.querySelector<HTMLScriptElement>(`script[src="${YOUTUBE_IFRAME_API_SRC}"]`);
    if (foundScript?.dataset.ytApiFailed === '1') {
      foundScript.remove();
    }
    const existingScript = foundScript?.dataset.ytApiFailed === '1' ? null : foundScript;
    const script = existingScript ?? document.createElement('script');
    const previous = browser.onYouTubeIframeAPIReady;
    const cleanup = () => {
      window.clearTimeout(timeout);
      if (browser.onYouTubeIframeAPIReady === onReady) browser.onYouTubeIframeAPIReady = previous;
    };
    const fail = () => {
      cleanup();
      script.remove();
      reject(new Error('YouTube IFrame API unavailable'));
    };
    const onReady = () => {
      if (!browser.YT?.Player) return;
      cleanup();
      resolve(browser.YT);
      previous?.();
    };
    const timeout = window.setTimeout(fail, 8_000);
    browser.onYouTubeIframeAPIReady = onReady;
    script.addEventListener('error', fail, { once: true });
    if (!existingScript) {
      script.src = YOUTUBE_IFRAME_API_SRC;
      script.async = true;
      document.head.append(script);
    }
  }).catch((error: unknown) => {
    apiRequest = undefined;
    throw error;
  });
  return apiRequest;
}

const manualPlay = 'Nhấn nút phát trong khung video để bắt đầu.';
const skipDelayMs = 1_250;
const maxConsecutiveSkips = 2;
const officialVisualizerByVideoId: Readonly<Record<string, string>> = {
  hdG28jrzjmU: 'FCvLCGkkhnk', // Chuyện Tình Tứ Cứ Từ Từ Tính · Trúc Nhân & MIN
  ...OFFICIAL_YOUTUBE_ID_MAP,
};

type EmbedBlock = {
  slot: number;
  videoId: string;
  hasNext: boolean;
  skip: 'idle' | 'pending' | 'limit';
};

export function playbackError(code: number) {
  if (code === 101 || code === 150) return 'Video không cho phát nhúng.';
  if (code === 100) return 'Video không khả dụng hoặc đã bị gỡ.';
  if (code === 153) return 'YouTube không xác minh được trang nhúng này. Hãy mở video trên YouTube.';
  if (code === 2) return 'ID nguồn không hợp lệ.';
  if (code === 5) return 'Chưa tải được bài. Hãy thử lại.';
  return 'YouTube chưa phát được video này. Hãy thử mở video trên YouTube.';
}

export type YouTubePlayback = {
  video: YouTubeVideo;
  playing: boolean;
  ready: boolean;
  loading: boolean;
  volume: number;
  position: number;
  duration: number;
  count: number;
  index: number;
  canContinue?: boolean;
  error?: string | null;
  errorCode?: number | null;
  blockedUrl?: string | null;
  queue?: YouTubeVideo[];
};

export type YouTubeControls = {
  toggle: () => void;
  play: () => void;
  next: () => void;
  previous: () => void;
  seek: (position: number) => void;
  replay?: () => void;
  volume: (volume: number) => void;
  pause: () => void;
  playAt: (index: number, opts?: { skipPlaybackCall?: boolean }) => void;
  syncQueue?: (videos: YouTubeVideo[], opts?: { skipRefill?: boolean }) => void;
  cancelSkip: () => void;
};

export function YouTubeEmbedPlayer({
  selection,
  onClose,
  playing,
  queueOpen,
  onPlayback,
  controls,
  autoplayPool,
  audioOnly = false,
  hidden = false,
  onHideVideo,
  continuous: externalContinuous = true,
  repeat = 'off',
  onEnded,
  volume,
  seenHistoryRef: externalSeenHistoryRef,
  unavailableIdsRef: externalUnavailableIdsRef,
}: {
  selection: YouTubeSelection;
  onClose: () => void;
  playing?: boolean;
  queueOpen: boolean;
  onPlayback: (state: Partial<YouTubePlayback>) => void;
  controls: RefObject<YouTubeControls | null>;
  autoplayPool?: readonly YouTubeVideo[];
  audioOnly?: boolean;
  hidden?: boolean;
  onHideVideo?: () => void;
  continuous?: boolean;
  repeat?: 'off' | 'all' | 'one';
  onEnded?: () => void;
  volume?: number;
  seenHistoryRef?: { current: string[] };
  unavailableIdsRef?: { current: Set<string> };
}) {
  const headingId = useId();
  const frameHost = useRef<HTMLDivElement>(null);
  const [notice, setNotice] = useState('');
  const [embedBlock, setEmbedBlock] = useState<EmbedBlock | null>(null);
  const [useSeed, setUseSeed] = useState(false);
  const [ids, setIds] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const currentSlotRef = useRef(0);
  const playSeqRef = useRef(0);
  const initialVolume = typeof volume === 'number' ? volume : (() => {
    try {
      if (typeof localStorage !== 'undefined') {
        const storedMuted = localStorage.getItem('swmusic.muted') === 'true';
        if (storedMuted) return 0;
        const storedVol = localStorage.getItem('swmusic.volume');
        if (storedVol !== null) {
          const v = parseFloat(storedVol);
          if (Number.isFinite(v)) return Math.max(0, Math.min(1, v));
        }
      }
    } catch {}
    return 1;
  })();
  const volumeRef = useRef(initialVolume);
  const activePlayerRef = useRef<Player | undefined>(undefined);

  useEffect(() => {
    if (typeof volume === 'number') {
      volumeRef.current = volume;
      if (activePlayerRef.current) {
        if (volume === 0) activePlayerRef.current.mute?.();
        else {
          activePlayerRef.current.unMute?.();
          activePlayerRef.current.setVolume?.(Math.round(volume * 100));
        }
      }
    }
  }, [volume]);
  const [pageOverride, setPageOverride] = useState<{ index: number; page: number }>();
  const [resolved, setResolved] = useState<Record<string, YouTubeVideo | null>>({});
  const [playerMetaFallback, setPlayerMetaFallback] = useState<Record<string, YouTubeVideo>>({});
  const [continuedSongs, setContinuedSongs] = useState<YouTubeVideo[]>([]);
  const [continuous, setContinuous] = useState(externalContinuous);
  const continuousRef = useRef(externalContinuous);
  const repeatRef = useRef(repeat);
  const prevRepeatRef = useRef(repeat);
  repeatRef.current = repeat;
  const lastSeekAtRef = useRef(0);
  const lastSeekTargetRef = useRef(0);
  const lastNavDirectionRef = useRef<'forward' | 'backward' | 'direct'>('direct');
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  const autoplayPoolRef = useRef(autoplayPool);
  autoplayPoolRef.current = autoplayPool;
  const refillIfNeededRef = useRef<(() => void) | undefined>(undefined);
  const trimOnContinuousOffRef = useRef<(() => void) | undefined>(undefined);
  const syncRepeatRef = useRef<(() => void) | undefined>(undefined);
  const internalSeenHistoryRef = useRef<string[]>([]);
  const seenHistoryRef = externalSeenHistoryRef ?? internalSeenHistoryRef;
  const internalUnavailableIdsRef = useRef<Set<string>>(new Set());
  const unavailableIdsRef = externalUnavailableIdsRef ?? internalUnavailableIdsRef;
  const deferAutoplayRef = useRef<boolean>(Boolean(selection.deferAutoplay));
  const startPausedRef = useRef<boolean>(Boolean(selection.startPaused));
  const collectionIdsRef = useRef<string[]>(selection.collectionIds ? [...selection.collectionIds] : []);
  const lastEmittedQueueRef = useRef<YouTubeVideo[]>(selection.queue ? [...selection.queue] : []);
  const switchSelectionRef = useRef<((nextSelection: YouTubeSelection) => void) | undefined>(undefined);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onPlaybackRef = useRef(onPlayback);
  onPlaybackRef.current = onPlayback;

  const externalContinuousRef = useRef(externalContinuous);
  externalContinuousRef.current = externalContinuous;

  useEffect(() => {
    const prev = continuousRef.current;
    continuousRef.current = externalContinuous;
    setContinuous(externalContinuous);
    if (externalContinuous && !prev) {
      refillIfNeededRef.current?.();
    } else if (!externalContinuous && prev) {
      trimOnContinuousOffRef.current?.();
    }
  }, [externalContinuous]);

  useEffect(() => {
    if (prevRepeatRef.current === repeat) return;
    prevRepeatRef.current = repeat;
    repeatRef.current = repeat;
    syncRepeatRef.current?.();
  }, [repeat]);

  const watchUrl = selection.playlist?.watchUrl ?? youtubeWatchUrl(selection.id);
  const listed = Boolean(selection.playlist) && !useSeed;
  const canEnableContinuous = !selection.playlist && Boolean(autoplayPool?.length);
  const canEnableContinuousRef = useRef(canEnableContinuous);
  canEnableContinuousRef.current = canEnableContinuous;
  const hasWatchUrl = Boolean(watchUrl);
  const listedPlaylistKey = listed ? (selection.playlist?.watchUrl ?? selection.playlist?.id ?? '') : '';
  const mountKey = `${audioOnly}:${hasWatchUrl}:${listed}:${listedPlaylistKey}:${useSeed}`;
  const selectionPlayKey = `${selection.id}:${selection.playRequestId ?? ''}:${listedPlaylistKey}:${useSeed}`;
  const supplied = useMemo(() => Object.fromEntries([selection, ...(selection.queue ?? [])].map(video => [video.id, video])), [selection]);
  const displayVideos = useMemo(() => {
    const videos = { ...supplied };
    for (const song of continuedSongs) videos[song.id] ??= song;
    for (const [id, video] of Object.entries(playerMetaFallback)) {
      const prev = videos[id];
      if (!prev || isPlaceholderYouTubeMeta(prev.title, prev.artist)) {
        videos[id] = prev
          ? {
              ...prev,
              title: video.title,
              artist: video.artist,
              ...(prev.duration_ms ? { duration_ms: prev.duration_ms } : {}),
              ...(prev.artwork_url !== undefined ? { artwork_url: prev.artwork_url } : {}),
            }
          : video;
      }
    }
    for (const [id, video] of Object.entries(resolved)) {
      if (video) {
        const prev = videos[id];
        const preservedDuration = video.duration_ms && video.duration_ms > 0 ? video.duration_ms : prev?.duration_ms;
        const preservedArtwork = video.artwork_url ?? prev?.artwork_url;
        videos[id] = supplied[id]?.customTitle
          ? {
              ...prev,
              ...video,
              title: supplied[id].title,
              ...(preservedDuration ? { duration_ms: preservedDuration } : {}),
              ...(preservedArtwork !== undefined ? { artwork_url: preservedArtwork } : {}),
            }
          : {
              ...prev,
              ...video,
              ...(preservedDuration ? { duration_ms: preservedDuration } : {}),
              ...(preservedArtwork !== undefined ? { artwork_url: preservedArtwork } : {}),
            };
      }
    }
    return videos;
  }, [continuedSongs, playerMetaFallback, resolved, supplied]);
  const currentId = ids[index] ?? selection.id;
  const sourceUrl = selection.playlist?.watchUrl ?? youtubeWatchUrl(currentId) ?? watchUrl;
  const blockedVideoUrl = embedBlock && youtubeWatchUrl(embedBlock.videoId);
  const visualizerUrl = embedBlock && youtubeWatchUrl(officialVisualizerByVideoId[embedBlock.videoId]);
  const currentVideo = useMemo(() => {
    const activeId = ids[index] ?? selection.id;
    const normalizedActiveId = resolveOfficialYouTubeId(activeId);
    if (displayVideos[activeId] && !isPlaceholderYouTubeMeta(displayVideos[activeId].title, displayVideos[activeId].artist)) {
      return displayVideos[activeId];
    }
    if (displayVideos[normalizedActiveId] && !isPlaceholderYouTubeMeta(displayVideos[normalizedActiveId].title, displayVideos[normalizedActiveId].artist)) {
      return displayVideos[normalizedActiveId];
    }
    if (displayVideos[activeId]) return displayVideos[activeId];
    if (displayVideos[normalizedActiveId]) return displayVideos[normalizedActiveId];
    if (activeId === selection.id && selection.title) {
      return selection;
    }
    return { id: activeId, title: selection.title, artist: selection.artist };
  }, [displayVideos, ids, index, selection]);
  const pageSize = 8;
  const page = pageOverride?.index === index ? pageOverride.page : Math.floor(index / pageSize);
  const visibleIds = ids.slice(page * pageSize, (page + 1) * pageSize);

  useEffect(() => {
    const waiting = new Set([...ids.slice(page * pageSize, (page + 1) * pageSize), currentId]);
    const candidates = [...waiting].filter((id) => {
      if (!youtubeWatchUrl(id) || id in resolved) return false;
      const existing = supplied[id] ?? continuedSongs.find((s) => s.id === id);
      return !existing || isPlaceholderYouTubeMeta(existing.title, existing.artist);
    });
    if (!candidates.length) return;
    const request = new AbortController();
    void Promise.all(candidates.map(async (id) => {
      try {
        const response = await fetch('/api/youtube/resolve?q=' + encodeURIComponent(id), { signal: request.signal });
        if (response.ok) {
          const { track } = await response.json() as { track?: { title?: string; artist?: string } };
          if (track?.title && !isPlaceholderYouTubeMeta(track.title, track.artist || 'YouTube')) {
            const cleanArtist = cleanYouTubeChannelAuthor(track.artist);
            const cleanTitle = stripRedundantArtistPrefix(
              cleanMusicTitle(track.title) || track.title,
              cleanArtist,
            );
            return [id, { id, title: cleanTitle, artist: cleanArtist }] as const;
          }
        }
      } catch { /* Queue stays available if metadata is unavailable. */ }
      return [id, null] as const;
    })).then((entries) => {
      if (!request.signal.aborted) setResolved((current) => ({ ...current, ...Object.fromEntries(entries) }));
    });
    return () => request.abort();
  }, [continuedSongs, currentId, ids, page, resolved, supplied]);

  const onEndedRef = useRef(onEnded);
  useEffect(() => {
    onEndedRef.current = onEnded;
  });

  const displayVideosRef = useRef(displayVideos);
  displayVideosRef.current = displayVideos;
  const applyResolvedMetaRef = useRef<((lookup: Record<string, YouTubeVideo>) => void) | undefined>(undefined);

  useEffect(() => {
    const initSel = selectionRef.current;
    const initWatchUrl = initSel.playlist?.watchUrl ?? youtubeWatchUrl(initSel.id);
    if (!initWatchUrl || !frameHost.current) return;
    const host = frameHost.current;
    const frame = document.createElement('iframe');
    const safeStartId = resolveOfficialYouTubeId(initSel.id);
    const url = new URL('https://www.youtube.com/embed/' + (listed ? 'videoseries' : safeStartId));
    const embedOrigin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173';
    const searchParams = new URLSearchParams({
      enablejsapi: '1',
      origin: embedOrigin,
      playsinline: '1',
      rel: '0',
      ...(audioOnly ? { controls: '0', disablekb: '1', fs: '0', iv_load_policy: '3', modestbranding: '1' } : {})
    });
    url.search = searchParams.toString();
    if (listed && initSel.playlist) {
      url.searchParams.set('listType', 'playlist');
      url.searchParams.set('list', initSel.playlist.id);
    }
    frame.id = headingId + '-frame';
    frame.title = initSel.title;
    frame.src = url.href;
    frame.allow = audioOnly ? 'autoplay; encrypted-media' : 'autoplay; encrypted-media; fullscreen; web-share';
    frame.allowFullscreen = !audioOnly;
    if (audioOnly) {
      frame.width = '200';
      frame.height = '200';
      frame.setAttribute('disablepictureinpicture', 'true');
      frame.setAttribute('disableRemotePlayback', 'true');
      frame.tabIndex = -1;
      frame.setAttribute('aria-hidden', 'true');
    }
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    host.append(frame);

    let stopped = false;
    let activePlayer: Player | undefined;
    let ready = false;
    let pendingPlayOnReady = false;
    let playableArea = audioOnly ? true : false;
    startPausedRef.current = Boolean(initSel.startPaused);
    let attemptStart = !startPausedRef.current;
    const normalizeQueueVideos = (items: readonly YouTubeVideo[], isDefer: boolean): YouTubeVideo[] =>
      items.map((item) => {
        const fallback = displayVideosRef.current[item.id] ?? displayVideosRef.current[resolveOfficialYouTubeId(item.id)];
        const duration_ms = item.duration_ms && item.duration_ms > 0 ? item.duration_ms : fallback?.duration_ms;
        const artwork_url = item.artwork_url ?? fallback?.artwork_url;
        return {
          ...item,
          ...(duration_ms && duration_ms > 0 ? { duration_ms } : {}),
          ...(artwork_url !== undefined ? { artwork_url } : {}),
          ...(isDefer && !item.manual && item.fromCollection === undefined ? { fromCollection: true } : {}),
        };
      });
    const initialDefer = Boolean(initSel.deferAutoplay);
    const initialQueueVideos: YouTubeVideo[] = initSel.queue?.length
      ? normalizeQueueVideos(initSel.queue, initialDefer)
      : (initSel.id
          ? [{
              id: initSel.id,
              title: initSel.title,
              artist: initSel.artist,
              artwork_url: initSel.artwork_url,
              duration_ms: initSel.duration_ms,
              ...(initialDefer && initSel.fromCollection === undefined ? { fromCollection: true } : {}),
              ...(initSel.fromCollection !== undefined ? { fromCollection: initSel.fromCollection } : {}),
            }]
          : []);
    deferAutoplayRef.current = Boolean(initSel.deferAutoplay);
    collectionIdsRef.current = initSel.collectionIds ? [...initSel.collectionIds] : [];
    let loadedVideos: YouTubeVideo[] = initialQueueVideos;
    let loadedIds: string[] = loadedVideos.map((item) => item.id);
    const initialSlot = loadedIds.length && initSel.id
      ? Math.max(0, loadedIds.findIndex((id) => id === initSel.id || resolveOfficialYouTubeId(id) === safeStartId))
      : 0;
    currentSlotRef.current = initialSlot;
    lastEmittedQueueRef.current = loadedVideos;
    setIds(loadedIds);
    setIndex(initialSlot);
    setNotice('');
    let singleVideo = false;
    let aligned = false;
    let poll: number | undefined;
    let fastProgressPoll: number | undefined;
    let lastFastEmittedPos = -1;
    let lastFastEmittedDur = -1;
    let observer: IntersectionObserver | undefined;
    let blocked: EmbedBlock | null = null;
    let skipTimer: number | undefined;
    let consecutiveSkips = 0;
    let lastTransitionReason: 'initial' | 'user_action' | 'natural_end' | 'auto_recover' = 'initial';
    let isTransitioning = false;
    let lastManualLoadAt = 0;
    let lastManualLoadSeq = 0;
    let lastSyncedPausedKey = '';
    lastSeekAtRef.current = 0;
    lastSeekTargetRef.current = 0;
    lastNavDirectionRef.current = 'direct';
    const unavailableIds = unavailableIdsRef.current;

    const applyTargetVolume = (target: Player) => {
      const vol = volumeRef.current;
      if (vol === 0) target.mute?.();
      else {
        target.unMute?.();
        target.setVolume?.(Math.round(vol * 100));
      }
    };

    const finishTransition = () => {
      isTransitioning = false;
    };

    const mediaSlot = (target: Player) => {
      if (singleVideo) return 0;
      if (!listed) return currentSlotRef.current;
      return Math.max(0, target.getPlaylistIndex?.() || 0);
    };
    const isContinuousActive = () => canEnableContinuousRef.current && continuousRef.current && repeatRef.current === 'off';
    const canContinue = () => isContinuousActive()
      && Boolean(autoplayPoolRef.current?.some(({ id }) => !unavailableIds.has(id) && !unavailableIds.has(resolveOfficialYouTubeId(id))));

    const syncLoadedState = (nextVideos: YouTubeVideo[], nextSlot: number, emitPlayback = false) => {
      const clampedSlot = nextVideos.length > 0
        ? Math.max(0, Math.min(nextSlot, nextVideos.length - 1))
        : 0;
      const changed = nextVideos.length !== loadedVideos.length
        || clampedSlot !== currentSlotRef.current
        || nextVideos.some((v, idx) => (
          v.id !== loadedVideos[idx]?.id
          || v.manual !== loadedVideos[idx]?.manual
          || v.fromCollection !== loadedVideos[idx]?.fromCollection
        ));
      loadedVideos = nextVideos;
      loadedIds = loadedVideos.map((v) => v.id);
      currentSlotRef.current = clampedSlot;
      if (changed) {
        lastEmittedQueueRef.current = loadedVideos;
        setIds(loadedIds);
        setIndex(clampedSlot);
        setContinuedSongs((prev) => {
          const prevIds = new Set(prev.map((x) => x.id));
          const added = loadedVideos.filter((v) => !prevIds.has(v.id));
          return added.length > 0 ? [...prev, ...added] : prev;
        });
      }
      if (emitPlayback && changed) {
        const curVideo = loadedVideos[clampedSlot] ?? selectionRef.current;
        onPlaybackRef.current({
          video: curVideo,
          index: clampedSlot,
          count: loadedVideos.length || (selectionRef.current.id ? 1 : 0),
          queue: lastEmittedQueueRef.current,
          canContinue: canContinue(),
        });
      }
      return changed;
    };

    const ensureUpcomingSongs = (emitPlayback = true) => {
      if (listed || repeatRef.current !== 'off') return;
      const pool = autoplayPoolRef.current ?? [];
      if (deferAutoplayRef.current) {
        const remainingCollectionCount = loadedVideos
          .slice(currentSlotRef.current + 1)
          .filter((v) => v.fromCollection && !v.manual)
          .length;
        if (remainingCollectionCount > COLLECTION_AUTOPLAY_THRESHOLD) {
          const trimmed = fillSlidingWindowQueue(
            loadedVideos,
            currentSlotRef.current,
            pool,
            seenHistoryRef.current,
            unavailableIds,
            TARGET_UPCOMING,
            {
              continuous: false,
              repeat: repeatRef.current,
              maxHistory: MAX_HISTORY,
              maxSeenHistory: MAX_SEEN_HISTORY,
            }
          );
          seenHistoryRef.current = trimmed.seenHistory;
          syncLoadedState(trimmed.queue, trimmed.currentSlot, emitPlayback);
          return;
        }
        const currentPlayedIds = loadedIds.slice(0, currentSlotRef.current + 1);
        seenHistoryRef.current = appendSeenHistory(
          seenHistoryRef.current,
          [...collectionIdsRef.current, ...currentPlayedIds],
          MAX_SEEN_HISTORY
        );
        deferAutoplayRef.current = false;
        collectionIdsRef.current = [];
        const flushed = fillSlidingWindowQueue(
          loadedVideos,
          currentSlotRef.current,
          pool,
          seenHistoryRef.current,
          unavailableIds,
          TARGET_UPCOMING,
          {
            continuous: canEnableContinuousRef.current && continuousRef.current,
            repeat: repeatRef.current,
            maxHistory: MAX_HISTORY,
            maxSeenHistory: MAX_SEEN_HISTORY,
          }
        );
        seenHistoryRef.current = flushed.seenHistory;
        syncLoadedState(flushed.queue, flushed.currentSlot, true);
        return;
      }
      const result = fillSlidingWindowQueue(
        loadedVideos,
        currentSlotRef.current,
        pool,
        seenHistoryRef.current,
        unavailableIds,
        TARGET_UPCOMING,
        {
          continuous: canEnableContinuousRef.current && continuousRef.current,
          repeat: repeatRef.current,
          maxHistory: MAX_HISTORY,
          maxSeenHistory: MAX_SEEN_HISTORY,
        }
      );
      seenHistoryRef.current = result.seenHistory;
      syncLoadedState(result.queue, result.currentSlot, emitPlayback);
    };
    refillIfNeededRef.current = () => {
      const prevQueue = loadedVideos;
      ensureUpcomingSongs(true);
      if (loadedVideos === prevQueue) {
        onPlaybackRef.current({ canContinue: canContinue() });
      }
    };
    syncRepeatRef.current = () => {
      if (repeatRef.current === 'off') {
        refillIfNeededRef.current?.();
      } else {
        onPlaybackRef.current({ canContinue: canContinue() });
      }
    };
    trimOnContinuousOffRef.current = () => {
      cancelSkip();
      if (listed || deferAutoplayRef.current) {
        onPlaybackRef.current({ canContinue: canContinue() });
        return;
      }
      const slot = currentSlotRef.current;
      const trimmed = loadedVideos.filter((v, idx) => idx <= slot || v.manual === true || v.fromCollection === true);
      const changed = syncLoadedState(trimmed, slot, true);
      if (!changed) {
        onPlaybackRef.current({ canContinue: canContinue() });
      }
    };

    setEmbedBlock(null);

    const cancelSkip = () => {
      window.clearTimeout(skipTimer);
      if (blocked?.skip === 'pending') {
        blocked = { ...blocked, skip: 'idle' };
        setEmbedBlock(blocked);
      }
    };

    const clearBlock = () => {
      window.clearTimeout(skipTimer);
      if (!blocked) return;
      blocked = null;
      setEmbedBlock(null);
    };

    const alignStart = (target: Player, queue: string[]) => {
      if (aligned || !queue.length) return false;
      aligned = true;
      const curSel = selectionRef.current;
      const requested = curSel.playlist?.startIndex;
      const start = requested !== undefined && requested < queue.length && (!curSel.id || queue[requested] === curSel.id)
        ? requested : Math.max(0, queue.indexOf(curSel.id));
      if (start !== target.getPlaylistIndex() && playableArea && attemptStart) {
        attemptStart = false;
        target.playVideoAt(start);
        return true;
      }
      aligned = start === target.getPlaylistIndex();
      return false;
    };

    applyResolvedMetaRef.current = (lookup: Record<string, YouTubeVideo>) => {
      if (stopped || listed || !loadedVideos.length) return;
      let mutated = false;
      const nextLoaded = loadedVideos.map((item) => {
        if (!isPlaceholderYouTubeMeta(item.title, item.artist)) return item;
        const hit = lookup[item.id] ?? lookup[resolveOfficialYouTubeId(item.id)];
        if (hit && !isPlaceholderYouTubeMeta(hit.title, hit.artist)) {
          mutated = true;
          return {
            ...item,
            title: hit.title,
            artist: hit.artist ?? item.artist,
          };
        }
        return item;
      });
      if (!mutated) return;
      loadedVideos = nextLoaded;
      lastEmittedQueueRef.current = loadedVideos;
      const activeSlot = currentSlotRef.current;
      const activeVideo = loadedVideos[activeSlot];
      onPlaybackRef.current({
        ...(activeVideo ? { video: activeVideo } : {}),
        queue: lastEmittedQueueRef.current,
      });
    };

    const sync = (target: Player) => {
      if (stopped) return false;
      const curSel = selectionRef.current;
      const returned = listed ? target.getPlaylist?.() : undefined;
      if (listed && returned?.length && (returned.length !== loadedIds.length || returned.some((id, i) => id !== loadedIds[i]))) {
        singleVideo = false;
        loadedIds = returned.slice();
        loadedVideos = loadedIds.map((id) => displayVideosRef.current[id] ?? displayVideosRef.current[resolveOfficialYouTubeId(id)] ?? { id, title: 'YouTube Audio' });
        lastEmittedQueueRef.current = loadedVideos;
        setIds(loadedIds);
      } else if (!loadedIds.length) {
        singleVideo = !curSel.playlist && (!curSel.queue || curSel.queue.length <= 1);
        const fallbackVideos = curSel.playlist ? [{ ...curSel }] : (curSel.queue?.map((item) => ({ ...item })) ?? [{ ...curSel }]);
        loadedVideos = fallbackVideos;
        loadedIds = fallbackVideos.map((v) => v.id);
        lastEmittedQueueRef.current = loadedVideos;
        setIds(loadedIds);
      }
      if (listed && alignStart(target, loadedIds)) return false;
      const slot = listed ? mediaSlot(target) : currentSlotRef.current;
      currentSlotRef.current = slot;
      const playerStateCode = target.getPlayerState();
      const playing = playerStateCode === 1;
      if (blocked && (blocked.slot !== slot || blocked.videoId !== (loadedIds[slot] ?? curSel.id))) clearBlock();
      setIndex(slot);
      const currentSlotId = loadedIds[slot] ?? curSel.id;
      const normalizedSlotId = resolveOfficialYouTubeId(currentSlotId);
      let loadedVideo = !listed ? loadedVideos[slot] : undefined;
      const resolvedOrDisplayed = displayVideosRef.current[currentSlotId] ?? displayVideosRef.current[normalizedSlotId];

      if (!listed && loadedVideo && isPlaceholderYouTubeMeta(loadedVideo.title, loadedVideo.artist)) {
        if (resolvedOrDisplayed && !isPlaceholderYouTubeMeta(resolvedOrDisplayed.title, resolvedOrDisplayed.artist)) {
          loadedVideos = loadedVideos.map((v, idx) =>
            idx === slot ? { ...v, title: resolvedOrDisplayed.title, artist: resolvedOrDisplayed.artist ?? v.artist } : v,
          );
          lastEmittedQueueRef.current = loadedVideos;
          loadedVideo = loadedVideos[slot];
        } else {
          const vd = target.getVideoData?.();
          const vdTitle = typeof vd?.title === 'string' ? vd.title.trim() : '';
          const vdMatchesSlot = !vd?.video_id || resolveOfficialYouTubeId(vd.video_id) === normalizedSlotId;
          if (vdMatchesSlot && vdTitle && !isPlaceholderYouTubeMeta(vdTitle, vd?.author || 'YouTube')) {
            const cleanArtist = cleanYouTubeChannelAuthor(vd?.author);
            const cleanTitle = stripRedundantArtistPrefix(
              cleanMusicTitle(vdTitle) || vdTitle,
              cleanArtist,
            );
            loadedVideos = loadedVideos.map((v, idx) =>
              idx === slot ? { ...v, title: cleanTitle, artist: cleanArtist } : v,
            );
            lastEmittedQueueRef.current = loadedVideos;
            loadedVideo = loadedVideos[slot];
            setPlayerMetaFallback((prev) => {
              const prevEntry = prev[currentSlotId];
              if (prevEntry && prevEntry.title === cleanTitle && prevEntry.artist === cleanArtist) {
                return prev;
              }
              return { ...prev, [currentSlotId]: { id: currentSlotId, title: cleanTitle, artist: cleanArtist } };
            });
          }
        }
      }

      const currentVideo = (loadedVideo && !isPlaceholderYouTubeMeta(loadedVideo.title, loadedVideo.artist))
        ? loadedVideo
        : (resolvedOrDisplayed && !isPlaceholderYouTubeMeta(resolvedOrDisplayed.title, resolvedOrDisplayed.artist)
            ? resolvedOrDisplayed
            : (loadedVideo ?? resolvedOrDisplayed ?? curSel.queue?.[slot] ?? (slot === 0 ? curSel : { id: currentSlotId, title: 'YouTube Audio' })));
      const rawPosition = target.getCurrentTime() || 0;
      const seekGuardActive = lastSeekAtRef.current > 0 && (Date.now() - lastSeekAtRef.current) < 850;
      const stalePreLoadPos = lastManualLoadAt > 0
        && (Date.now() - lastManualLoadAt) < 1200
        && !seekGuardActive
        && target.getPlayerState() !== 1;
      const position = seekGuardActive ? lastSeekTargetRef.current : (stalePreLoadPos ? 0 : rawPosition);
      const duration = target.getDuration() || 0;
      if (!listed && duration > 0 && loadedVideos[slot] && !(loadedVideos[slot].duration_ms && loadedVideos[slot].duration_ms > 0)) {
        loadedVideos[slot] = { ...loadedVideos[slot], duration_ms: Math.round(duration * 1000) };
        lastEmittedQueueRef.current = loadedVideos;
      }
      lastFastEmittedPos = position;
      lastFastEmittedDur = duration;
      lastSyncedPausedKey = playerStateCode === 2 ? `${slot}:${Math.round(position * 10)}` : '';
      onPlaybackRef.current({
        video: currentVideo,
        playing, ready, loading: isTransitioning,
        index: slot, count: loadedIds.length || (curSel.id ? 1 : 0),
        canContinue: canContinue(),
        position, duration,
        volume: target.isMuted() ? 0 : target.getVolume() / 100,
        queue: lastEmittedQueueRef.current,
      });
      return true;
    };

    const playTargetSlot = (target: Player, slot: number) => {
      cancelSkip();
      lastSeekAtRef.current = 0;
      lastSeekTargetRef.current = 0;
      lastFastEmittedPos = -1;
      lastFastEmittedDur = -1;
      lastSyncedPausedKey = '';
      if (!playableArea) {
        frame.scrollIntoView({ block: 'nearest' });
        finishTransition();
        return;
      }
      if (slot < 0 || slot >= loadedIds.length) {
        finishTransition();
        return;
      }
      const reqSeq = ++playSeqRef.current;
      lastManualLoadSeq = reqSeq;
      lastManualLoadAt = Date.now();
      const rawId = loadedIds[slot];
      const videoId = resolveOfficialYouTubeId(rawId);
      applyTargetVolume(target);
      if (typeof target.loadVideoById === 'function') {
        target.loadVideoById(videoId);
      } else if (typeof target.playVideoAt === 'function') {
        target.playVideoAt(slot);
      } else if (typeof target.playVideo === 'function') {
        target.playVideo();
      }
      if (startPausedRef.current) {
        target.pauseVideo?.();
      }
      applyTargetVolume(target);
    };

    switchSelectionRef.current = (nextSel: YouTubeSelection) => {
      if (stopped || listed) return;
      cancelSkip();
      clearBlock();
      setNotice('');
      consecutiveSkips = 0;
      lastSyncedPausedKey = '';
      continuousRef.current = externalContinuousRef.current;
      setContinuous(externalContinuousRef.current);
      lastTransitionReason = 'user_action';
      lastNavDirectionRef.current = 'direct';
      startPausedRef.current = Boolean(nextSel.startPaused);
      attemptStart = !startPausedRef.current;
      frame.title = nextSel.title;

      const cleanTargetId = resolveOfficialYouTubeId(nextSel.id);
      if (nextSel.playRequestId !== undefined) {
        const nextDefer = Boolean(nextSel.deferAutoplay);
        deferAutoplayRef.current = nextDefer;
        collectionIdsRef.current = nextSel.collectionIds ? [...nextSel.collectionIds] : [];
        const nextVideos: YouTubeVideo[] = nextSel.queue?.length
          ? normalizeQueueVideos(nextSel.queue, nextDefer)
          : [{
              ...nextSel,
              id: cleanTargetId,
              ...(nextDefer && nextSel.fromCollection === undefined ? { fromCollection: true } : {}),
            }];
        const nextSlot = Math.max(
          0,
          nextVideos.findIndex((item) => item.id === nextSel.id || resolveOfficialYouTubeId(item.id) === cleanTargetId)
        );
        singleVideo = false;
        syncLoadedState(nextVideos, nextSlot, false);
        ensureUpcomingSongs(false);
      } else {
        const pool = autoplayPoolRef.current ?? [];
        const transitioned = transitionYouTubeQueue({
          currentQueue: loadedVideos,
          currentSlot: currentSlotRef.current,
          hasActiveSession: loadedVideos.length > 0,
          selection: nextSel,
          pool,
          seenHistory: seenHistoryRef.current,
          unavailableIds,
          continuous: canEnableContinuousRef.current && continuousRef.current,
          repeat: repeatRef.current,
          targetUpcoming: TARGET_UPCOMING,
          maxHistory: MAX_HISTORY,
          maxSeenHistory: MAX_SEEN_HISTORY,
          deferAutoplay: nextSel.deferAutoplay,
          collectionIds: nextSel.collectionIds,
        });
        seenHistoryRef.current = transitioned.seenHistory;
        deferAutoplayRef.current = Boolean(transitioned.deferAutoplayActive);
        collectionIdsRef.current = transitioned.deferAutoplayActive && nextSel.collectionIds
          ? [...nextSel.collectionIds]
          : [];
        singleVideo = false;
        syncLoadedState(transitioned.queue, transitioned.currentSlot, false);
      }

      const activeSlot = currentSlotRef.current;
      const activeVideo = loadedVideos[activeSlot] ?? nextSel;
      onPlaybackRef.current({
        video: activeVideo,
        index: activeSlot,
        count: loadedIds.length || 1,
        queue: lastEmittedQueueRef.current,
        canContinue: canContinue(),
        position: 0,
        error: null,
        errorCode: null,
        blockedUrl: null,
        loading: true,
      });

      if (activePlayer && ready) {
        playTargetSlot(activePlayer, activeSlot);
      } else {
        pendingPlayOnReady = true;
      }
    };

    const showEmbedBlock = (target: Player) => {
      const curSel = selectionRef.current;
      const reportedSlot = ready && !singleVideo && loadedIds.length
        ? (listed ? target.getPlaylistIndex?.() : currentSlotRef.current)
        : -1;
      const hasSlot = Number.isInteger(reportedSlot) && reportedSlot >= 0 && reportedSlot < loadedIds.length;
      if (listed && !hasSlot) {
        setNotice('YouTube chưa xác định được bài trong hàng đợi này. Bạn có thể mở danh sách trên YouTube.');
        return;
      }
      const slot = hasSlot ? (reportedSlot as number) : (listed ? 0 : currentSlotRef.current);
      const videoId = loadedIds[slot] ?? curSel.id;
      if (blocked?.slot === slot && blocked.videoId === videoId) return;
      clearBlock();

      if (videoId && canEnableContinuousRef.current) {
        unavailableIds.add(videoId);
        unavailableIds.add(resolveOfficialYouTubeId(videoId));
      }
      if (!listed) {
        ensureUpcomingSongs(true);
      }
      onPlaybackRef.current({ canContinue: canContinue() });
      const hasNextInBatch = hasSlot && slot + 1 < loadedIds.length;
      const hasNext = hasNextInBatch || canContinue();

      const isBackwardNav = lastNavDirectionRef.current === 'backward';
      const isManualAction = lastTransitionReason === 'user_action';
      const allowAutoSkip = !isBackwardNav && (!isManualAction || audioOnly) && (hasNextInBatch || Boolean(isContinuousActive()));
      const skip = (!hasNext || !allowAutoSkip) ? 'idle' : consecutiveSkips >= maxConsecutiveSkips ? 'limit'
        : (playableArea || audioOnly) && (audioOnly || document.visibilityState !== 'hidden') ? 'pending' : 'idle';
      const failure: EmbedBlock = { slot, videoId, hasNext, skip };
      blocked = failure;
      setEmbedBlock(failure);

      if (skip !== 'pending') return;

      skipTimer = window.setTimeout(() => {
        if (stopped || blocked !== failure) return;
        if (!playableArea || (!audioOnly && document.visibilityState === 'hidden')
          || target.getPlayerState() === 1 || loadedIds[slot] !== videoId) {
          cancelSkip();
          return;
        }
        consecutiveSkips += 1;
        lastTransitionReason = 'auto_recover';
        lastNavDirectionRef.current = 'forward';
        cancelSkip();
        if (!listed) {
          seenHistoryRef.current = appendSeenHistory(seenHistoryRef.current, [videoId], MAX_SEEN_HISTORY);
        }
        if (slot + 1 < loadedIds.length) {
          currentSlotRef.current = slot + 1;
          if (!listed) ensureUpcomingSongs(true);
          setIndex(currentSlotRef.current);
          playTargetSlot(target, currentSlotRef.current);
        } else if (!listed && canContinue()) {
          ensureUpcomingSongs(true);
          if (currentSlotRef.current + 1 < loadedIds.length) {
            currentSlotRef.current += 1;
            setIndex(currentSlotRef.current);
            playTargetSlot(target, currentSlotRef.current);
          }
        }
      }, skipDelayMs);
    };

    const startVisible = (target: Player) => {
      if (stopped || !ready || !attemptStart || !playableArea || (!audioOnly && document.visibilityState === 'hidden')) return;
      const curSel = selectionRef.current;
      if ((listed || (curSel.queue?.length ?? 0) > 1) && !loadedIds.length) return;
      attemptStart = false;
      target.playVideo();
    };
    const stopIfHidden = () => {
      if (audioOnly) return;
      if (document.visibilityState !== 'hidden') return;
      try { activePlayer?.pauseVideo(); } finally { onCloseRef.current(); }
    };
    if (!audioOnly) {
      document.addEventListener('visibilitychange', stopIfHidden);
    }
    const readyTimeout = window.setTimeout(() => {
      if (stopped) return;
      setNotice(manualPlay);
      onPlaybackRef.current({ loading: false });
    }, 10_000);
    const listTimeout = listed ? window.setTimeout(() => {
      if (stopped || loadedIds.length) return;
      if (selectionRef.current.id) {
        setNotice('YouTube chưa cung cấp hàng đợi này trong khung nhúng. Đang mở bài trong liên kết.');
        onPlaybackRef.current({ ready: false, loading: true });
        setUseSeed(true);
      } else {
        setNotice('YouTube chưa cung cấp danh sách này trong khung nhúng. Bạn có thể mở danh sách trên YouTube.');
      }
    }, 7_000) : undefined;

    void loadYouTubeApi().then((api) => {
      if (stopped) return;
      activePlayer = new api.Player(frame, {
        events: {
          onReady({ target }) {
            activePlayerRef.current = target;
            if (stopped) return;
            ready = true;
            window.clearTimeout(readyTimeout);
            applyTargetVolume(target);
            if (!listed) {
              ensureUpcomingSongs(false);
            }
            const playSlot = (slot: number) => playTargetSlot(target, slot);
            controls.current = {
              toggle: () => {
                cancelSkip();
                clearBlock();
                onPlaybackRef.current({ error: null, errorCode: null, blockedUrl: null });
                if (target.getPlayerState() === 1) {
                  target.pauseVideo?.();
                } else if (playableArea || typeof IntersectionObserver === 'undefined') {
                  startPausedRef.current = false;
                  target.playVideo?.();
                } else {
                  frame.scrollIntoView({ block: 'center' });
                }
              },
              play: () => {
                cancelSkip();
                clearBlock();
                startPausedRef.current = false;
                onPlaybackRef.current({ error: null, errorCode: null, blockedUrl: null });
                if (playableArea || typeof IntersectionObserver === 'undefined') {
                  target.playVideo?.();
                } else {
                  frame.scrollIntoView({ block: 'center' });
                }
              },
              next: () => {
                const curSel = selectionRef.current;
                lastTransitionReason = 'user_action';
                lastNavDirectionRef.current = 'forward';
                startPausedRef.current = false;
                consecutiveSkips = 0;
                cancelSkip();
                clearBlock();
                if (!listed) {
                  const prevId = loadedIds[currentSlotRef.current];
                  if (prevId) {
                    seenHistoryRef.current = appendSeenHistory(seenHistoryRef.current, [prevId], MAX_SEEN_HISTORY);
                  }
                  if (currentSlotRef.current + 1 >= loadedIds.length) {
                    ensureUpcomingSongs(false);
                  }
                }
                let nextSlot = currentSlotRef.current + 1;
                if (nextSlot >= loadedIds.length && repeatRef.current === 'all' && loadedIds.length > 0 && !canContinue()) {
                  nextSlot = 0;
                }
                if (nextSlot < loadedIds.length) {
                  currentSlotRef.current = nextSlot;
                  if (!listed) {
                    ensureUpcomingSongs(false);
                  }
                  const activeSlot = currentSlotRef.current;
                  setIndex(activeSlot);
                  const nextId = loadedIds[activeSlot];
                  const nextVideo = (!listed && loadedVideos[activeSlot])
                    ? loadedVideos[activeSlot]
                    : (nextId ? (displayVideosRef.current[nextId] ?? curSel.queue?.[activeSlot]) : undefined);
                  onPlaybackRef.current({
                    ...(nextVideo ? { video: nextVideo } : {}),
                    index: activeSlot,
                    count: loadedIds.length || 1,
                    queue: lastEmittedQueueRef.current,
                    canContinue: canContinue(),
                    position: 0,
                    error: null, errorCode: null, blockedUrl: null, loading: true
                  });
                  playSlot(activeSlot);
                } else {
                  cancelSkip();
                  finishTransition();
                }
              },
              previous: () => {
                const curSel = selectionRef.current;
                let prevSlot = currentSlotRef.current - 1;
                if (prevSlot < 0) {
                  if (repeatRef.current === 'all' && loadedIds.length > 0) {
                    prevSlot = loadedIds.length - 1;
                  } else {
                    return;
                  }
                }
                lastTransitionReason = 'user_action';
                lastNavDirectionRef.current = 'backward';
                startPausedRef.current = false;
                consecutiveSkips = 0;
                cancelSkip();
                clearBlock();
                currentSlotRef.current = prevSlot;
                setIndex(prevSlot);
                const prevId = loadedIds[prevSlot];
                const prevVideo = (!listed && loadedVideos[prevSlot])
                  ? loadedVideos[prevSlot]
                  : (prevId ? (displayVideosRef.current[prevId] ?? curSel.queue?.[prevSlot]) : undefined);
                onPlaybackRef.current({
                  ...(prevVideo ? { video: prevVideo } : {}),
                  index: prevSlot,
                  count: loadedIds.length || 1,
                  queue: lastEmittedQueueRef.current,
                  position: 0,
                  error: null, errorCode: null, blockedUrl: null, loading: true
                });
                playSlot(prevSlot);
              },
              seek: (seconds) => {
                cancelSkip();
                lastManualLoadAt = 0;
                lastSyncedPausedKey = '';
                const nextPos = Number.isFinite(seconds) ? Math.max(0, seconds) : 0;
                lastSeekAtRef.current = Date.now();
                lastSeekTargetRef.current = nextPos;
                lastFastEmittedPos = nextPos;
                onPlaybackRef.current({ position: nextPos });
                target.seekTo?.(nextPos, true);
              },
              replay: () => {
                cancelSkip();
                clearBlock();
                startPausedRef.current = false;
                lastManualLoadAt = 0;
                lastNavDirectionRef.current = 'direct';
                lastSeekAtRef.current = Date.now();
                lastSeekTargetRef.current = 0;
                lastFastEmittedPos = 0;
                onPlaybackRef.current({
                  position: 0,
                  playing: true,
                  loading: false,
                  error: null,
                  errorCode: null,
                  blockedUrl: null,
                });
                target.seekTo?.(0, true);
                target.playVideo?.();
              },
              volume: (value) => {
                const clamped = Math.max(0, Math.min(1, value));
                volumeRef.current = clamped;
                if (clamped === 0) {
                  target.mute?.();
                } else {
                  if (target.isMuted?.()) target.unMute?.();
                  target.setVolume?.(Math.round(clamped * 100));
                }
              },
              pause: () => { cancelSkip(); target.pauseVideo?.(); },
              playAt: (slot: number, opts?: { skipPlaybackCall?: boolean }) => {
                if (slot < 0 || slot >= loadedIds.length) return;
                const curSel = selectionRef.current;
                const prevSlot = currentSlotRef.current;
                if (!listed && slot > prevSlot) {
                  const skippedIds = loadedIds.slice(prevSlot, slot);
                  seenHistoryRef.current = appendSeenHistory(seenHistoryRef.current, skippedIds, MAX_SEEN_HISTORY);
                }
                currentSlotRef.current = slot;
                if (!listed && !opts?.skipPlaybackCall) {
                  ensureUpcomingSongs(false);
                }
                const activeSlot = currentSlotRef.current;
                setIndex(activeSlot);
                lastTransitionReason = opts?.skipPlaybackCall ? 'auto_recover' : 'user_action';
                lastNavDirectionRef.current = 'direct';
                if (!opts?.skipPlaybackCall) {
                  startPausedRef.current = false;
                  consecutiveSkips = 0;
                }
                cancelSkip();
                clearBlock();
                const targetId = loadedIds[activeSlot] ?? curSel.queue?.[activeSlot]?.id;
                const targetVideo = (!listed && loadedVideos[activeSlot])
                  ? loadedVideos[activeSlot]
                  : (targetId ? (displayVideosRef.current[targetId] ?? curSel.queue?.[activeSlot]) : undefined);
                onPlaybackRef.current({
                  ...(targetVideo ? { video: targetVideo } : {}),
                  index: activeSlot,
                  count: loadedIds.length || 1,
                  queue: lastEmittedQueueRef.current,
                  canContinue: canContinue(),
                  ...(!opts?.skipPlaybackCall ? { position: 0 } : {}),
                  error: null, errorCode: null, blockedUrl: null, loading: true
                });
                if (!opts?.skipPlaybackCall) {
                  playSlot(activeSlot);
                }
              },
              cancelSkip,
              syncQueue: (videos: YouTubeVideo[], opts?: { skipRefill?: boolean }) => {
                if (opts?.skipRefill) {
                  continuousRef.current = false;
                  deferAutoplayRef.current = false;
                  collectionIdsRef.current = [];
                }
                const prevById = new Map(loadedVideos.map((item) => [resolveOfficialYouTubeId(item.id), item]));
                const preservedVideos = videos.map((v) => {
                  const prevItem = prevById.get(resolveOfficialYouTubeId(v.id)) ?? displayVideosRef.current[v.id];
                  const duration_ms = v.duration_ms && v.duration_ms > 0 ? v.duration_ms : prevItem?.duration_ms;
                  const artwork_url = v.artwork_url ?? prevItem?.artwork_url;
                  return {
                    ...v,
                    ...(duration_ms && duration_ms > 0 ? { duration_ms } : {}),
                    ...(artwork_url !== undefined ? { artwork_url } : {}),
                  };
                });
                const newIds = preservedVideos.map((v) => v.id);
                const clampedSlot = newIds.length > 0
                  ? Math.max(0, Math.min(currentSlotRef.current, newIds.length - 1))
                  : 0;
                syncLoadedState(preservedVideos, clampedSlot, false);
                if (!listed && !opts?.skipRefill) {
                  ensureUpcomingSongs(false);
                }
                const activeSlot = currentSlotRef.current;
                const activeVideo = loadedVideos[activeSlot] ?? selectionRef.current;
                onPlaybackRef.current({
                  video: activeVideo,
                  queue: lastEmittedQueueRef.current,
                  count: loadedVideos.length,
                  index: activeSlot,
                  canContinue: canContinue(),
                });
              },
            };
            if (audioOnly) {
              playableArea = true;
            } else if (typeof IntersectionObserver === 'undefined') {
              setNotice(manualPlay);
            } else {
              observer = new IntersectionObserver(([entry]) => {
                if (stopped || !entry) return;
                playableArea = entry.intersectionRatio > 0.5;
                if (!playableArea) {
                  cancelSkip();
                  if (target.getPlayerState() === 1) target.pauseVideo();
                }
                if (playableArea) {
                  sync(target);
                  startVisible(target);
                }
              }, { threshold: [0.51] });
              observer.observe(frame);
            }
            if (pendingPlayOnReady) {
              pendingPlayOnReady = false;
              attemptStart = false;
              sync(target);
              playTargetSlot(target, currentSlotRef.current);
            } else {
              if (startPausedRef.current) {
                attemptStart = false;
                target.pauseVideo?.();
              }
              sync(target);
              startVisible(target);
            }
            poll = window.setInterval(() => {
              const curState = target.getPlayerState?.();
              if (curState === 2 && !attemptStart) {
                const slot = listed ? mediaSlot(target) : currentSlotRef.current;
                const rawPos = target.getCurrentTime?.() || 0;
                const seekGuard = lastSeekAtRef.current > 0 && (Date.now() - lastSeekAtRef.current) < 850;
                const checkPos = seekGuard ? lastSeekTargetRef.current : rawPos;
                const pausedKey = `${slot}:${Math.round(checkPos * 10)}`;
                if (lastSyncedPausedKey === pausedKey) {
                  return;
                }
              }
              sync(target);
              startVisible(target);
            }, 750);
            fastProgressPoll = window.setInterval(() => {
              if (!ready || stopped || target.getPlayerState?.() !== 1) return;
              const rawPosition = target.getCurrentTime?.() || 0;
              const seekGuardActive = lastSeekAtRef.current > 0 && (Date.now() - lastSeekAtRef.current) < 850;
              const position = seekGuardActive ? lastSeekTargetRef.current : rawPosition;
              const duration = target.getDuration?.() || 0;
              if (
                Math.abs(position - lastFastEmittedPos) >= 0.04
                || Math.abs(duration - lastFastEmittedDur) >= 0.5
              ) {
                lastFastEmittedPos = position;
                lastFastEmittedDur = duration;
                onPlaybackRef.current({ position, duration });
              }
            }, 120);
          },
          onStateChange({ target, data }) {
            if (!ready || stopped) return;
            if (data === 0 && !listed && lastManualLoadAt > 0 && lastManualLoadSeq === playSeqRef.current && (Date.now() - lastManualLoadAt) < 800) {
              // Guard against delayed ENDED event emitted for previous video right after manual loadVideoById
              return;
            }
            if (!sync(target)) return;
            if (data === 1) {
              applyTargetVolume(target);
              lastManualLoadAt = 0;
              finishTransition();
              lastTransitionReason = 'initial';
              lastNavDirectionRef.current = 'direct';
              consecutiveSkips = 0;
              clearBlock();
              if (startPausedRef.current) {
                startPausedRef.current = false;
                target.pauseVideo?.();
                onPlaybackRef.current({ error: null, errorCode: null, blockedUrl: null, loading: false, playing: false });
              } else {
                onPlaybackRef.current({ error: null, errorCode: null, blockedUrl: null, loading: false });
                if (!playableArea && observer) target.pauseVideo();
                else if (!useSeed) setNotice('');
              }
            } else if (data === 2) {
              finishTransition();
            }
            if (data === 0) {
              finishTransition();
              lastTransitionReason = 'natural_end';
              if (repeatRef.current === 'one') {
                cancelSkip();
                clearBlock();
                lastNavDirectionRef.current = 'direct';
                lastSeekAtRef.current = Date.now();
                lastSeekTargetRef.current = 0;
                onPlaybackRef.current({
                  position: 0,
                  playing: true,
                  loading: false,
                  error: null,
                  errorCode: null,
                  blockedUrl: null,
                });
                target.seekTo?.(0, true);
                target.playVideo?.();
                return;
              }
              lastNavDirectionRef.current = 'forward';
              if (onEndedRef.current) {
                onEndedRef.current();
                return;
              }
              if (!listed) {
                const curId = loadedIds[currentSlotRef.current];
                if (curId) {
                  seenHistoryRef.current = appendSeenHistory(seenHistoryRef.current, [curId], MAX_SEEN_HISTORY);
                }
                if (currentSlotRef.current + 1 >= loadedIds.length && canContinue()) {
                  ensureUpcomingSongs(true);
                }
                if (currentSlotRef.current + 1 < loadedIds.length) {
                  currentSlotRef.current += 1;
                  ensureUpcomingSongs(true);
                  setIndex(currentSlotRef.current);
                  playTargetSlot(target, currentSlotRef.current);
                } else if (repeatRef.current === 'all' && loadedIds.length > 0) {
                  currentSlotRef.current = 0;
                  setIndex(0);
                  const firstId = loadedIds[0];
                  const firstVideo = loadedVideos[0] ?? (firstId ? displayVideosRef.current[firstId] : undefined);
                  onPlaybackRef.current({
                    ...(firstVideo ? { video: firstVideo } : {}),
                    index: 0,
                    count: loadedIds.length,
                    queue: lastEmittedQueueRef.current,
                    canContinue: canContinue(),
                    position: 0,
                    error: null, errorCode: null, blockedUrl: null, loading: true,
                  });
                  playTargetSlot(target, 0);
                }
              }
            }
            startVisible(target);
          },
          onError({ target, data }) {
            if (stopped) return;
            attemptStart = false;
            window.clearTimeout(readyTimeout);
            finishTransition();
            if (ready && !sync(target)) return;
            if (!ready) onPlaybackRef.current({ loading: false, playing: false });

            const slot = loadedIds.length ? mediaSlot(target) : 0;
            const videoId = loadedIds[slot] ?? selectionRef.current.id;
            const isEmbedBlock = data === 101 || data === 150;
            const isOriginError = data === 153;
            const errorMsg = playbackError(data);
            const blockedUrl = (isEmbedBlock || isOriginError)
              ? (youtubeWatchUrl(videoId) || `https://www.youtube.com/watch?v=${videoId}`)
              : null;

            if (isEmbedBlock || (isOriginError && (audioOnly || canEnableContinuousRef.current))) {
              setNotice('');
              showEmbedBlock(target);
            } else {
              clearBlock();
              setNotice(errorMsg);
            }

            onPlaybackRef.current({
              playing: false,
              loading: false,
              error: consecutiveSkips >= maxConsecutiveSkips
                ? 'Đã dừng tự chuyển vì nhiều bài liên tiếp bị giới hạn.'
                : errorMsg,
              errorCode: data,
              blockedUrl,
            });
          },
          onAutoplayBlocked() {
            attemptStart = false;
            finishTransition();
            if (!stopped) {
              setNotice('Nhấn để phát tiếp.');
              onPlaybackRef.current({ loading: false, playing: false, error: 'Nhấn để phát tiếp.' });
            }
          },
        },
      });
      activePlayerRef.current = activePlayer;
    }).catch(() => {
      if (stopped) return;
      setNotice(manualPlay);
      onPlaybackRef.current({ loading: false });
    });

    return () => {
      stopped = true;
      applyResolvedMetaRef.current = undefined;
      switchSelectionRef.current = undefined;
      refillIfNeededRef.current = undefined;
      trimOnContinuousOffRef.current = undefined;
      syncRepeatRef.current = undefined;
      activePlayerRef.current = undefined;
      controls.current = null;
      window.clearTimeout(readyTimeout);
      window.clearTimeout(listTimeout);
      window.clearTimeout(skipTimer);
      window.clearInterval(poll);
      window.clearInterval(fastProgressPoll);
      observer?.disconnect();
      document.removeEventListener('visibilitychange', stopIfHidden);
      try { activePlayer?.destroy(); } finally { frame.remove(); }
    };
  }, [audioOnly, controls, hasWatchUrl, headingId, listed, listedPlaylistKey, useSeed]);

  const lastHandledMountKeyRef = useRef('');
  const lastHandledPlayKeyRef = useRef('');
  useEffect(() => {
    if (lastHandledMountKeyRef.current !== mountKey) {
      lastHandledMountKeyRef.current = mountKey;
      lastHandledPlayKeyRef.current = selectionPlayKey;
      return;
    }
    if (lastHandledPlayKeyRef.current === selectionPlayKey) return;
    lastHandledPlayKeyRef.current = selectionPlayKey;
    if (!listed) {
      switchSelectionRef.current?.(selection);
    }
  }, [listed, mountKey, selection, selectionPlayKey]);

  useEffect(() => {
    applyResolvedMetaRef.current?.(displayVideos);
  }, [displayVideos]);

  useEffect(() => {
    onPlaybackRef.current({ video: currentVideo });
  }, [currentVideo]);

  if (!watchUrl) return null;
  if (audioOnly) {
    return (
      <aside
        className="youtube-audio-engine"
        aria-hidden="true"
        style={{
          position: 'fixed',
          bottom: 0,
          left: 0,
          width: 200,
          height: 200,
          opacity: 0.001,
          pointerEvents: 'none',
          overflow: 'hidden',
          zIndex: -1,
        }}
      >
        <div ref={frameHost} style={{ width: '100%', height: '100%' }} />
      </aside>
    );
  }
  return (
    <section className="youtube-player" aria-labelledby={headingId}>
      <header className="youtube-player-header">
        <Video size={18} aria-hidden="true" className="youtube-player-icon" />
        <div>
          <h1 id={headingId}>{currentVideo.title}</h1>
          <p>{currentVideo.artist ? currentVideo.artist + ' · YouTube' : 'YouTube'}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Đóng trình phát YouTube">
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className={'youtube-player-layout' + (queueOpen ? ' with-queue' : '')}>
        <div className="youtube-player-main">
          {embedBlock && <section className="youtube-embed-fallback" aria-label="Tùy chọn phát video">
            <p role="status"><strong>Chủ video đã tắt quyền phát nhúng.</strong>{' '}
              {embedBlock.skip === 'pending' ? 'Đang chuyển sang bài kế tiếp…'
                : embedBlock.skip === 'limit' ? 'Đã dừng tự chuyển vì nhiều bài liên tiếp bị giới hạn.' : null}</p>
            <div>
              {blockedVideoUrl && <a href={blockedVideoUrl} onClick={() => controls.current?.cancelSkip()}
                target="_blank" rel="noopener noreferrer">Mở video trên YouTube <ArrowUpRight size={15} aria-hidden="true" /></a>}
              {embedBlock.hasNext && (embedBlock.slot + 1 < ids.length || (canEnableContinuous && continuous)) && <button type="button" onClick={() => controls.current?.next()}>
                <SkipForward size={15} aria-hidden="true" /> Bài tiếp theo
              </button>}
              {embedBlock.skip === 'pending' && <button type="button" onClick={() => controls.current?.cancelSkip()}>Ở lại bài này</button>}
              {visualizerUrl && <a href={visualizerUrl} onClick={() => controls.current?.cancelSkip()}
                target="_blank" rel="noopener noreferrer">Bản visualizer chính thức trên YouTube <ArrowUpRight size={15} aria-hidden="true" /></a>}
            </div>
          </section>}
          <div className="youtube-player-video" ref={frameHost} />
          <footer className="youtube-player-footer">
            <p role="status">{notice}</p>
            {(!embedBlock || selection.playlist) && <a href={sourceUrl ?? undefined} target="_blank" rel="noopener noreferrer">
              {selection.playlist ? 'Mở danh sách trên YouTube' : 'Mở trên YouTube'} <ArrowUpRight size={16} aria-hidden="true" />
            </a>}
          </footer>
        </div>
        {queueOpen && <aside id="youtube-queue" className="youtube-queue" aria-labelledby={headingId + '-queue'}>
          <header>
            <div>
              <h2 id={headingId + '-queue'}>Hàng đợi</h2>
              {selection.playlist ? <p>{useSeed ? 'Bài trong liên kết' : 'Thứ tự trong khung YouTube'}</p>
                : selection.queueName ? <p>{selection.queueName}</p>
                  : selection.queue && selection.queue.length > 1 ? <p>Thứ tự tuyển chọn của SW Music</p> : null}
            </div>
            <span>{ids.length ? (index + 1) + ' / ' + ids.length : 'YouTube'}</span>
          </header>
          {canEnableContinuous && (
            <button type="button" className="youtube-queue-continuous" aria-pressed={continuous}
              onClick={() => {
                const nextContinuous = !continuous;
                continuousRef.current = nextContinuous;
                setContinuous(nextContinuous);
                if (!nextContinuous) {
                  trimOnContinuousOffRef.current?.();
                } else {
                  refillIfNeededRef.current?.();
                }
              }}>
              Phát liên tục
            </button>
          )}
          {ids.length > 0 ? <ol start={page * pageSize + 1} className="youtube-queue-list">
            {visibleIds.map((id, pageIndex) => {
              const slot = page * pageSize + pageIndex;
              const video = displayVideos[id];
              return <li key={slot + ':' + id} className={slot === index ? 'is-current' : ''}>
                <span className="youtube-queue-position">{slot + 1}</span>
                <img src={'https://i.ytimg.com/vi/' + id + '/mqdefault.jpg'} alt="" loading="lazy"
                  onError={(event) => { event.currentTarget.hidden = true; }} />
                <button type="button" aria-current={slot === index ? 'true' : undefined} onClick={() => controls.current?.playAt(slot)}>
                  <strong title={video?.title}>{video?.title ?? 'Video ' + (slot + 1)}</strong>
                  <small>{slot === index ? (playing ? 'Đang phát' : 'Đang chọn') : video?.artist ?? 'YouTube'}</small>
                </button>
              </li>;
            })}
          </ol> : <p className="youtube-queue-empty">{listed
            ? notice || 'Đang lấy thứ tự phát từ YouTube…'
            : selection.playlist ? 'Bạn có thể xem hàng đợi gốc trên YouTube.' : 'Liên kết này mở một video.'}</p>}
          {ids.length > pageSize && <footer>
            <button type="button" disabled={page <= 0} onClick={() => setPageOverride({ index, page: page - 1 })}>Trang trước</button>
            <button type="button" disabled={(page + 1) * pageSize >= ids.length}
              onClick={() => setPageOverride({ index, page: page + 1 })}>Trang sau</button>
          </footer>}
        </aside>}
      </div>
    </section>
  );
}
