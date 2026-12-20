import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from 'react';
import type { NavigateFunction } from 'react-router-dom';
import type { Track } from '@swmusic/contracts';
import type { YouTubeControls, YouTubePlayback } from '../components/YouTubeEmbedPlayer';
import type { ToastInput } from '../components/YouTubePlaylistsPage';
import { player } from '../player/engine';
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
} from '../player/jamClient';
import { playbackProgressStore } from '../player/playbackProgressStore';
import { currentIndex, insertNextQueue, type QueueEntry, type QueueTrack } from '../player/playbackQueue';
import type { TransportQueue } from '../player/queueTransport';
import { createPendingSeekLock, type PendingSeekLock } from '../player/shareLinks';
import {
  cleanMusicTitle,
  isInAppTrack,
  youtubeTrackSelection,
  type YouTubeSelection,
  type YouTubeVideo,
} from '../player/trackSources';
import type { PlayTrackFn } from './usePlaybackQueue';
import { checkMobileViewport, type DesktopPanelId, type MobileSheetId } from './useSidebarLayout';
import { usePlaybackProfile } from '../config/playbackProfile';

export interface UseLiveJamSessionOptions {
  user: { id: string; displayName: string; email: string } | null;
  sessionLoading?: boolean;
  onRequireAuth?: () => void;
  activeTrack: Track | null;
  activePlaying: boolean;
  activeSeek: (sec: number) => void;
  activeUpcoming: QueueEntry[];
  playerState: { track: Track | null; playing: boolean; phase: string };
  youtubeSelection: YouTubeSelection | null;
  youtubeSelectionRef: MutableRefObject<YouTubeSelection | null>;
  youtubePlayback: YouTubePlayback | null;
  youtubePlaybackRef: MutableRefObject<YouTubePlayback | null>;
  youtubeControlsRef: MutableRefObject<YouTubeControls | null>;
  isJamListenerRef: MutableRefObject<boolean>;
  jamSyncDispatchingRef: MutableRefObject<boolean>;
  pendingSeekRef: MutableRefObject<PendingSeekLock | null>;
  showToast: (notice: ToastInput) => void;
  enrichTrackMeta: (track: Track) => Track;
  resolveAudio: (track: Track) => QueueTrack | undefined;
  openYouTube: (selection: YouTubeSelection) => void;
  playTrackRef: MutableRefObject<PlayTrackFn>;
  insertManualYouTubeVideo: (manualVideo: YouTubeVideo, atFront: boolean) => boolean;
  updateQueue: (update: (queue: TransportQueue) => TransportQueue) => void;
  handleQueuePlay: (id: string) => void;
  reorderQueuedTrack: (fromIndex: number, toIndex: number) => void;
  removeQueuedTrack: (id: string) => void;
  pathname: string;
  isMobileViewport: boolean;
  pushDesktopPanel: (id: DesktopPanelId) => void;
  pushMobileSheet: (id: MobileSheetId) => void;
  navigate: NavigateFunction;
}

export function useLiveJamSession({
  user,
  sessionLoading = false,
  onRequireAuth,
  activeTrack,
  activePlaying,
  activeSeek,
  activeUpcoming,
  playerState,
  youtubeSelection,
  youtubeSelectionRef,
  youtubePlayback,
  youtubePlaybackRef,
  youtubeControlsRef,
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
}: UseLiveJamSessionOptions) {
  const playbackProfile = usePlaybackProfile();
  const jamLockedForGuest = playbackProfile.requireAuthForPlayback && !user;

  // Tab-isolated sessionStorage Jam state (sw_jam_session_v1)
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

  const jamSyncGuardRef = useRef<JamListenerSyncGuard>(new JamListenerSyncGuard());
  const jamAddedByRef = useRef<Map<string, string>>(new Map());
  const jamProcessedReqIdsRef = useRef<Set<string>>(new Set());
  const jamHostSyncTimerRef = useRef<number | null>(null);
  const jamHostLastSyncMsRef = useRef<number>(0);
  const lastSyncedHostTrackIdRef = useRef<string | null>(null);
  const jamListenerPendingPauseRef = useRef<string | null>(null);

  const isJamHost = Boolean(jamSession?.hostToken && jamRoom);
  const isJamListener = Boolean(jamRoom && !isJamHost);
  isJamListenerRef.current = isJamListener;

  const hostHasLocalTrackWarning = Boolean(isJamHost && activeTrack && isLocalJamUnsupportedTrack(activeTrack));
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
    isJamListenerRef.current = false;
    lastSyncedHostTrackIdRef.current = null;
    jamListenerPendingPauseRef.current = null;
    setJamSession(null);
    setJamRoom(null);
    setJamAudioUnlocked(false);
    setJamReactions([]);
  }, [isJamListenerRef]);

  const pushHostJamSyncNow = useCallback(async () => {
    const sess = jamSessionRef.current;
    const curRoom = jamRoomRef.current;
    if (!sess?.hostToken || !curRoom) return;

    const { activeTrack: curTrack, activePlaying: curPlaying, activeUpcoming: curUpcoming } =
      activePlaybackRefs.current;
    const isLocalCur = Boolean(curTrack && isLocalJamUnsupportedTrack(curTrack));
    const syncTrack =
      curTrack && !isLocalCur ? prepareTrackForJamSync(curTrack) : isLocalCur ? curRoom.track : null;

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
    const resolvedBasePos = isLocalCur ? curRoom.basePositionSec : isFirstSyncForNewTrack ? 0 : rawPos;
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

      const { activeTrack: curTrack, activePlaying: curPlaying, activeSeek: curSeek } =
        activePlaybackRefs.current;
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
            playTrackRef.current(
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
            youtubeControlsRef.current?.play();
          } else {
            youtubeControlsRef.current?.pause();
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
    [
      enrichTrackMeta,
      jamSyncDispatchingRef,
      openYouTube,
      pendingSeekRef,
      playTrackRef,
      resolveAudio,
      youtubeControlsRef,
      youtubePlaybackRef,
      youtubeSelectionRef,
    ],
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
    [insertManualYouTubeVideo, openYouTube, resolveAudio, showToast, updateQueue, youtubeSelectionRef],
  );

  const handleCreateJamRoom = useCallback(
    async (displayName: string) => {
      if (jamLockedForGuest) {
        setJamError('Vui lòng đăng nhập để mở phòng Nghe chung.');
        onRequireAuth?.();
        return;
      }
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
    [jamBusy, jamLockedForGuest, onRequireAuth, showToast],
  );

  const handleJoinJamRoom = useCallback(
    async (rawCode: string, displayName: string) => {
      if (jamLockedForGuest) {
        setJamError('Vui lòng đăng nhập để tham gia phòng Nghe chung.');
        onRequireAuth?.();
        return;
      }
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
    [jamLockedForGuest, onRequireAuth, showToast],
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
        const data = (await res.json()) as {
          approvedTrack?: Track & { jam_added_by?: string };
          room?: JamRoomSnapshot;
        };
        if (data.room) {
          const stamped = stampJamSnapshot(data.room);
          jamRoomRef.current = stamped;
          setJamRoom(stamped);
        }
        if (decision === 'approve' && data.approvedTrack) {
          insertGuestContributionNext(data.approvedTrack, data.approvedTrack.jam_added_by || 'Thành viên');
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
    if (direct && (resolveJamTrackKey(direct.track) ?? direct.track.id) === targetKey) {
      return upcomingIndex;
    }
    const found = list.findIndex((entry) => (resolveJamTrackKey(entry.track) ?? entry.track.id) === targetKey);
    return found >= 0 ? found : direct ? upcomingIndex : -1;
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

  const handleSendJamReaction = useCallback(
    async (kind: JamReactionKind) => {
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
    },
    [appendUniqueJamReaction],
  );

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
      const ytReady = Boolean(
        youtubePlayback?.ready || youtubePlayback?.playing || (youtubePlayback?.duration ?? 0) > 0,
      );
      if (ytReady && youtubeControlsRef.current) {
        jamListenerPendingPauseRef.current = null;
        youtubeControlsRef.current.pause();
      }
      return;
    }

    if (playerState.track && playerState.phase !== 'loading' && playerState.phase !== 'idle') {
      jamListenerPendingPauseRef.current = null;
      player.pause();
    }
  }, [
    activeTrack,
    isJamListenerRef,
    jamRoom?.playing,
    playerState.phase,
    playerState.track,
    youtubeControlsRef,
    youtubePlayback?.duration,
    youtubePlayback?.playing,
    youtubePlayback?.ready,
    youtubeSelection,
  ]);

  // Hydrate stored sessionStorage Jam session on tab reload & subscribe to SSE stream
  useEffect(() => {
    if (!jamSession) return;
    if (playbackProfile.requireAuthForPlayback && sessionLoading) return;
    if (jamLockedForGuest) {
      resetJamState();
      return;
    }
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
  }, [appendUniqueJamReaction, applyListenerJamSync, jamLockedForGuest, jamSession, playbackProfile.requireAuthForPlayback, resetJamState, sessionLoading, showToast]);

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
    if (playbackProfile.requireAuthForPlayback) {
      if (sessionLoading) return;
      if (!user) {
        navigate('/login', { replace: true, state: { from: pathname } });
        return;
      }
    }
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
  }, [isMobileViewport, navigate, pathname, playbackProfile.requireAuthForPlayback, pushDesktopPanel, pushMobileSheet, sessionLoading, user]);

  return {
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
  };
}
