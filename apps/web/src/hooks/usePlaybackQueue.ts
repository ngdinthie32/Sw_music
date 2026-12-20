import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from 'react';
import type { EndReason, PlaybackContext, Track } from '@swmusic/contracts';
import type { AlbumDetailData } from '../components/AlbumDetailView';
import { buildSearchableCatalogTracks } from '../components/useUnifiedSearch';
import type { YouTubeControls, YouTubePlayback } from '../components/YouTubeEmbedPlayer';
import type { ToastInput } from '../components/YouTubePlaylistsPage';
import { albumTracksToAllPlayable, CURATED_ALBUMS } from '../data/curatedAlbums';
import { ALL_CURATED_SHELVES, ALL_HOT_TRACKS } from '../data/curatedTracks';
import { getOpenCatalogTrack, normalizeMusicQuery } from '../data/openCatalog';
import { youtubeCuratedSongPool } from '../data/youtubeDiscoveryCatalog';
import {
  audioRadioContext,
  audioRadioPool,
  buildComprehensiveRadioPool,
  extendAudioRadioQueue,
  licensedAudioContext,
  startAudioRadioQueue,
} from '../player/audioRadio';
import { player } from '../player/engine';
import { listLocalTracks, type LocalTrack } from '../player/localLibrary';
import { playlistItemToTrack, type UserPlaylist } from '../player/personalPlaylists';
import { saveInteractionSignal } from '../player/personalRecommender';
import { playbackProgressStore, useDiscretePlayerState } from '../player/playbackProgressStore';
import {
  appendQueue,
  appendToEndQueue,
  currentIndex,
  deleteFromQueue,
  editUpcoming,
  insertNextQueue,
  selectQueue,
  upcomingEntries,
  type QueueEntry,
  type QueueTrack,
} from '../player/playbackQueue';
import {
  nextQueueEntry,
  nextRepeatMode,
  previousQueueEntry,
  setQueueShuffle,
  type RepeatMode,
  type TransportQueue,
} from '../player/queueTransport';
import { doesTrackMatchPendingSeek, type PendingSeekLock } from '../player/shareLinks';
import {
  isInAppTrack,
  resolveOfficialYouTubeId,
  toYouTubeTrack,
  youtubeTrackSelection,
  type YouTubeSelection,
  type YouTubeVideo,
} from '../player/trackSources';
import {
  MAX_HISTORY,
  MAX_SEEN_HISTORY,
  shuffleYouTubeQueue,
  TARGET_UPCOMING,
  transitionYouTubeQueue,
} from '../player/youtubeAutoplay';
import { getPlaybackProfile, usePlaybackProfile } from '../config/playbackProfile';

export const queueSessionKey = 'swmusic.queue_session.v1';
export const lastPlaybackKey = 'swmusic.last_playback.v1';

const CURATED_JUNK_REGEX =
  /tuy[eể]n\s*t[aậ]p|li[eê]n\s*kh[uú]c|\b\d+\s*b[aà]i|top\s*\d+|\bkaraoke\b|beat\s*chu[aâ]n|mashup|nonstop/i;

export function readRecentPlayedForAccount(ownerId: string | null): Track[] {
  try {
    const accountKey = `swmusic.recently_played.${ownerId ?? 'guest'}`;
    const stored =
      localStorage.getItem(accountKey) ?? (!ownerId ? localStorage.getItem('swmusic.recently_played') : null);
    if (!stored) return [];
    const parsed = JSON.parse(stored) as Track[];
    return Array.isArray(parsed) ? parsed.filter((track) => track && typeof track.id === 'string') : [];
  } catch {
    return [];
  }
}

export function loadSavedQueue(): TransportQueue {
  try {
    const saved = localStorage.getItem(queueSessionKey);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed?.entries) && parsed.entries.length > 0) {
        return {
          entries: parsed.entries,
          currentId: parsed.currentId,
          shuffleOrder: parsed.shuffleOrder,
        };
      }
    }
  } catch {
    // Storage unavailable or disabled
  }
  return { entries: [] };
}

export const fullAutoplayPool: YouTubeVideo[] = (() => {
  const shelfTracks = ALL_CURATED_SHELVES.flatMap((s) => s.tracks);
  const albumTracks = CURATED_ALBUMS.flatMap((a) => albumTracksToAllPlayable(a.tracks ?? [], a.cover_url));
  const curatedPoolTracks = youtubeCuratedSongPool.map((v) =>
    toYouTubeTrack(v, (v.duration_ms ?? 210000) / 1000),
  );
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
        duration_ms: track.duration_ms,
      });
    }
  }
  return list;
})();

export const youtubeAutoplayPool = fullAutoplayPool;
export const licensedAudio = audioRadioPool([]);
const trackIdentity = (track: Track) => `${normalizeMusicQuery(track.title)}|${normalizeMusicQuery(track.artist)}`;

export type PlayTrackFn = (
  track: QueueTrack,
  context: PlaybackContext,
  reason?: EndReason,
  queue?: QueueTrack[],
) => void;

export interface UsePlaybackQueueOptions {
  userId: string | null;
  sessionLoading?: boolean;
  onRequirePlaybackAuth?: () => void;
  favorites: Track[];
  audibleVolume: number;
  youtubeControlsRef: MutableRefObject<YouTubeControls | null>;
  isJamListenerRef: MutableRefObject<boolean>;
  jamSyncDispatchingRef: MutableRefObject<boolean>;
  pendingSeekRef: MutableRefObject<PendingSeekLock | null>;
  showToast: (notice: ToastInput) => void;
  showToastRef: MutableRefObject<(notice: ToastInput) => void>;
}

export interface UsePlaybackQueueResult {
  playerState: ReturnType<typeof useDiscretePlayerState>;
  repeat: RepeatMode;
  youtubeShuffle: boolean;
  youtubeSelection: YouTubeSelection | null;
  setYoutubeSelection: Dispatch<SetStateAction<YouTubeSelection | null>>;
  youtubeSelectionRef: MutableRefObject<YouTubeSelection | null>;
  youtubePlayback: YouTubePlayback | null;
  setYoutubePlayback: Dispatch<SetStateAction<YouTubePlayback | null>>;
  youtubePlaybackRef: MutableRefObject<YouTubePlayback | null>;
  youtubeQueueStateRef: MutableRefObject<{ queue: YouTubeVideo[]; index: number }>;
  youtubeSeenHistoryRef: MutableRefObject<string[]>;
  youtubeUnavailableIdsRef: MutableRefObject<Set<string>>;
  queueState: TransportQueue;
  updateQueue: (update: (queue: TransportQueue) => TransportQueue) => void;
  recentPlayed: Track[];
  localTracks: LocalTrack[];
  localLibraryLoading: boolean;
  localLibraryError: string;
  replaceLocalTracks: (tracks: LocalTrack[]) => void;
  removeLibraryTrackFromQueue: (track: LocalTrack) => void;
  audioById: Map<string, QueueTrack>;
  libraryTracksList: QueueTrack[];
  radioPool: QueueTrack[];
  allSearchableTracks: Track[];
  resolveAudio: (track: Track) => QueueTrack | undefined;
  enrichTrackMeta: (track: Track) => Track;
  enrichedFavorites: Track[];
  activeTrack: Track | null;
  currentTrack: Track | null;
  activePlaying: boolean;
  activeSeek: (sec: number) => void;
  activeUpcoming: QueueEntry[];
  hasNext: boolean;
  hasPrevious: boolean;
  openYouTube: (selection: YouTubeSelection) => void;
  closeYouTube: () => void;
  updateYouTubePlayback: (patch: Partial<YouTubePlayback>) => void;
  insertManualYouTubeVideo: (manualVideo: YouTubeVideo, atFront: boolean) => boolean;
  playTrack: PlayTrackFn;
  playTrackRef: MutableRefObject<PlayTrackFn>;
  playNextInQueue: (track: Track, context?: PlaybackContext) => void;
  appendToEndOfQueue: (track: Track, context?: PlaybackContext) => void;
  appendToQueue: (track: QueueTrack, context?: PlaybackContext) => void;
  playRadio: () => void;
  playQueuedTrack: (id: string, reason?: EndReason) => void;
  removeQueuedTrack: (id: string) => void;
  reorderQueuedTrack: (fromIndex: number, toIndex: number) => void;
  handleQueuePlay: (id: string) => void;
  handleQueuePlayRecent: (track: Track) => void;
  toggleShuffle: () => void;
  handleCycleRepeat: () => void;
  handleNext: () => void;
  handlePrev: () => void;
  togglePlayback: () => void;
  handleYouTubeEnded: () => void;
  handleMvOutroAdvance: () => void;
  handlePlayAlbum: (album: AlbumDetailData, tracks: Track[]) => void;
  handlePlayAlbumTrack: (track: Track, context: PlaybackContext, tracks?: Track[], replaceQueue?: boolean) => void;
  handlePlayArtistTracks: (tracks: Track[], artistName: string, startIndex?: number, shuffleMode?: boolean) => void;
  handlePlayPlaylistTracks: (tracks: Track[], playlistName: string, startIndex?: number, replaceQueue?: boolean) => void;
  handleAddPlaylistToQueue: (targetPlaylist: UserPlaylist) => void;
}

export function usePlaybackQueue({
  userId,
  sessionLoading = false,
  onRequirePlaybackAuth,
  favorites,
  audibleVolume,
  youtubeControlsRef,
  isJamListenerRef,
  jamSyncDispatchingRef,
  pendingSeekRef,
  showToast,
  showToastRef,
}: UsePlaybackQueueOptions): UsePlaybackQueueResult {
  const playerState = useDiscretePlayerState();
  const currentOwnerId = userId ?? null;
  const playbackProfile = usePlaybackProfile();
  const requireGuestLock = playbackProfile.requireAuthForPlayback && !currentOwnerId;
  const requireGuestLockRef = useRef(requireGuestLock);
  requireGuestLockRef.current = requireGuestLock;
  const onRequirePlaybackAuthRef = useRef(onRequirePlaybackAuth);
  onRequirePlaybackAuthRef.current = onRequirePlaybackAuth;

  const ensurePlaybackAllowed = useCallback((): boolean => {
    if (!requireGuestLockRef.current) return true;
    showToastRef.current('Đăng nhập để nghe nhạc.');
    onRequirePlaybackAuthRef.current?.();
    return false;
  }, [showToastRef]);

  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const repeatRef = useRef<RepeatMode>(repeat);
  repeatRef.current = repeat;

  // Account-isolated recentPlayed state (prevents cross-account leaks on user?.id transition)
  const prevRecentOwnerRef = useRef<string | null>(currentOwnerId);
  const lastLoggedTrackRef = useRef<{ trackId: string; userId: string | null; sessionKey: string } | null>(null);
  const [recentPlayedState, setRecentPlayedState] = useState<{ ownerId: string | null; tracks: Track[] }>(() => ({
    ownerId: currentOwnerId,
    tracks: readRecentPlayedForAccount(currentOwnerId),
  }));
  const recentPlayed =
    recentPlayedState.ownerId === currentOwnerId
      ? recentPlayedState.tracks
      : readRecentPlayedForAccount(currentOwnerId);

  useEffect(() => {
    setRecentPlayedState({
      ownerId: currentOwnerId,
      tracks: readRecentPlayedForAccount(currentOwnerId),
    });
  }, [currentOwnerId]);

  // YouTube 50-track sliding queue & playback state
  const [youtubeSelection, setYoutubeSelection] = useState<YouTubeSelection | null>(null);
  const [youtubePlayback, setYoutubePlayback] = useState<YouTubePlayback | null>(null);
  const youtubeActiveRef = useRef<boolean>(false);
  const youtubeSeenHistoryRef = useRef<string[]>([]);
  const youtubeUnavailableIdsRef = useRef<Set<string>>(new Set());
  const youtubeQueueStateRef = useRef<{ queue: YouTubeVideo[]; index: number }>({ queue: [], index: 0 });
  const youtubePlayReqSeqRef = useRef<number>(0);
  const youtubeSelectionRef = useRef<YouTubeSelection | null>(null);
  youtubeSelectionRef.current = youtubeSelection;
  const youtubePlaybackRef = useRef<YouTubePlayback | null>(null);
  youtubePlaybackRef.current = youtubePlayback;
  const [youtubeShuffle, setYoutubeShuffle] = useState(false);
  const youtubeShuffleRef = useRef(false);
  youtubeShuffleRef.current = youtubeShuffle;
  const youtubeShuffleOrderRef = useRef<readonly string[] | undefined>(undefined);

  // Local library & native transport queue state
  const [localTracks, setLocalTracks] = useState<LocalTrack[]>([]);
  const [localLibraryLoading, setLocalLibraryLoading] = useState(true);
  const [localLibraryError, setLocalLibraryError] = useState('');

  const queueRef = useRef<TransportQueue>(loadSavedQueue());
  const [queueState, setQueueState] = useState(queueRef.current);
  const updateQueue = useCallback((update: (queue: TransportQueue) => TransportQueue) => {
    const nextQueue = update(queueRef.current);
    if (nextQueue === queueRef.current) return;
    queueRef.current = nextQueue;
    setQueueState(nextQueue);
  }, []);

  // Catalog pools & audio resolvers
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
    [localTracks, allCuratedSongs],
  );
  const nativePool = useMemo(() => [...licensedAudio, ...localTracks].filter(isInAppTrack), [localTracks]);
  const audioById = useMemo(
    () => new Map([...licensedAudio, ...localTracks].filter(isInAppTrack).map((track) => [track.id, track])),
    [localTracks],
  );
  const libraryTracksList = useMemo(() => [...audioById.values()], [audioById]);
  const localByIdentity = useMemo(
    () => new Map(radioPool.filter((track) => track.localFile).map((track) => [trackIdentity(track), track])),
    [radioPool],
  );

  const resolveAudio = useCallback(
    (track: Track) =>
      audioById.get(track.id)
      ?? getOpenCatalogTrack(track.id)
      ?? (track.provider === 'youtube' ? localByIdentity.get(trackIdentity(track)) : undefined)
      ?? (isInAppTrack(track)
      && !track.youtube_id
      && !track.id.startsWith('yt-')
      && !track.id.startsWith('local:')
      && typeof track.stream_url === 'string'
      && /^https:\/\//i.test(track.stream_url)
        ? track
        : undefined),
    [audioById, localByIdentity],
  );

  const allSearchableTracks: Track[] = useMemo(() => buildSearchableCatalogTracks(), []);

  const catalogMetaMaps = useMemo(() => {
    const byId = new Map<string, { duration_ms: number; artwork_url: string | null }>();
    const byYt = new Map<string, { duration_ms: number; artwork_url: string | null }>();
    for (const item of [...allSearchableTracks, ...licensedAudio]) {
      if (item.duration_ms > 0 || item.artwork_url) {
        byId.set(item.id, { duration_ms: item.duration_ms, artwork_url: item.artwork_url ?? null });
      }
      const rawYt =
        item.youtube_id
        || (item.id.startsWith('yt-') ? item.id.slice(3) : item.provider === 'youtube' ? item.id : '');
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

  const enrichTrackMeta = useCallback(
    (track: Track): Track => {
      const rawYt =
        track.youtube_id
        || (track.id.startsWith('yt-') ? track.id.slice(3) : track.provider === 'youtube' ? track.id : '')
        || youtubeTrackSelection(track)?.id
        || '';
      const normYt = rawYt ? resolveOfficialYouTubeId(rawYt) : '';
      const found =
        catalogMetaMaps.byId.get(track.id)
        ?? (normYt ? (catalogMetaMaps.byYt.get(normYt) ?? catalogMetaMaps.byId.get(`yt-${normYt}`)) : undefined);
      const nextDuration = track.duration_ms > 0 ? track.duration_ms : (found?.duration_ms ?? 0);
      const nextArtwork =
        track.artwork_url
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
    },
    [catalogMetaMaps],
  );

  const enrichedFavorites = useMemo(() => favorites.map(enrichTrackMeta), [enrichTrackMeta, favorites]);

  // YouTube queue synchronization & session management
  const syncYouTubeQueue = useCallback(
    (
      nextQueue: YouTubeVideo[],
      playbackPatch?: Partial<YouTubePlayback>,
      syncOpts?: { skipRefill?: boolean },
    ) => {
      youtubeQueueStateRef.current = {
        queue: nextQueue,
        index: youtubeQueueStateRef.current.index,
      };
      setYoutubeSelection((prev) => (prev ? { ...prev, queue: nextQueue } : prev));
      setYoutubePlayback((prev) => (prev ? { ...prev, queue: nextQueue, ...playbackPatch } : prev));
      youtubeControlsRef.current?.syncQueue?.(nextQueue, syncOpts);
    },
    [youtubeControlsRef],
  );

  const openYouTube = useCallback(
    (selection: YouTubeSelection) => {
      if (!ensurePlaybackAllowed()) return;
      if (isJamListenerRef.current && !jamSyncDispatchingRef.current) {
        showToastRef.current(
          'Bạn đang nghe chung trong phòng — hãy đề xuất bài hát cho chủ phòng hoặc rời phòng để nghe riêng.',
        );
        return;
      }
      if (
        pendingSeekRef.current
        && !doesTrackMatchPendingSeek(
          { id: selection.id, youtube_id: selection.id, provider: 'youtube' },
          pendingSeekRef.current,
        )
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
        ? youtubeQueueStateRef.current.queue.length
          ? youtubeQueueStateRef.current.queue
          : (curPlay?.queue ?? curSel?.queue ?? (curSel ? [curSel] : []))
        : [];
      const activeIndex = hasActiveQueueSession
        ? Math.max(
            0,
            Math.min(youtubeQueueStateRef.current.index ?? curPlay?.index ?? 0, Math.max(0, activeQueue.length - 1)),
          )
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
    },
    [audibleVolume, ensurePlaybackAllowed, isJamListenerRef, jamSyncDispatchingRef, pendingSeekRef, showToastRef],
  );

  const closeYouTube = useCallback(() => {
    youtubeActiveRef.current = false;
    youtubeControlsRef.current?.pause();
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
  }, [youtubeControlsRef]);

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
        curSel?.queueName
          && (curSel.deferAutoplay
            || curSel.fromCollection
            || curSel.collectionIds?.length
            || curSel.queue?.some((item) => item.fromCollection)),
      );
      if (hadCollection && curSel) {
        const activeQueue = patch.queue ?? youtubeQueueStateRef.current.queue;
        const activeIdx = typeof patch.index === 'number' ? patch.index : youtubeQueueStateRef.current.index;
        const slotVideo = activeQueue[activeIdx];
        const normId = resolveOfficialYouTubeId(patch.video.id);
        const inOriginalCollection = Boolean(
          curSel.collectionIds?.some((cid) => resolveOfficialYouTubeId(cid) === normId),
        );
        const isAutoplayOutOfCollection =
          (patch.video.fromCollection === false || slotVideo?.fromCollection === false)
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
        (patch.video !== undefined && patch.video !== prev.video)
        || (patch.playing !== undefined && patch.playing !== prev.playing)
        || (patch.ready !== undefined && patch.ready !== prev.ready)
        || (patch.loading !== undefined && patch.loading !== prev.loading)
        || (patch.volume !== undefined && patch.volume !== prev.volume)
        || (patch.count !== undefined && patch.count !== prev.count)
        || (patch.index !== undefined && patch.index !== prev.index)
        || (patch.canContinue !== undefined && patch.canContinue !== prev.canContinue)
        || (patch.error !== undefined && patch.error !== prev.error)
        || (patch.errorCode !== undefined && patch.errorCode !== prev.errorCode)
        || (patch.blockedUrl !== undefined && patch.blockedUrl !== prev.blockedUrl)
        || (patch.queue !== undefined && patch.queue !== prev.queue);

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

  const insertManualYouTubeVideo = useCallback(
    (manualVideo: YouTubeVideo, atFront: boolean): boolean => {
      const curSel = youtubeSelectionRef.current;
      if (!curSel) return false;
      const curPlay = youtubePlaybackRef.current;
      const curQueue = youtubeQueueStateRef.current.queue.length
        ? youtubeQueueStateRef.current.queue
        : (curPlay?.queue ?? curSel.queue ?? [curSel]);
      const curIdx = curPlay?.index ?? youtubeQueueStateRef.current.index ?? 0;
      const cleanTargetId = resolveOfficialYouTubeId(manualVideo.id);
      const sanitizedQueue = atFront
        ? curQueue.filter(
            (item, idx) =>
              idx <= curIdx || item.manual === true || resolveOfficialYouTubeId(item.id) !== cleanTargetId,
          )
        : curQueue;
      let insertIdx = curIdx + 1;
      if (!atFront) {
        while (insertIdx < sanitizedQueue.length && sanitizedQueue[insertIdx]?.manual) insertIdx++;
      }
      const nextQueue = [...sanitizedQueue.slice(0, insertIdx), manualVideo, ...sanitizedQueue.slice(insertIdx)];
      syncYouTubeQueue(nextQueue, { count: nextQueue.length });
      return true;
    },
    [syncYouTubeQueue],
  );

  // Persist native queue state to localStorage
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
            lyricLines: undefined,
          },
        })),
        currentId: queueState.currentId,
        shuffleOrder: queueState.shuffleOrder,
      };
      localStorage.setItem(queueSessionKey, JSON.stringify(serializable));
    } catch {}
  }, [queueState]);

  // Restore last played audio track on startup (skipped for Guests when requireAuthForPlayback is enabled)
  const restoredInitialPlaybackRef = useRef(false);
  useEffect(() => {
    if (restoredInitialPlaybackRef.current) return;
    const profile = getPlaybackProfile();
    if (profile.requireAuthForPlayback) {
      if (sessionLoading) return;
      restoredInitialPlaybackRef.current = true;
      if (!currentOwnerId) return;
    } else {
      restoredInitialPlaybackRef.current = true;
    }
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
  }, [currentOwnerId, playbackProfile.requireAuthForPlayback, playerState.track, sessionLoading, youtubeSelection]);

  // Bridge native HTMLAudioEngine progress to playbackProgressStore without 60fps App re-renders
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
            localStorage.setItem(
              lastPlaybackKey,
              JSON.stringify({
                track: {
                  ...snap.track,
                  localFile: undefined,
                  lyricLines: undefined,
                },
                position: snap.position,
                duration: snap.duration,
              }),
            );
          } catch {}
        }
      }
    };

    syncNativeProgress();
    return player.subscribe(syncNativeProgress);
  }, []);

  // Account-isolated recentPlayed logging effect
  useEffect(() => {
    const current: Track | null =
      youtubeSelection && youtubePlayback?.video && youtubePlayback.playing === true
        ? toYouTubeTrack(youtubePlayback.video, playbackProgressStore.getSnapshot().duration)
        : playerState.track && playerState.playing
          ? playerState.track
          : null;
    const sessionKey = current
      ? youtubeSelection
        ? `yt:${current.id}:${youtubeSelection.playRequestId ?? 0}`
        : `native:${current.id}:${queueState.currentId ?? ''}`
      : '';

    if (prevRecentOwnerRef.current !== currentOwnerId) {
      prevRecentOwnerRef.current = currentOwnerId;
      if (current) {
        lastLoggedTrackRef.current = { trackId: current.id, userId: currentOwnerId, sessionKey };
        return;
      }
      lastLoggedTrackRef.current = null;
    }

    if (!current) return;
    if (
      lastLoggedTrackRef.current?.trackId === current.id
      && lastLoggedTrackRef.current?.userId === currentOwnerId
      && lastLoggedTrackRef.current?.sessionKey === sessionKey
    ) {
      return;
    }
    lastLoggedTrackRef.current = { trackId: current.id, userId: currentOwnerId, sessionKey };

    setRecentPlayedState((prev) => {
      const baseTracks =
        prev.ownerId === currentOwnerId ? prev.tracks : readRecentPlayedForAccount(currentOwnerId);
      const filtered = baseTracks.filter((t) => t.id !== current.id);
      const updated = [current, ...filtered].slice(0, 30);
      try {
        const accountKey = `swmusic.recently_played.${currentOwnerId ?? 'guest'}`;
        localStorage.setItem(accountKey, JSON.stringify(updated));
      } catch {}
      return { ownerId: currentOwnerId, tracks: updated };
    });
  }, [
    currentOwnerId,
    playerState.playing,
    playerState.track?.id,
    queueState.currentId,
    youtubePlayback?.playing,
    youtubePlayback?.video?.id,
    youtubeSelection?.id,
    youtubeSelection?.playRequestId,
  ]);

  useEffect(() => {
    player.setTrackResolver((track) => resolveAudio(track) ?? null);
    return () => player.setTrackResolver(null);
  }, [resolveAudio]);

  useEffect(() => {
    let canceled = false;
    void listLocalTracks()
      .then((tracks) => {
        if (!canceled) {
          setLocalTracks(tracks);
          const restored = player.getSnapshot().track;
          if (restored && restored.id.startsWith('local:') && !restored.localFile) {
            const match = tracks.find((t) => t.id === restored.id);
            if (match?.localFile) {
              player.restoreTrack(
                {
                  ...restored,
                  localFile: match.localFile,
                  lyricLines: match.lyricLines ?? (restored as LocalTrack).lyricLines,
                },
                player.getSnapshot().position,
              );
            }
          }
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
                      lyricLines: match.lyricLines ?? entry.track.lyricLines,
                    },
                  };
                }
              }
              return entry;
            });
            return modified ? { ...current, entries: updatedEntries } : current;
          });
        }
      })
      .catch(() => {
        if (!canceled) setLocalLibraryError('Không mở được bộ nhớ thư viện của trình duyệt.');
      })
      .finally(() => {
        if (!canceled) setLocalLibraryLoading(false);
      });
    return () => {
      canceled = true;
    };
  }, [updateQueue]);

  // Native queue refill & transport helpers
  const refillNativeQueue = useCallback(
    (queue: TransportQueue) => {
      const sourceContext = queue.entries.find(({ manual }) => !manual)?.context.context_id;
      if (sourceContext === licensedAudioContext.context_id) {
        return extendAudioRadioQueue(queue, licensedAudio, licensedAudioContext);
      }
      if (sourceContext === audioRadioContext.context_id) {
        return extendAudioRadioQueue(queue, nativePool, audioRadioContext);
      }
      return extendAudioRadioQueue(queue, nativePool);
    },
    [nativePool],
  );

  const refillNativeOrFallback = useCallback(
    (queue: TransportQueue) => {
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
    },
    [nativePool, refillNativeQueue],
  );

  const fillQueue = useCallback(
    (queue: TransportQueue) => {
      if (repeat !== 'off') return queue;
      return refillNativeOrFallback(queue);
    },
    [refillNativeOrFallback, repeat],
  );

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
  }, [isJamListenerRef, jamSyncDispatchingRef, syncYouTubeQueue, updateQueue]);

  const handleCycleRepeat = useCallback(() => {
    if (isJamListenerRef.current && !jamSyncDispatchingRef.current) return;
    setRepeat((prev) => nextRepeatMode(prev));
  }, [isJamListenerRef, jamSyncDispatchingRef]);

  // Stable playTrackRef (never triggers downstream effect loops)
  const playTrackRef = useRef<PlayTrackFn>(() => {});
  playTrackRef.current = (
    track: QueueTrack,
    context: PlaybackContext,
    reason: EndReason = 'track_switched',
    queue?: QueueTrack[],
  ) => {
    if (!ensurePlaybackAllowed()) return;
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
    youtubeControlsRef.current?.pause();
    youtubeQueueStateRef.current = { queue: [], index: 0 };
    youtubeShuffleOrderRef.current = undefined;
    youtubeShuffleRef.current = false;
    setYoutubeShuffle(false);
    setYoutubeSelection(null);
    setYoutubePlayback(null);
    const audio = resolveAudio(track);
    if (!audio) return;
    const candidates = queue ?? (context.context_id === 'favorites' ? favorites : [track]);
    const source = candidates.map(resolveAudio).filter((candidate): candidate is QueueTrack => candidate !== undefined);
    updateQueue((current) =>
      setQueueShuffle(fillQueue(selectQueue(current, audio, context, source)), current.shuffleOrder !== undefined),
    );
    void player.load(audio, context, reason);
  };

  const playTrack = useCallback<PlayTrackFn>(
    (track, context, reason = 'track_switched', queue) => {
      playTrackRef.current(track, context, reason, queue);
    },
    [],
  );

  const playNextInQueue = useCallback(
    (track: Track, context: PlaybackContext = { context_type: 'queue' }) => {
      if (!ensurePlaybackAllowed()) return;
      if (isJamListenerRef.current) {
        showToast(
          'Bạn đang nghe chung trong phòng — hãy đề xuất bài hát cho chủ phòng hoặc rời phòng để nghe riêng.',
        );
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
        showToast('Không thể chèn nhạc CC BY 4.0 vào hàng đợi YouTube. Nhấn Phát để chuyển sang bài này.');
        return;
      }
      const audio = resolveAudio(track);
      const targetTrack = audio ?? track;
      updateQueue((current) => {
        const boundary = currentIndex(current) + 1;
        const dedupedEntries = current.entries.filter(
          (entry, idx) => idx < boundary || entry.manual || entry.track.id !== targetTrack.id,
        );
        const dedupedQueue =
          dedupedEntries.length === current.entries.length ? current : { ...current, entries: dedupedEntries };
        return insertNextQueue(dedupedQueue, targetTrack, context);
      });
      showToast(`Đã thêm “${track.title}” để phát tiếp theo.`);
    },
    [ensurePlaybackAllowed, insertManualYouTubeVideo, isJamListenerRef, openYouTube, resolveAudio, showToast, updateQueue],
  );

  const appendToEndOfQueue = useCallback(
    (track: Track, context: PlaybackContext = { context_type: 'queue' }) => {
      if (!ensurePlaybackAllowed()) return;
      if (isJamListenerRef.current) {
        showToast(
          'Bạn đang nghe chung trong phòng — hãy đề xuất bài hát cho chủ phòng hoặc rời phòng để nghe riêng.',
        );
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
        showToast('Không thể chèn nhạc CC BY 4.0 vào hàng đợi YouTube. Nhấn Phát để chuyển sang bài này.');
        return;
      }
      const audio = resolveAudio(track);
      const targetTrack = audio ?? track;
      updateQueue((current) => appendToEndQueue(current, targetTrack, context));
      showToast(`Đã thêm “${track.title}” vào cuối hàng đợi.`);
    },
    [ensurePlaybackAllowed, insertManualYouTubeVideo, isJamListenerRef, openYouTube, resolveAudio, showToast, updateQueue],
  );

  const appendToQueue = useCallback(
    (track: QueueTrack, context: PlaybackContext = { context_type: 'queue' }) => {
      if (!ensurePlaybackAllowed()) return;
      if (!isInAppTrack(track) && youtubeTrackSelection(track)) {
        appendToEndOfQueue(track, context);
        return;
      }
      if (youtubeSelectionRef.current) {
        showToast('Không thể chèn nhạc CC BY 4.0 vào hàng đợi YouTube. Nhấn Phát để chuyển sang bài này.');
        return;
      }
      const audio = resolveAudio(track);
      if (!audio) return;
      updateQueue((current) => appendQueue(current, audio, context));
      showToast(`Đã thêm “${track.title}” vào hàng đợi.`);
    },
    [appendToEndOfQueue, ensurePlaybackAllowed, resolveAudio, showToast, updateQueue],
  );

  const playRadio = useCallback(() => {
    if (!ensurePlaybackAllowed()) return;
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

    const candidates =
      fullAutoplayPool.length > 0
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
  }, [closeYouTube, ensurePlaybackAllowed, localTracks, openYouTube, radioPool, resolveAudio, updateQueue, youtubeSelection]);

  const removeLibraryTrackFromQueue = useCallback(
    (track: LocalTrack) => {
      updateQueue((current) => ({ ...current, ...deleteFromQueue(current, track.id) }));
      if (player.getSnapshot().track?.id === track.id) player.clear();
    },
    [updateQueue],
  );

  const replaceLocalTracks = useCallback((tracks: LocalTrack[]) => {
    setLocalTracks(tracks);
    setLocalLibraryError('');
  }, []);

  const playQueuedTrack = useCallback(
    (id: string, reason: EndReason = 'track_switched') => {
      if (!ensurePlaybackAllowed()) return;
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
        youtubeControlsRef.current?.pause();
        closeYouTube();
      }
      updateQueue((queue) => fillQueue({ ...queue, currentId: id }));
      void player.load(audio, target.context, reason);
    },
    [closeYouTube, ensurePlaybackAllowed, fillQueue, openYouTube, resolveAudio, updateQueue, youtubeControlsRef, youtubeSelection],
  );

  const advance = useCallback(
    (naturalEnd: boolean) => {
      const currentEntry = queueRef.current.entries.find((e) => e.id === queueRef.current.currentId);
      if (currentEntry) {
        const snap = player.getSnapshot();
        const posMs = snap.position * 1000;
        const durMs = currentEntry.track.duration_ms || snap.duration * 1000 || 180000;
        const ratio = durMs > 0 ? posMs / durMs : 0;
        let sigType: 'completed' | 'partial' | 'early_skip' = 'partial';
        if (naturalEnd || ratio >= 0.8) {
          sigType = 'completed';
        } else if (posMs < Math.min(15000, 0.2 * durMs)) {
          sigType = 'early_skip';
        }
        saveInteractionSignal(currentOwnerId ?? undefined, {
          trackId: currentEntry.track.id,
          artist: currentEntry.track.artist,
          type: sigType,
        });
      }

      if (queueRef.current.currentId && !upcomingEntries(queueRef.current).length) updateQueue(fillQueue);
      const target = nextQueueEntry(queueRef.current, repeat, naturalEnd);
      if (target) playQueuedTrack(target.id, naturalEnd ? 'track_switched' : 'user_next');
    },
    [currentOwnerId, fillQueue, playQueuedTrack, repeat, updateQueue],
  );

  const next = useCallback(() => advance(false), [advance]);
  const onEnded = useCallback(() => advance(true), [advance]);

  const handleYouTubeEnded = useCallback(() => {
    const curPlay = youtubePlaybackRef.current;
    const curSel = youtubeSelectionRef.current;
    const currentVideo = curPlay?.video;
    if (currentVideo) {
      saveInteractionSignal(currentOwnerId ?? undefined, {
        trackId: currentVideo.id,
        artist: currentVideo.artist || 'YouTube',
        type: 'completed',
      });
    }

    if (repeat === 'one') {
      youtubeControlsRef.current?.replay?.();
      return;
    }

    const curIdx = curPlay?.index ?? youtubeQueueStateRef.current.index ?? 0;
    const totalCount = curPlay?.count ?? curSel?.queue?.length ?? 0;

    if (curIdx + 1 < totalCount || (repeat === 'off' && Boolean(curPlay?.canContinue))) {
      youtubeControlsRef.current?.next();
      return;
    }
    if (repeat === 'all' && totalCount > 0) {
      youtubeControlsRef.current?.playAt(0);
      return;
    }
    setYoutubePlayback((prev) => (prev ? { ...prev, playing: false, loading: false, canContinue: false } : null));
  }, [currentOwnerId, repeat, youtubeControlsRef]);

  const prev = useCallback(() => {
    const target = previousQueueEntry(queueRef.current, repeat);
    if (target) playQueuedTrack(target.id, 'user_prev');
  }, [playQueuedTrack, repeat]);

  const handleNext = useCallback(() => {
    if (isJamListenerRef.current && !jamSyncDispatchingRef.current) return;
    pendingSeekRef.current = null;
    if (youtubeSelection) {
      if (!youtubeControlsRef.current) return;
      if (youtubePlayback?.video) {
        const { position: curTime, duration: dur } = playbackProgressStore.getSnapshot();
        const ratio = dur > 0 ? curTime / dur : 0;
        const sigType =
          ratio >= 0.8 ? 'completed' : dur <= 0 || curTime < Math.min(15, dur * 0.2) ? 'early_skip' : 'partial';
        saveInteractionSignal(currentOwnerId ?? undefined, {
          trackId: youtubePlayback.video.id,
          artist: youtubePlayback.video.artist || 'YouTube',
          type: sigType,
        });
      }
      youtubeControlsRef.current.next();
    } else {
      advance(false);
    }
  }, [
    advance,
    currentOwnerId,
    isJamListenerRef,
    jamSyncDispatchingRef,
    pendingSeekRef,
    youtubeControlsRef,
    youtubePlayback?.video,
    youtubeSelection,
  ]);

  const handlePrev = useCallback(() => {
    if (isJamListenerRef.current && !jamSyncDispatchingRef.current) return;
    pendingSeekRef.current = null;
    if (youtubeSelection) {
      if (!youtubeControlsRef.current) return;
      if (youtubePlayback?.video) {
        const { position: curTime, duration: dur } = playbackProgressStore.getSnapshot();
        const ratio = dur > 0 ? curTime / dur : 0;
        const sigType =
          ratio >= 0.8 ? 'completed' : dur <= 0 || curTime < Math.min(15, dur * 0.2) ? 'early_skip' : 'partial';
        saveInteractionSignal(currentOwnerId ?? undefined, {
          trackId: youtubePlayback.video.id,
          artist: youtubePlayback.video.artist || 'YouTube',
          type: sigType,
        });
      }
      youtubeControlsRef.current.previous();
    } else {
      prev();
    }
  }, [
    currentOwnerId,
    isJamListenerRef,
    jamSyncDispatchingRef,
    pendingSeekRef,
    prev,
    youtubeControlsRef,
    youtubePlayback?.video,
    youtubeSelection,
  ]);

  const togglePlayback = useCallback(() => {
    if (!ensurePlaybackAllowed()) return;
    if (isJamListenerRef.current && !jamSyncDispatchingRef.current) return;
    if (youtubeSelection) {
      youtubeControlsRef.current?.toggle();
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
  }, [
    ensurePlaybackAllowed,
    isJamListenerRef,
    jamSyncDispatchingRef,
    localLibraryLoading,
    next,
    playRadio,
    showToast,
    youtubeControlsRef,
    youtubeSelection,
  ]);

  useEffect(() => {
    if (youtubeSelection) return;
    player.setTransportHandlers(next, prev, togglePlayback, onEnded);
    return () => player.setTransportHandlers();
  }, [next, onEnded, prev, togglePlayback, youtubeSelection]);

  const handleMvOutroAdvance = useCallback(() => {
    if (isJamListenerRef.current && !jamSyncDispatchingRef.current) return;
    pendingSeekRef.current = null;
    const curPlay = youtubePlaybackRef.current;
    const curSel = youtubeSelectionRef.current;
    if (curPlay?.video) {
      saveInteractionSignal(currentOwnerId ?? undefined, {
        trackId: curPlay.video.id,
        artist: curPlay.video.artist || 'YouTube',
        type: 'completed',
      });
    }
    const curIdx = curPlay?.index ?? youtubeQueueStateRef.current.index ?? 0;
    const totalCount = curPlay?.count ?? curSel?.queue?.length ?? 0;
    if (curIdx + 1 < totalCount || (repeat === 'off' && Boolean(curPlay?.canContinue))) {
      youtubeControlsRef.current?.next();
      return;
    }
    if (repeat === 'all' && totalCount > 0) {
      youtubeControlsRef.current?.playAt(0);
      return;
    }
    setYoutubePlayback((prevState) =>
      prevState ? { ...prevState, playing: false, loading: false, canContinue: false } : null,
    );
  }, [currentOwnerId, isJamListenerRef, jamSyncDispatchingRef, pendingSeekRef, repeat, youtubeControlsRef]);

  // Active playback derived state
  const activeTrack: Track | null = useMemo(() => {
    if (youtubeSelection) {
      return youtubePlayback?.video
        ? toYouTubeTrack(
            youtubePlayback.video,
            youtubePlayback.video.duration_ms ? youtubePlayback.video.duration_ms / 1000 : undefined,
          )
        : toYouTubeTrack(
            { id: youtubeSelection.id, title: youtubeSelection.title, artist: youtubeSelection.artist },
            0,
          );
    }
    return playerState.track;
  }, [playerState.track, youtubePlayback?.video, youtubeSelection]);

  const activePlaying = youtubeSelection ? Boolean(youtubePlayback?.playing) : playerState.playing;

  useEffect(() => {
    playbackProgressStore.setInterpolating(activePlaying);
  }, [activePlaying]);
  useEffect(() => () => playbackProgressStore.setInterpolating(false), []);

  const activeSeek = useCallback(
    (sec: number) => {
      if (isJamListenerRef.current && !jamSyncDispatchingRef.current) return;
      if (youtubeSelectionRef.current) {
        youtubeControlsRef.current?.seek(sec);
      } else {
        player.seek(sec);
      }
    },
    [isJamListenerRef, jamSyncDispatchingRef, youtubeControlsRef],
  );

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
        const isGenericYtThumb =
          !video.artwork_url || /i\.ytimg\.com\/vi\/[^/]+\/(?:mq|hq)default\.jpg/i.test(video.artwork_url);
        const enriched = enrichTrackMeta(isGenericYtThumb ? { ...base, artwork_url: null } : base);
        const resolvedDuration =
          video.duration_ms && video.duration_ms > 0 ? video.duration_ms : enriched.duration_ms;
        const resolvedArtwork =
          (!isGenericYtThumb ? video.artwork_url : enriched.artwork_url)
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
  }, [enrichTrackMeta, upcomingQueue, youtubePlayback?.index, youtubePlayback?.queue, youtubeSelection]);

  const removeQueuedTrack = useCallback(
    (id: string) => {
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
    },
    [syncYouTubeQueue, updateQueue],
  );

  // Preserves 100% of Batch 7F cross-group manual & fromCollection synchronization
  const reorderQueuedTrack = useCallback(
    (fromIndex: number, toIndex: number) => {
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
        const targetIsManual = Boolean(targetEntry?.manual || targetEntry?.context?.context_id === 'play_next');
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
    },
    [syncYouTubeQueue, updateQueue],
  );

  const handleQueuePlay = useCallback(
    (id: string) => {
      if (isJamListenerRef.current) {
        showToast(
          'Bạn đang nghe chung trong phòng — hãy đề xuất bài hát cho chủ phòng hoặc rời phòng để nghe riêng.',
        );
        return;
      }
      if (youtubeSelection) {
        const remainingIndex = activeUpcoming.findIndex((item) => item.id === id);
        if (remainingIndex >= 0) {
          const currentIdx = youtubePlayback?.index ?? 0;
          const targetIdx = currentIdx + 1 + remainingIndex;
          youtubeControlsRef.current?.playAt(targetIdx);
          return;
        }
      }
      playQueuedTrack(id);
    },
    [
      activeUpcoming,
      isJamListenerRef,
      playQueuedTrack,
      showToast,
      youtubeControlsRef,
      youtubePlayback?.index,
      youtubeSelection,
    ],
  );

  const handleQueuePlayRecent = useCallback(
    (track: Track) => {
      if (isJamListenerRef.current) {
        showToastRef.current(
          'Bạn đang nghe chung trong phòng — hãy đề xuất bài hát cho chủ phòng hoặc rời phòng để nghe riêng.',
        );
        return;
      }
      if (track.provider === 'youtube') {
        const video: YouTubeVideo = {
          id: track.youtube_id || track.id,
          title: track.title,
          artist: track.artist,
          artwork_url: track.artwork_url,
          duration_ms: track.duration_ms,
        };
        openYouTube({ ...video, queue: [video] });
      } else {
        playTrack(track, { context_type: 'queue' });
      }
    },
    [isJamListenerRef, openYouTube, playTrack, showToastRef],
  );

  // Collection launchers (Album, Artist, Personal Playlist)
  const handlePlayAlbum = useCallback(
    (album: AlbumDetailData, tracks: Track[]) => {
      if (!tracks.length) return;
      if (!ensurePlaybackAllowed()) return;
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
        playTrack(
          first,
          { context_type: 'album_detail', context_id: album.release_id, rank: 1 },
          'track_switched',
          tracks,
        );
      }
      showToast(`Bắt đầu phát album “${album.release_title}”.`);
    },
    [ensurePlaybackAllowed, openYouTube, playTrack, showToast],
  );

  const handlePlayAlbumTrack = useCallback(
    (track: Track, context: PlaybackContext, tracks?: Track[], _replaceQueue = false) => {
      const isYt = track.provider === 'youtube' || Boolean(track.youtube_id);
      if (isYt) {
        const video = youtubeTrackSelection(track);
        if (video) {
          const allTracks = tracks ?? [track];
          const allAlbumVideos = allTracks
            .map((t) => youtubeTrackSelection(t))
            .filter((v): v is NonNullable<typeof v> => v !== null);
          const allAlbumVideoIds =
            allAlbumVideos.length > 0
              ? allAlbumVideos.map((v) => resolveOfficialYouTubeId(v.id))
              : [resolveOfficialYouTubeId(video.id)];
          const clickedIdx = allTracks.findIndex((t) => t.id === track.id || t.youtube_id === track.youtube_id);
          const remainingTracks = clickedIdx >= 0 ? allTracks.slice(clickedIdx) : allTracks;
          const queue = remainingTracks
            .map((t) => youtubeTrackSelection(t))
            .filter((v): v is NonNullable<typeof v> => v !== null)
            .map((v) => ({ ...v, fromCollection: true }));
          const albumName =
            (context.context_id
              ? CURATED_ALBUMS.find((a) => a.release_id === context.context_id)?.release_title
              : undefined) ?? track.album;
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
    },
    [openYouTube, playTrack],
  );

  const handlePlayArtistTracks = useCallback(
    (tracks: Track[], artistName: string, startIndex = 0, shuffleMode = false) => {
      if (!tracks.length) return;
      const ordered = [...tracks];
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
    },
    [openYouTube, playTrack, updateQueue],
  );

  const handlePlayPlaylistTracks = useCallback(
    (tracks: Track[], playlistName: string, startIndex = 0, replaceQueue = true) => {
      const clicked = tracks[startIndex] || tracks[0];
      if (!clicked) return;
      const videos = tracks
        .map((t) => youtubeTrackSelection(t))
        .filter((v): v is YouTubeVideo => v !== null)
        .map((v) => (replaceQueue ? { ...v, fromCollection: true } : v));
      const clickedVideo = youtubeTrackSelection(clicked);
      const startVideo = clickedVideo
        ? replaceQueue
          ? { ...clickedVideo, fromCollection: true }
          : clickedVideo
        : videos[0];
      if (startVideo) {
        const collectionIds = videos.map((v) => resolveOfficialYouTubeId(v.id));
        const ytStartIdx = videos.findIndex(
          (v) => resolveOfficialYouTubeId(v.id) === resolveOfficialYouTubeId(startVideo.id),
        );
        const queueSlice = replaceQueue && ytStartIdx >= 0 ? videos.slice(ytStartIdx) : videos;
        openYouTube({
          ...startVideo,
          queue: queueSlice.length ? queueSlice : [startVideo],
          queueName: playlistName,
          replaceQueue,
          ...(replaceQueue ? { deferAutoplay: true, collectionIds } : {}),
        });
      } else {
        playTrack(
          clicked,
          { context_type: 'playlist', context_id: playlistName, rank: startIndex + 1 },
          'track_switched',
          tracks,
        );
      }
    },
    [openYouTube, playTrack],
  );

  const handleAddPlaylistToQueue = useCallback(
    (targetPlaylist: UserPlaylist) => {
      if (!targetPlaylist.videos.length) return;
      if (!ensurePlaybackAllowed()) return;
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

      const nativeAudioTracks = tracks
        .map((t) => resolveAudio(t))
        .filter((t): t is QueueTrack => t !== undefined);
      if (player.getSnapshot().track && nativeAudioTracks.length > 0) {
        updateQueue((current) => {
          let nextQ = current;
          for (const audioTrack of nativeAudioTracks) {
            nextQ = appendToEndQueue(nextQ, audioTrack, {
              context_type: 'playlist',
              context_id: targetPlaylist.name,
            });
          }
          return nextQ;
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
          let nextQ = current;
          for (const audioTrack of nativeAudioTracks) {
            nextQ = appendToEndQueue(nextQ, audioTrack, {
              context_type: 'playlist',
              context_id: targetPlaylist.name,
            });
          }
          return nextQ;
        });
        showToast(`Đã thêm ${nativeAudioTracks.length} bài hát từ “${targetPlaylist.name}” vào hàng đợi.`);
      }
    },
    [ensurePlaybackAllowed, openYouTube, resolveAudio, showToast, syncYouTubeQueue, updateQueue],
  );

  const hasQueueUpcoming = Boolean(nextQueueEntry(queueState, repeat));
  const hasQueuePrevious = Boolean(previousQueueEntry(queueState, repeat));
  const hasNext = youtubeSelection
    ? youtubePlayback
      ? youtubePlayback.index + 1 < youtubePlayback.count
        || Boolean(youtubePlayback.canContinue)
        || (repeat === 'all' && youtubePlayback.count > 0)
      : true
    : hasQueueUpcoming || (repeat === 'off' && queueIndex >= 0 && radioPool.length > 0);
  const hasPrevious = youtubeSelection
    ? youtubePlayback
      ? youtubePlayback.index > 0 || (repeat === 'all' && youtubePlayback.count > 0)
      : false
    : hasQueuePrevious;

  return {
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
    playQueuedTrack,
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
  };
}
