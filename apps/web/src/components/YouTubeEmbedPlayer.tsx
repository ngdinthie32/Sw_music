import { useEffect, useId, useMemo, useRef, useState, type RefObject } from 'react';
import { ArrowUpRight, EyeOff, SkipForward, Video, X } from 'lucide-react';
import {
  youtubeWatchUrl,
  OFFICIAL_YOUTUBE_ID_MAP,
  resolveOfficialYouTubeId,
  type YouTubeSelection,
  type YouTubeVideo,
} from '../player/trackSources';
import { nextYouTubeSongs } from '../player/youtubeAutoplay';
import './youtube-player.css';

type Player = {
  playVideo(): void;
  pauseVideo(): void;
  destroy(): void;
  cuePlaylist(ids: string[], index: number): void;
  loadPlaylist(ids: string[], index: number, startSeconds: number): void;
  loadVideoById?(id: string, startSeconds?: number): void;
  getPlaylist(): string[] | undefined;
  getPlaylistIndex(): number;
  getPlayerState(): number;
  getCurrentTime(): number;
  getDuration(): number;
  getVolume(): number;
  isMuted(): boolean;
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

function loadYouTubeApi() {
  const browser: YouTubeWindow = window;
  if (browser.YT?.Player) return Promise.resolve(browser.YT);
  apiRequest ??= new Promise<YouTubeApi>((resolve, reject) => {
    const script = document.createElement('script');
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
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.addEventListener('error', fail, { once: true });
    document.head.append(script);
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
  next: () => void;
  previous: () => void;
  seek: (position: number) => void;
  volume: (volume: number) => void;
  pause: () => void;
  playAt: (index: number) => void;
  syncQueue?: (videos: YouTubeVideo[]) => void;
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
  onEnded,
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
  onEnded?: () => void;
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
  const [pageOverride, setPageOverride] = useState<{ index: number; page: number }>();
  const [resolved, setResolved] = useState<Record<string, YouTubeVideo | null>>({});
  const [continuedSongs, setContinuedSongs] = useState<YouTubeVideo[]>([]);
  const [continuous, setContinuous] = useState(externalContinuous);
  const continuousRef = useRef(externalContinuous);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;

  useEffect(() => {
    continuousRef.current = externalContinuous;
    setContinuous(externalContinuous);
  }, [externalContinuous]);

  useEffect(() => {
    const queueIds = selection.queue?.map((item) => item.id) ?? (selection.id ? [selection.id] : []);
    setIds(queueIds);
    const startIdx = queueIds.findIndex((id) => id === selection.id);
    const initialSlot = startIdx >= 0 ? startIdx : 0;
    setIndex(initialSlot);
    currentSlotRef.current = initialSlot;
    setNotice('');
    setEmbedBlock(null);
    setContinuedSongs([]);
  }, [selection.id, selection.playlist?.id]);

  const watchUrl = selection.playlist?.watchUrl ?? youtubeWatchUrl(selection.id);
  const listed = Boolean(selection.playlist) && !useSeed;
  const canEnableContinuous = !selection.playlist && Boolean(selection.queue?.length && autoplayPool?.length);
  const supplied = useMemo(() => Object.fromEntries([selection, ...(selection.queue ?? [])].map(video => [video.id, video])), [selection]);
  const displayVideos = useMemo(() => {
    const videos = { ...supplied };
    for (const song of continuedSongs) videos[song.id] ??= song;
    for (const [id, video] of Object.entries(resolved)) {
      if (video) videos[id] = supplied[id]?.customTitle ? { ...video, title: supplied[id].title } : video;
    }
    return videos;
  }, [continuedSongs, resolved, supplied]);
  const currentId = ids[index] ?? selection.id;
  const sourceUrl = selection.playlist?.watchUrl ?? youtubeWatchUrl(currentId) ?? watchUrl;
  const blockedVideoUrl = embedBlock && youtubeWatchUrl(embedBlock.videoId);
  const visualizerUrl = embedBlock && youtubeWatchUrl(officialVisualizerByVideoId[embedBlock.videoId]);
  const currentVideo = useMemo(() => {
    const activeId = ids[index] ?? selection.id;
    if (displayVideos[activeId]) {
      return displayVideos[activeId];
    }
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
    const candidates = [...waiting].filter((id) => youtubeWatchUrl(id) && !(id in resolved)
      && (!displayVideos[id] || !displayVideos[id].artist));
    if (!candidates.length) return;
    const request = new AbortController();
    void Promise.all(candidates.map(async (id) => {
      try {
        const response = await fetch('/api/youtube/resolve?q=' + encodeURIComponent(id), { signal: request.signal });
        if (response.ok) {
          const { track } = await response.json() as { track?: { title?: string; artist?: string } };
          if (track?.title) return [id, { id, title: track.title, artist: track.artist }] as const;
        }
      } catch { /* Queue stays available if metadata is unavailable. */ }
      return [id, null] as const;
    })).then((entries) => {
      if (!request.signal.aborted) setResolved((current) => ({ ...current, ...Object.fromEntries(entries) }));
    });
    return () => request.abort();
  }, [currentId, displayVideos, ids, page, resolved]);

  const onEndedRef = useRef(onEnded);
  useEffect(() => {
    onEndedRef.current = onEnded;
  });

  const displayVideosRef = useRef(displayVideos);
  displayVideosRef.current = displayVideos;

  useEffect(() => {
    if (!watchUrl || !frameHost.current) return;
    const host = frameHost.current;
    const frame = document.createElement('iframe');
    const safeStartId = resolveOfficialYouTubeId(selection.id);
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
    if (listed && selection.playlist) {
      url.searchParams.set('listType', 'playlist');
      url.searchParams.set('list', selection.playlist.id);
    }
    frame.id = headingId + '-frame';
    frame.title = selection.title;
    frame.src = url.href;
    frame.allow = audioOnly ? 'autoplay; encrypted-media' : 'autoplay; encrypted-media; fullscreen; web-share';
    frame.allowFullscreen = !audioOnly;
    if (audioOnly) {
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
    let playableArea = audioOnly ? true : false;
    let attemptStart = true;
    let loadedIds: string[] = selection.queue?.length
      ? selection.queue.map((item) => item.id)
      : (selection.id ? [selection.id] : []);
    const initialSlot = selection.queue?.length && selection.id
      ? Math.max(0, selection.queue.findIndex((item) => item.id === selection.id || resolveOfficialYouTubeId(item.id) === safeStartId))
      : 0;
    currentSlotRef.current = initialSlot;
    let singleVideo = false;
    let aligned = false;
    let poll: number | undefined;
    let observer: IntersectionObserver | undefined;
    let blocked: EmbedBlock | null = null;
    let skipTimer: number | undefined;
    const attemptedFallbackIds = new Set<string>();
    let consecutiveSkips = 0;
    let lastPlayingSlot = -1;
    let pendingIds: string[] | undefined;
    let pendingTimer: number | undefined;
    let listeningHistory: string[] = [];
    let lastTransitionReason: 'initial' | 'user_action' | 'natural_end' | 'auto_recover' = 'initial';
    let isTransitioning = false;
    let transitionWatchdog: number | undefined;
    let transitionSeq = 0;
    let transitionLockUntil = 0;
    let stablePlayTimer: number | undefined;
    const unavailableIds = new Set<string>();

    const beginTransition = () => {
      isTransitioning = true;
      transitionLockUntil = Date.now() + 350;
      return ++transitionSeq;
    };

    const finishTransition = () => {
      isTransitioning = false;
      transitionLockUntil = 0;
    };

    const mediaSlot = (target: Player) => singleVideo ? 0 : Math.max(0, target.getPlaylistIndex?.() || 0);
    const canContinue = () => canEnableContinuous && continuousRef.current
      && Boolean(autoplayPool?.some(({ id }) => !unavailableIds.has(id)));

    const refillQueue = (target: Player) => {
      if (pendingIds || (!audioOnly && (!playableArea || document.visibilityState === 'hidden')) || !canContinue() || !autoplayPool) return;
      const history = [...listeningHistory, ...loadedIds.slice(0, mediaSlot(target) + 1)];
      const songs = nextYouTubeSongs(autoplayPool, history, unavailableIds, 8);
      if (songs.length === 0) return;
      listeningHistory = history.slice(-Math.max(32, autoplayPool.length));
      lastPlayingSlot = -1;
      attemptStart = false;
      pendingIds = songs.map(({ id }) => id);
      setContinuedSongs(songs);
      setPageOverride(undefined);
      target.loadPlaylist(pendingIds, 0, 0);

      window.clearTimeout(pendingTimer);
      pendingTimer = window.setTimeout(() => {
        if (stopped) return;
        if (pendingIds) {
          const returned = target.getPlaylist?.();
          if (returned && returned.length > 0) {
            loadedIds = returned.slice();
          } else if (pendingIds) {
            loadedIds = pendingIds.slice();
          }
          pendingIds = undefined;
          setIds(loadedIds);
          sync(target);
          finishTransition();
        }
      }, 5000);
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

    const sync = (target: Player) => {
      if (stopped) return false;
      const curSel = selectionRef.current;
      const returned = target.getPlaylist?.();
      if (pendingIds) {
        const matchesExact = returned?.length === pendingIds.length && returned.every((id, i) => id === pendingIds?.[i]);
        if (matchesExact || (returned && returned.length > 0 && returned.length >= pendingIds.length)) {
          window.clearTimeout(pendingTimer);
          loadedIds = (returned && returned.length > 0 ? returned : pendingIds).slice();
          setIds(loadedIds);
          pendingIds = undefined;
        } else {
          return false;
        }
      }
      if (listed && returned?.length && (returned.length !== loadedIds.length || returned.some((id, i) => id !== loadedIds[i]))) {
        singleVideo = false;
        loadedIds = returned.slice();
        setIds(loadedIds);
      } else if (!loadedIds.length) {
        singleVideo = !curSel.playlist && (!curSel.queue || curSel.queue.length <= 1);
        loadedIds = curSel.playlist ? [curSel.id] : (curSel.queue?.map((item) => item.id) ?? [curSel.id]);
        setIds(loadedIds);
      }
      if (listed && alignStart(target, loadedIds)) return false;
      const reportedSlot = mediaSlot(target);
      const slot = (listed || lastTransitionReason !== 'user_action') ? reportedSlot : currentSlotRef.current;
      currentSlotRef.current = slot;
      const playing = target.getPlayerState() === 1;
      if (blocked && (blocked.slot !== slot || blocked.videoId !== (loadedIds[slot] ?? curSel.id))) clearBlock();
      setIndex(slot);
      const queueVideos = loadedIds.map((id) => displayVideosRef.current[id] ?? { id, title: 'YouTube Audio' });
      const currentSlotId = loadedIds[slot] ?? curSel.id;
      const currentVideo = displayVideosRef.current[currentSlotId] ?? curSel.queue?.[slot] ?? (slot === 0 ? curSel : { id: currentSlotId, title: 'YouTube Audio' });
      onPlayback({
        video: currentVideo,
        playing, ready, loading: isTransitioning,
        index: slot, count: loadedIds.length || (curSel.id ? 1 : 0),
        canContinue: canContinue(),
        position: target.getCurrentTime() || 0, duration: target.getDuration() || 0,
        volume: target.isMuted() ? 0 : target.getVolume() / 100,
        queue: queueVideos,
      });
      return true;
    };

    const playTargetSlot = (target: Player, slot: number) => {
      cancelSkip();
      if (!playableArea) {
        frame.scrollIntoView({ block: 'nearest' });
        finishTransition();
        return;
      }
      if (slot < 0 || slot >= loadedIds.length) {
        finishTransition();
        return;
      }
      const rawId = loadedIds[slot];
      const videoId = resolveOfficialYouTubeId(rawId);
      if (typeof target.loadVideoById === 'function') {
        target.loadVideoById(videoId);
      } else if (typeof target.playVideoAt === 'function') {
        target.playVideoAt(slot);
      } else if (typeof target.playVideo === 'function') {
        target.playVideo();
      }
    };

    const showEmbedBlock = (target: Player) => {
      const curSel = selectionRef.current;
      const reportedSlot = ready && !singleVideo && loadedIds.length ? target.getPlaylistIndex() : -1;
      const hasSlot = Number.isInteger(reportedSlot) && reportedSlot >= 0 && reportedSlot < loadedIds.length;
      if (listed && !hasSlot) {
        setNotice('YouTube chưa xác định được bài trong hàng đợi này. Bạn có thể mở danh sách trên YouTube.');
        return;
      }
      const slot = hasSlot ? reportedSlot : 0;
      const videoId = loadedIds[slot] ?? curSel.id;
      if (blocked?.slot === slot && blocked.videoId === videoId) return;
      clearBlock();

      if (videoId && canEnableContinuous) unavailableIds.add(videoId);
      onPlayback({ canContinue: canContinue() });
      const hasNextInBatch = hasSlot && slot + 1 < loadedIds.length;
      const hasNext = hasNextInBatch || canContinue();

      const isManualAction = lastTransitionReason === 'user_action';
      const allowAutoSkip = (!isManualAction || audioOnly) && (hasNextInBatch || Boolean(canEnableContinuous && continuousRef.current));
      const skip = (!hasNext || !allowAutoSkip) ? 'idle' : consecutiveSkips >= maxConsecutiveSkips ? 'limit'
        : (playableArea || audioOnly) && document.visibilityState !== 'hidden' ? 'pending' : 'idle';
      const failure: EmbedBlock = { slot, videoId, hasNext, skip };
      blocked = failure;
      setEmbedBlock(failure);

      if (skip !== 'pending') return;

      skipTimer = window.setTimeout(() => {
        if (stopped || blocked !== failure) return;
        if (!playableArea || document.visibilityState === 'hidden'
          || target.getPlayerState() === 1 || loadedIds[slot] !== videoId) {
          cancelSkip();
          return;
        }
        consecutiveSkips += 1;
        lastTransitionReason = 'auto_recover';
        cancelSkip();
        if (hasNextInBatch) {
          const nextSlot = slot + 1;
          currentSlotRef.current = nextSlot;
          setIndex(nextSlot);
          playTargetSlot(target, nextSlot);
        } else refillQueue(target);
      }, skipDelayMs);
    };

    const startVisible = (target: Player) => {
      if (stopped || !ready || !attemptStart || !playableArea || document.visibilityState === 'hidden') return;
      const curSel = selectionRef.current;
      if ((listed || (curSel.queue?.length ?? 0) > 1) && !loadedIds.length) return;
      attemptStart = false;
      target.playVideo();
    };
    const stopIfHidden = () => {
      if (audioOnly) return;
      if (document.visibilityState !== 'hidden') return;
      try { activePlayer?.pauseVideo(); } finally { onClose(); }
    };
    document.addEventListener('visibilitychange', stopIfHidden);
    const readyTimeout = window.setTimeout(() => {
      if (stopped) return;
      setNotice(manualPlay);
      onPlayback({ loading: false });
    }, 10_000);
    const listTimeout = listed ? window.setTimeout(() => {
      if (stopped || loadedIds.length) return;
      if (selection.id) {
        setNotice('YouTube chưa cung cấp hàng đợi này trong khung nhúng. Đang mở bài trong liên kết.');
        onPlayback({ ready: false, loading: true });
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
            if (stopped) return;
            ready = true;
            window.clearTimeout(readyTimeout);
            if (selection.queue && selection.queue.length > 0 && !listed) {
              const queue = selection.queue.map((video) => resolveOfficialYouTubeId(video.id));
              const targetIdx = queue.indexOf(safeStartId);
              const validIdx = targetIdx >= 0 ? targetIdx : 0;
              target.cuePlaylist(queue, validIdx);
            }
            const playSlot = (slot: number) => playTargetSlot(target, slot);
            controls.current = {
              toggle: () => {
                cancelSkip();
                clearBlock();
                onPlayback({ error: null, errorCode: null, blockedUrl: null });
                if (target.getPlayerState() === 1) target.pauseVideo();
                else if (playableArea || typeof IntersectionObserver === 'undefined') target.playVideo();
                else frame.scrollIntoView({ block: 'center' });
              },
              next: () => {
                const curSel = selectionRef.current;
                lastTransitionReason = 'user_action';
                consecutiveSkips = 0;
                cancelSkip();
                clearBlock();
                const nextSlot = currentSlotRef.current + 1;
                if (nextSlot < loadedIds.length) {
                  currentSlotRef.current = nextSlot;
                  setIndex(nextSlot);
                  const nextId = loadedIds[nextSlot];
                  const nextVideo = nextId ? (displayVideosRef.current[nextId] ?? curSel.queue?.[nextSlot]) : undefined;
                  onPlayback({
                    ...(nextVideo ? { video: nextVideo } : {}),
                    index: nextSlot,
                    error: null, errorCode: null, blockedUrl: null, loading: true
                  });
                  playSlot(nextSlot);
                } else {
                  cancelSkip();
                  if (canContinue()) refillQueue(target);
                  else finishTransition();
                }
              },
              previous: () => {
                const curSel = selectionRef.current;
                const prevSlot = currentSlotRef.current - 1;
                if (prevSlot < 0) return;
                lastTransitionReason = 'user_action';
                consecutiveSkips = 0;
                cancelSkip();
                clearBlock();
                currentSlotRef.current = prevSlot;
                setIndex(prevSlot);
                const prevId = loadedIds[prevSlot];
                const prevVideo = prevId ? (displayVideosRef.current[prevId] ?? curSel.queue?.[prevSlot]) : undefined;
                onPlayback({
                  ...(prevVideo ? { video: prevVideo } : {}),
                  index: prevSlot,
                  error: null, errorCode: null, blockedUrl: null, loading: true
                });
                playSlot(prevSlot);
              },
              seek: (seconds) => { cancelSkip(); target.seekTo(seconds, true); },
              volume: (value) => {
                if (value > 0 && target.isMuted()) target.unMute();
                const pct = Math.max(0, Math.min(100, Math.round(value * 100)));
                target.setVolume(pct);
                try {
                  localStorage.setItem('swmusic_youtube_volume', String(pct));
                } catch { }
              },
              pause: () => { cancelSkip(); target.pauseVideo(); },
              playAt: (slot: number) => {
                if (slot < 0 || slot >= loadedIds.length) return;
                const curSel = selectionRef.current;
                currentSlotRef.current = slot;
                setIndex(slot);
                lastTransitionReason = 'user_action';
                consecutiveSkips = 0;
                cancelSkip();
                clearBlock();
                const targetId = loadedIds[slot] ?? curSel.queue?.[slot]?.id;
                const targetVideo = targetId ? (displayVideosRef.current[targetId] ?? curSel.queue?.[slot]) : undefined;
                onPlayback({
                  ...(targetVideo ? { video: targetVideo } : {}),
                  index: slot,
                  error: null, errorCode: null, blockedUrl: null, loading: true
                });
                playSlot(slot);
              },
              cancelSkip,
              syncQueue: (videos: YouTubeVideo[]) => {
                const newIds = videos.map((v) => v.id);
                loadedIds = newIds;
                setIds(newIds);
                if (currentSlotRef.current >= newIds.length) {
                  currentSlotRef.current = Math.max(0, newIds.length - 1);
                  setIndex(currentSlotRef.current);
                }
                onPlayback({
                  queue: videos,
                  count: videos.length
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
            sync(target);
            poll = window.setInterval(() => {
              sync(target);
              startVisible(target);
            }, 750);
          },
          onStateChange({ target, data }) {
            if (!ready || stopped) return;
            if (!sync(target)) return;
            if (data === 1) {
              finishTransition();
              lastPlayingSlot = mediaSlot(target);
              lastTransitionReason = 'initial';
              consecutiveSkips = 0;
              clearBlock();
              onPlayback({ error: null, errorCode: null, blockedUrl: null, loading: false });
              if (!playableArea && observer) target.pauseVideo();
              else if (!useSeed) setNotice('');
            } else if (data === 2) {
              finishTransition();
              window.clearTimeout(stablePlayTimer);
            }
            if (data === 0) {
              finishTransition();
              window.clearTimeout(stablePlayTimer);
              lastTransitionReason = 'natural_end';
              if (onEndedRef.current) {
                onEndedRef.current();
                return;
              }
              if (lastPlayingSlot >= 0 && lastPlayingSlot === loadedIds.length - 1
                && mediaSlot(target) === lastPlayingSlot) {
                lastPlayingSlot = -1;
                refillQueue(target);
              }
            }
            startVisible(target);
          },
          onError({ target, data }) {
            if (stopped) return;
            attemptStart = false;
            window.clearTimeout(readyTimeout);
            window.clearTimeout(stablePlayTimer);
            finishTransition();
            if (ready && !sync(target)) return;
            if (!ready) onPlayback({ loading: false, playing: false });

            const slot = loadedIds.length ? mediaSlot(target) : 0;
            const videoId = loadedIds[slot] ?? selectionRef.current.id;
            const isEmbedBlock = data === 101 || data === 150;
            const isOriginError = data === 153;
            const errorMsg = playbackError(data);
            const blockedUrl = (isEmbedBlock || isOriginError)
              ? (youtubeWatchUrl(videoId) || `https://www.youtube.com/watch?v=${videoId}`)
              : null;

            if (data === 101 || data === 150) {
              setNotice('');
              showEmbedBlock(target);
            } else {
              clearBlock();
              setNotice(errorMsg);
            }

            onPlayback({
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
              onPlayback({ loading: false, playing: false, error: 'Nhấn để phát tiếp.' });
            }
          },
        },
      });
    }).catch(() => {
      if (stopped) return;
      setNotice(manualPlay);
      onPlayback({ loading: false });
    });

    return () => {
      stopped = true;
      controls.current = null;
      window.clearTimeout(readyTimeout);
      window.clearTimeout(listTimeout);
      window.clearTimeout(skipTimer);
      window.clearTimeout(pendingTimer);
      window.clearTimeout(transitionWatchdog);
      window.clearTimeout(stablePlayTimer);
      window.clearInterval(poll);
      observer?.disconnect();
      document.removeEventListener('visibilitychange', stopIfHidden);
      try { activePlayer?.destroy(); } finally { frame.remove(); }
    };
  }, [audioOnly, autoplayPool, canEnableContinuous, controls, headingId, listed, onClose, onPlayback, selection.id, selection.playlist?.id, useSeed, watchUrl]);

  useEffect(() => {
    onPlayback({ video: currentVideo });
  }, [currentVideo, onPlayback]);

  if (!watchUrl) return null;
  if (audioOnly) {
    return (
      <aside
        className="youtube-audio-engine"
        aria-hidden="true"
        style={{
          position: 'fixed',
          top: -9999,
          left: -9999,
          width: 1,
          height: 1,
          opacity: 0,
          pointerEvents: 'none',
          overflow: 'hidden',
        }}
      >
        <div ref={frameHost} />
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
                continuousRef.current = !continuous;
                setContinuous(!continuous);
                if (continuous) {
                  controls.current?.cancelSkip();
                  onPlayback({ canContinue: false });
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
