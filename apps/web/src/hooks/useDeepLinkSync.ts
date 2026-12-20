import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import type { Track } from '@swmusic/contracts';
import { stripRedundantArtistPrefix } from '../components/useUnifiedSearch';
import type { YouTubeControls, YouTubePlayback } from '../components/YouTubeEmbedPlayer';
import { player } from '../player/engine';
import { playbackProgressStore } from '../player/playbackProgressStore';
import type { QueueTrack } from '../player/playbackQueue';
import {
  cleanYouTubeChannelAuthor,
  createPendingSeekLock,
  doesTrackMatchPendingSeek,
  isPlaceholderYouTubeMeta,
  parseDeepLinkParams,
  resolveDeepLinkTrack,
  type PendingSeekLock,
} from '../player/shareLinks';
import {
  cleanMusicTitle,
  resolveOfficialYouTubeId,
  youtubeTrackSelection,
  type YouTubeSelection,
  type YouTubeVideo,
} from '../player/trackSources';
import type { PlayTrackFn } from './usePlaybackQueue';
import { usePlaybackProfile } from '../config/playbackProfile';

export interface UseDeepLinkSyncOptions {
  pathname: string;
  search: string;
  navigate: NavigateFunction;
  sessionLoading: boolean;
  isAuthenticated?: boolean;
  favoritesHydrating: boolean;
  localLibraryLoading: boolean;
  localTracks: Track[];
  favorites: Track[];
  recentPlayed: Track[];
  activeTrack: Track | null;
  playerState: { track: Track | null; playing: boolean; phase: string };
  youtubeSelection: YouTubeSelection | null;
  youtubePlayback: YouTubePlayback | null;
  youtubeControlsRef: MutableRefObject<YouTubeControls | null>;
  youtubeQueueStateRef: MutableRefObject<{ queue: YouTubeVideo[]; index: number }>;
  setYoutubeSelection: Dispatch<SetStateAction<YouTubeSelection | null>>;
  setYoutubePlayback: Dispatch<SetStateAction<YouTubePlayback | null>>;
  pendingSeekRef: MutableRefObject<PendingSeekLock | null>;
  resolveAudio: (track: Track) => QueueTrack | undefined;
  openYouTube: (selection: YouTubeSelection) => void;
  playTrackRef: MutableRefObject<PlayTrackFn>;
}

export function useDeepLinkSync({
  pathname,
  search,
  navigate,
  sessionLoading,
  isAuthenticated = false,
  favoritesHydrating,
  localLibraryLoading,
  localTracks,
  favorites,
  recentPlayed,
  activeTrack,
  playerState,
  youtubeSelection,
  youtubePlayback,
  youtubeControlsRef,
  youtubeQueueStateRef,
  setYoutubeSelection,
  setYoutubePlayback,
  pendingSeekRef,
  resolveAudio,
  openYouTube,
  playTrackRef,
}: UseDeepLinkSyncOptions): void {
  const playbackProfile = usePlaybackProfile();

  // Deep-Link (?play=<trackId>&t=<sec>) intake & URL cleanup
  useEffect(() => {
    const parsed = parseDeepLinkParams(search);
    if (!parsed) return;
    if (playbackProfile.requireAuthForPlayback) {
      if (sessionLoading) return;
      if (!isAuthenticated) {
        pendingSeekRef.current = null;
        navigate('/login', {
          replace: true,
          state: { from: `${pathname}${search}` },
        });
        return;
      }
    }
    const resolved = resolveDeepLinkTrack(parsed.playId, [...localTracks, ...favorites, ...recentPlayed]);
    if (
      (!resolved || parsed.playId.startsWith('local:'))
      && (localLibraryLoading || sessionLoading || favoritesHydrating)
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
            const data = (await res.json()) as { track?: { title?: string; artist?: string } };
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
      playTrackRef.current(
        resolved,
        { context_type: 'home_shelf', context_id: 'deep_link' },
        'track_switched',
        [resolved],
      );
    }
  }, [
    favorites,
    favoritesHydrating,
    isAuthenticated,
    localLibraryLoading,
    localTracks,
    navigate,
    openYouTube,
    pathname,
    pendingSeekRef,
    playTrackRef,
    playbackProfile.requireAuthForPlayback,
    recentPlayed,
    resolveAudio,
    search,
    sessionLoading,
    setYoutubePlayback,
    setYoutubeSelection,
    youtubeQueueStateRef,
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
      const ytReady = Boolean(
        youtubePlayback?.ready || youtubePlayback?.playing || (youtubePlayback?.duration ?? 0) > 0,
      );
      if (ytReady && youtubeControlsRef.current) {
        pendingSeekRef.current = null;
        youtubeControlsRef.current.seek(lock.timeSec);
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
    pendingSeekRef,
    playerState.phase,
    playerState.playing,
    playerState.track,
    youtubeControlsRef,
    youtubePlayback?.duration,
    youtubePlayback?.playing,
    youtubePlayback?.ready,
    youtubePlayback?.video?.id,
    youtubeSelection,
  ]);
}
