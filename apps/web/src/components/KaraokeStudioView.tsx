import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ChangeEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import {
  ArrowUpRight,
  FileText,
  Mic2,
  Music,
  Pause,
  Play,
  RotateCcw,
  Search,
  Sliders,
  Upload,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { Track } from '@swmusic/contracts';
import { parseLrc } from '../lyrics/lrc';
import type { LyricLine } from '../lyrics/sampleLyrics';
import {
  BUNDLED_KARAOKE_INCOMPETECH_TRACKS,
  clampLrcOffset,
  clampSemitones,
  getKaraokePitchCapability,
  KaraokeAudioEngine,
  MAX_KARAOKE_LRC_OFFSET_SEC,
  MAX_KARAOKE_SEMITONES,
  MIN_KARAOKE_LRC_OFFSET_SEC,
  MIN_KARAOKE_SEMITONES,
  normalizeKaraokeSearchQuery,
  type KaraokeTrackInput,
} from '../player/karaokeAudioEngine';
import type { LocalTrack } from '../player/localLibrary';
import { findActiveLyricIndex, lyricsStore } from '../player/lyricsStore';
import { extractYouTubeId, resolveOfficialYouTubeId } from '../player/trackSources';
import './karaokeStudio.css';

export type KaraokeStudioMode = 'audio' | 'video';

export interface KaraokeVideoCandidate {
  id: string;
  youtube_id: string;
  title: string;
  artist: string;
  artwork_url: string;
  duration_ms: number;
  source_url: string;
  provider: 'youtube';
  streamable: false;
  analytics_allowed: false;
}

interface FeaturedKaraokePreset {
  label: string;
  query: string;
  fallbackVideo: KaraokeVideoCandidate;
}

function buildVerifiedVideoCandidate(
  youtubeId: string,
  title: string,
  artist: string,
  durationMs = 240_000,
): KaraokeVideoCandidate {
  const cleanId = resolveOfficialYouTubeId(youtubeId);
  return {
    id: `yt-${cleanId}`,
    youtube_id: cleanId,
    title,
    artist,
    artwork_url: `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`,
    duration_ms: durationMs,
    source_url: `https://www.youtube.com/watch?v=${cleanId}`,
    provider: 'youtube',
    streamable: false,
    analytics_allowed: false,
  };
}

const FEATURED_KARAOKE_PRESETS: readonly FeaturedKaraokePreset[] = [
  {
    label: 'Hơn Cả Yêu · Đức Phúc',
    query: 'Hơn Cả Yêu Đức Phúc',
    fallbackVideo: buildVerifiedVideoCandidate('YeiaMdi4uiw', 'Hơn Cả Yêu (Lyrics Video)', 'Đức Phúc', 245_000),
  },
  {
    label: 'Nàng Thơ · Hoàng Dũng',
    query: 'Nàng Thơ Hoàng Dũng',
    fallbackVideo: buildVerifiedVideoCandidate('Zzn9-ATB9aU', 'Nàng Thơ', 'Hoàng Dũng', 254_000),
  },
  {
    label: 'Bao Nhiêu · Chillies',
    query: 'Bao Nhiêu Chillies',
    fallbackVideo: buildVerifiedVideoCandidate('QZHJi2NKcag', 'Bao Nhiêu (Official Lyric Video)', 'Chillies', 238_000),
  },
  {
    label: 'Chìm Sâu · RPT MCK',
    query: 'Chìm Sâu MCK',
    fallbackVideo: buildVerifiedVideoCandidate('Yw9Ra2UiVLw', 'Chìm Sâu (Lyrics Video)', 'RPT MCK ft. Trung Trần', 162_000),
  },
  {
    label: 'Die With A Smile · Bruno Mars',
    query: 'Die With A Smile Lady Gaga Bruno Mars',
    fallbackVideo: buildVerifiedVideoCandidate('kPa7bsKwL-c', 'Die With A Smile', 'Lady Gaga & Bruno Mars', 251_000),
  },
  {
    label: 'Future Nostalgia · Dua Lipa',
    query: 'Future Nostalgia Dua Lipa',
    fallbackVideo: buildVerifiedVideoCandidate('8EJ-vZyBzOQ', 'Future Nostalgia (Official Lyric Video)', 'Dua Lipa', 185_000),
  },
] as const;

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const totalSec = Math.floor(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = String(totalSec % 60).padStart(2, '0');
  return `${mins}:${secs}`;
}

function formatSemitoneLabel(semitones: number): string {
  const clean = clampSemitones(semitones);
  if (clean === 0) return '0 bán cung';
  return `${clean > 0 ? `+${clean}` : `${clean}`} bán cung`;
}

function formatOffsetLabel(offsetSec: number): string {
  const clean = clampLrcOffset(offsetSec);
  if (clean === 0) return '0.0s';
  return `${clean > 0 ? `+${clean.toFixed(1)}` : clean.toFixed(1)}s`;
}

function normalizeYouTubeResultToKaraokeCandidate(raw: Partial<Track>): KaraokeVideoCandidate | null {
  const rawYt =
    (typeof raw.youtube_id === 'string' && raw.youtube_id.trim())
    || (typeof raw.id === 'string' && raw.id.startsWith('yt-') ? raw.id.slice(3) : '')
    || (typeof raw.source_url === 'string' ? (extractYouTubeId(raw.source_url) ?? '') : '')
    || (typeof raw.id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(raw.id) ? raw.id : '');

  if (!rawYt || !/^[A-Za-z0-9_-]{11}$/.test(rawYt)) return null;
  const cleanId = resolveOfficialYouTubeId(rawYt);
  return {
    id: `yt-${cleanId}`,
    youtube_id: cleanId,
    title: (typeof raw.title === 'string' && raw.title.trim()) || 'Video Karaoke YouTube',
    artist: (typeof raw.artist === 'string' && raw.artist.trim()) || 'YouTube',
    artwork_url:
      (typeof raw.artwork_url === 'string' && raw.artwork_url.trim())
      || `https://i.ytimg.com/vi/${cleanId}/hqdefault.jpg`,
    duration_ms: typeof raw.duration_ms === 'number' && raw.duration_ms > 0 ? raw.duration_ms : 0,
    source_url: `https://www.youtube.com/watch?v=${cleanId}`,
    provider: 'youtube',
    streamable: false,
    analytics_allowed: false,
  };
}

export interface KaraokeStudioViewProps {
  localTracks?: readonly LocalTrack[];
  activeTrack?: Track | null;
  mainPlayerPlaying?: boolean;
  volume?: number;
  initialMode?: KaraokeStudioMode;
  onPauseMainPlayback?: () => void;
  onNotify?: (message: string) => void;
}

export function KaraokeStudioView({
  localTracks = [],
  activeTrack = null,
  mainPlayerPlaying = false,
  volume = 1,
  initialMode = 'audio',
  onPauseMainPlayback,
  onNotify,
}: KaraokeStudioViewProps) {
  const baseId = useId();
  const tabAudioId = `${baseId}-tab-audio`;
  const tabVideoId = `${baseId}-tab-video`;
  const panelAudioId = `${baseId}-panel-audio`;
  const panelVideoId = `${baseId}-panel-video`;

  const [studioMode, setStudioMode] = useState<KaraokeStudioMode>(initialMode);
  const [uploadedTracks, setUploadedTracks] = useState<KaraokeTrackInput[]>([]);
  const [customLyricsByTrackId, setCustomLyricsByTrackId] = useState<Record<string, LyricLine[]>>({});
  const [lrcOffsetSec, setLrcOffsetSec] = useState<number>(0);
  const [lrcEditorOpen, setLrcEditorOpen] = useState(false);
  const [lrcDraft, setLrcDraft] = useState('');

  // Tab 2: YouTube Video Karaoke state
  const [videoSearchInput, setVideoSearchInput] = useState('');
  const [lastNormalizedQuery, setLastNormalizedQuery] = useState('');
  const [videoResults, setVideoResults] = useState<KaraokeVideoCandidate[]>(() =>
    FEATURED_KARAOKE_PRESETS.map((p) => p.fallbackVideo),
  );
  const [selectedVideo, setSelectedVideo] = useState<KaraokeVideoCandidate>(
    () => FEATURED_KARAOKE_PRESETS[0].fallbackVideo,
  );
  const [videoSearching, setVideoSearching] = useState(false);
  const [videoSearchNote, setVideoSearchNote] = useState<string | null>(null);

  const onPauseMainRef = useRef(onPauseMainPlayback);
  onPauseMainRef.current = onPauseMainPlayback;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  const videoIframeRef = useRef<HTMLIFrameElement>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const lyricsViewportRef = useRef<HTMLDivElement>(null);
  const audioFileInputRef = useRef<HTMLInputElement>(null);
  const lrcFileInputRef = useRef<HTMLInputElement>(null);

  const switchToVideoForTrackRef = useRef<(track: KaraokeTrackInput) => void>(() => {});

  const [engine] = useState(
    () =>
      new KaraokeAudioEngine({
        initialVolume: volume,
        onBeforePlay: () => {
          onPauseMainRef.current?.();
        },
        onRedirectYouTube: (ytTrack) => {
          switchToVideoForTrackRef.current(ytTrack);
        },
      }),
  );

  const snapshot = useSyncExternalStore(engine.subscribe, engine.getSnapshot, engine.getSnapshot);

  // Subscribe to global lyricsStore so LRCLIB fetches re-render cleanly
  const lyricsRevision = useSyncExternalStore(
    lyricsStore.subscribe,
    lyricsStore.getRevision,
    lyricsStore.getRevision,
  );

  const pauseYouTubeIframe = useCallback(() => {
    const frame = videoIframeRef.current;
    if (!frame?.contentWindow) return;
    try {
      frame.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }),
        'https://www.youtube.com',
      );
    } catch {
      // Ignore cross-origin postMessage restrictions in test DOM
    }
  }, []);

  const handleVideoIframeLoad = useCallback(() => {
    const frame = videoIframeRef.current;
    if (!frame?.contentWindow) return;
    try {
      frame.contentWindow.postMessage(
        JSON.stringify({ event: 'listening', id: 'ks-yt' }),
        'https://www.youtube.com',
      );
    } catch {
      // Ignore cross-origin postMessage restrictions in test DOM
    }
  }, []);

  useEffect(() => {
    if (studioMode !== 'video' || typeof window === 'undefined') return;

    const handleYouTubeMessage = (event: MessageEvent) => {
      if (
        event.origin !== 'https://www.youtube.com'
        && event.origin !== 'https://www.youtube-nocookie.com'
      ) {
        return;
      }
      const expectedSource = videoIframeRef.current?.contentWindow;
      if (!expectedSource || event.source !== expectedSource) {
        return;
      }

      let parsed: unknown = event.data;
      if (typeof parsed === 'string') {
        try {
          parsed = JSON.parse(parsed);
        } catch {
          return;
        }
      }
      if (!parsed || typeof parsed !== 'object') return;

      const data = parsed as {
        event?: unknown;
        info?: number | { playerState?: unknown } | null;
      };
      const isInfoDeliveryPlaying =
        data.event === 'infoDelivery'
        && typeof data.info === 'object'
        && data.info !== null
        && data.info.playerState === 1;
      const isStateChangePlaying = data.event === 'onStateChange' && data.info === 1;

      if (isInfoDeliveryPlaying || isStateChangePlaying) {
        engine.pause();
        onPauseMainRef.current?.();
      }
    };

    window.addEventListener('message', handleYouTubeMessage);
    return () => {
      window.removeEventListener('message', handleYouTubeMessage);
    };
  }, [engine, studioMode]);

  const runKaraokeVideoSearch = useCallback(
    async (rawQuery: string, fallbackCandidate?: KaraokeVideoCandidate) => {
      const directYtId = extractYouTubeId(rawQuery) ?? (/^[A-Za-z0-9_-]{11}$/.test(rawQuery.trim()) ? rawQuery.trim() : null);
      if (directYtId) {
        const directVideo = buildVerifiedVideoCandidate(directYtId, 'Video Karaoke YouTube', 'YouTube');
        setLastNormalizedQuery(directYtId);
        setVideoResults((prev) => [directVideo, ...prev.filter((item) => item.youtube_id !== directVideo.youtube_id)]);
        setSelectedVideo(directVideo);
        setVideoSearchNote(null);
        return;
      }

      const normalized = normalizeKaraokeSearchQuery(rawQuery);
      if (!normalized) return;

      searchAbortRef.current?.abort();
      const controller = new AbortController();
      searchAbortRef.current = controller;

      setLastNormalizedQuery(normalized);
      setVideoSearching(true);
      setVideoSearchNote(null);

      try {
        const response = await fetch(
          `/api/youtube/search?q=${encodeURIComponent(normalized)}&fallback=true`,
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;

        if (response.ok) {
          const payload = (await response.json()) as {
            ok?: boolean;
            items?: Partial<Track>[];
            tracks?: Partial<Track>[];
            message?: string;
          };
          const rawList = Array.isArray(payload.items)
            ? payload.items
            : Array.isArray(payload.tracks)
              ? payload.tracks
              : [];
          const candidates = rawList
            .map(normalizeYouTubeResultToKaraokeCandidate)
            .filter((item): item is KaraokeVideoCandidate => item !== null);

          if (candidates.length > 0) {
            setVideoResults(candidates);
            setSelectedVideo(candidates[0]);
            return;
          }
        }

        if (fallbackCandidate) {
          setSelectedVideo(fallbackCandidate);
          setVideoSearchNote('Đang mở video gợi ý đã xác thực (chưa có kết quả trực tuyến mới).');
        } else {
          setVideoSearchNote('Chưa tìm thấy video Karaoke phù hợp. Hãy thử từ khóa khác hoặc chọn gợi ý bên dưới.');
        }
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) return;
        if (fallbackCandidate) {
          setSelectedVideo(fallbackCandidate);
          setVideoSearchNote('Máy chủ tìm kiếm đang ngoại tuyến — đang mở video gợi ý công khai.');
        } else {
          setVideoSearchNote('Không thể kết nối tìm kiếm YouTube lúc này. Bạn có thể chọn bài gợi ý có sẵn.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setVideoSearching(false);
        }
      }
    },
    [],
  );

  switchToVideoForTrackRef.current = (ytTrack: KaraokeTrackInput) => {
    engine.pause();
    onPauseMainRef.current?.();
    setStudioMode('video');
    const q = `${ytTrack.title} ${ytTrack.artist ?? ''}`.trim();
    setVideoSearchInput(q);
    const directCandidate = normalizeYouTubeResultToKaraokeCandidate(ytTrack) ?? undefined;
    void runKaraokeVideoSearch(q, directCandidate);
  };

  // Initial default track load (same-origin bundled Incompetech #1, paused until user clicks Play)
  useEffect(() => {
    const firstBundled = BUNDLED_KARAOKE_INCOMPETECH_TRACKS[0];
    if (firstBundled) {
      void engine.loadTrack(firstBundled, { autoplay: false });
    }
    return () => {
      searchAbortRef.current?.abort();
      void engine.destroy();
    };
  }, [engine]);

  // If user resumes main PlayerBar while inside Karaoke Studio, automatically pause Studio audio to prevent overlap
  const prevMainPlayingRef = useRef(mainPlayerPlaying);
  useEffect(() => {
    const wasPlaying = prevMainPlayingRef.current;
    prevMainPlayingRef.current = mainPlayerPlaying;
    if (!wasPlaying && mainPlayerPlaying) {
      engine.pause();
      pauseYouTubeIframe();
    }
  }, [engine, mainPlayerPlaying, pauseYouTubeIframe]);

  const handleSelectMode = useCallback(
    (nextMode: KaraokeStudioMode) => {
      if (nextMode === studioMode) return;
      if (nextMode === 'video') {
        // Switching to Video Karaoke stops Audio Studio & background playback immediately
        engine.pause();
        onPauseMainRef.current?.();
      } else {
        pauseYouTubeIframe();
      }
      setStudioMode(nextMode);
    },
    [engine, pauseYouTubeIframe, studioMode],
  );

  const handleTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
        event.preventDefault();
        const next: KaraokeStudioMode = studioMode === 'audio' ? 'video' : 'audio';
        handleSelectMode(next);
        const nextTabEl = document.getElementById(next === 'audio' ? tabAudioId : tabVideoId);
        nextTabEl?.focus();
      }
    },
    [handleSelectMode, studioMode, tabAudioId, tabVideoId],
  );

  const combinedLocalTracks = useMemo<KaraokeTrackInput[]>(() => {
    const byId = new Map<string, KaraokeTrackInput>();
    for (const up of uploadedTracks) {
      byId.set(up.id, up);
    }
    for (const loc of localTracks) {
      if (!byId.has(loc.id)) {
        byId.set(loc.id, loc);
      }
    }
    return [...byId.values()];
  }, [localTracks, uploadedTracks]);

  const selectedTrack = snapshot.track;

  // Trigger LRCLIB lookup for non-instrumental tracks without embedded LRC
  useEffect(() => {
    if (!selectedTrack) return;
    if (customLyricsByTrackId[selectedTrack.id]?.length) return;
    if (selectedTrack.lyricLines?.length) return;
    if (selectedTrack.provider === 'incompetech') return;
    void lyricsStore.ensureLyrics(selectedTrack, Math.round(snapshot.duration));
  }, [customLyricsByTrackId, selectedTrack, snapshot.duration]);

  const activeLyricsLines = useMemo<readonly LyricLine[]>(() => {
    void lyricsRevision;
    if (!selectedTrack) return [];
    const custom = customLyricsByTrackId[selectedTrack.id];
    if (custom && custom.length > 0) return custom;
    if (selectedTrack.lyricLines && selectedTrack.lyricLines.length > 0) {
      return selectedTrack.lyricLines;
    }
    const storeEntry = lyricsStore.getEntry(selectedTrack);
    if (storeEntry.status === 'synced' && storeEntry.lines.length > 0) {
      return storeEntry.lines;
    }
    return [];
  }, [customLyricsByTrackId, lyricsRevision, selectedTrack]);

  const effectiveLyricTime = Math.max(0, snapshot.currentTime + lrcOffsetSec);
  const activeLyricIndex = useMemo(
    () => findActiveLyricIndex(activeLyricsLines, effectiveLyricTime),
    [activeLyricsLines, effectiveLyricTime],
  );

  // Smooth auto-scroll active karaoke line into center (respects prefers-reduced-motion)
  useEffect(() => {
    if (activeLyricIndex < 0 || !lyricsViewportRef.current) return;
    const activeEl = lyricsViewportRef.current.querySelector<HTMLElement>('[data-active="true"]');
    if (!activeEl || typeof activeEl.scrollIntoView !== 'function') return;
    const reducedMotion =
      typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    try {
      activeEl.scrollIntoView({
        block: 'center',
        behavior: reducedMotion ? 'auto' : 'smooth',
      });
    } catch {
      // Ignore scrollIntoView errors in non-layout DOMs
    }
  }, [activeLyricIndex]);

  const handleSelectStudioTrack = useCallback(
    (track: KaraokeTrackInput) => {
      const wasPlaying = snapshot.playing;
      void engine.loadTrack(track, { autoplay: wasPlaying });
    },
    [engine, snapshot.playing],
  );

  const handleAudioFileUpload = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const files = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
      event.currentTarget.value = '';
      if (files.length === 0) return;

      const audioFile = files.find(
        (f) => f.type.startsWith('audio/') || /\.(mp3|m4a|aac|wav|flac|ogg|opus|webm)$/i.test(f.name),
      );
      const lrcFile = files.find((f) => /\.lrc$/i.test(f.name));

      let parsedLrc: LyricLine[] | undefined;
      if (lrcFile) {
        try {
          const text = await lrcFile.text();
          const lines = parseLrc(text);
          if (lines.length > 0) parsedLrc = lines;
        } catch {
          // Ignore malformed LRC
        }
      }

      if (audioFile) {
        const created = await engine.loadLocalAudioFile(audioFile, {
          autoplay: false,
          lyricLines: parsedLrc,
        });
        setUploadedTracks((prev) => [created, ...prev.filter((item) => item.id !== created.id)]);
        if (parsedLrc?.length) {
          setCustomLyricsByTrackId((prev) => ({ ...prev, [created.id]: parsedLrc! }));
        }
        onNotifyRef.current?.(`Đã nạp “${created.title}” vào Phòng thu Karaoke.`);
      } else if (parsedLrc?.length && selectedTrack) {
        setCustomLyricsByTrackId((prev) => ({ ...prev, [selectedTrack.id]: parsedLrc! }));
        onNotifyRef.current?.(`Đã nạp ${parsedLrc.length} dòng lời LRC.`);
      }
    },
    [engine, selectedTrack],
  );

  const handleLrcFileUpload = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = '';
      if (!file) return;
      try {
        const rawText = await file.text();
        const parsed = parseLrc(rawText);
        if (parsed.length === 0) {
          onNotifyRef.current?.('Tệp .lrc chưa có mốc thời gian [mm:ss.xx] hợp lệ.');
          return;
        }
        const targetId = selectedTrack?.id ?? BUNDLED_KARAOKE_INCOMPETECH_TRACKS[0]?.id;
        if (targetId) {
          setCustomLyricsByTrackId((prev) => ({ ...prev, [targetId]: parsed }));
          setLrcEditorOpen(false);
          onNotifyRef.current?.(`Đã nạp ${parsed.length} câu lời đồng bộ LRC.`);
        }
      } catch {
        onNotifyRef.current?.('Không thể đọc tệp lời .lrc.');
      }
    },
    [selectedTrack],
  );

  const handleApplyPastedLrc = useCallback(() => {
    const parsed = parseLrc(lrcDraft);
    if (parsed.length === 0) {
      onNotifyRef.current?.('Hãy nhập lời định dạng [mm:ss.xx] Câu hát để đồng bộ.');
      return;
    }
    const targetId = selectedTrack?.id ?? BUNDLED_KARAOKE_INCOMPETECH_TRACKS[0]?.id;
    if (!targetId) return;
    setCustomLyricsByTrackId((prev) => ({ ...prev, [targetId]: parsed }));
    setLrcEditorOpen(false);
    onNotifyRef.current?.(`Đã áp dụng ${parsed.length} dòng lời LRC.`);
  }, [lrcDraft, selectedTrack]);

  const handleUpdateLrcOffset = useCallback((nextVal: number) => {
    setLrcOffsetSec(clampLrcOffset(nextVal));
  }, []);

  const handleVideoFormSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!videoSearchInput.trim()) return;
      engine.pause();
      onPauseMainRef.current?.();
      void runKaraokeVideoSearch(videoSearchInput);
    },
    [engine, runKaraokeVideoSearch, videoSearchInput],
  );

  const handlePickPreset = useCallback(
    (preset: FeaturedKaraokePreset) => {
      engine.pause();
      onPauseMainRef.current?.();
      setVideoSearchInput(preset.query);
      setSelectedVideo(preset.fallbackVideo);
      void runKaraokeVideoSearch(preset.query, preset.fallbackVideo);
    },
    [engine, runKaraokeVideoSearch],
  );

  const activeTrackCapability = useMemo(
    () => (activeTrack ? getKaraokePitchCapability(activeTrack) : null),
    [activeTrack],
  );

  const dspTelemetryText = useMemo(() => {
    if (snapshot.dspStatus === 'cors-fallback') {
      return snapshot.statusMessage ?? 'Nguồn ngoài chưa cấp CORS — đang phát nguyên tone';
    }
    if (snapshot.dspStatus === 'worklet-active') {
      return `AudioWorklet · ${formatSemitoneLabel(snapshot.semitones)} (×${snapshot.pitchRatio.toFixed(3)})`;
    }
    if (snapshot.dspStatus === 'bypass-native') {
      return 'AudioWorklet · Bit-transparent (0 bán cung)';
    }
    if (snapshot.dspStatus === 'worklet-unavailable') {
      return 'Phát trực tiếp nguyên bản (AudioWorklet chưa khả dụng)';
    }
    return 'Sẵn sàng xử lý thời gian thực';
  }, [snapshot.dspStatus, snapshot.pitchRatio, snapshot.semitones, snapshot.statusMessage]);

  const effectiveDuration =
    snapshot.duration > 0
      ? snapshot.duration
      : selectedTrack?.duration_ms
        ? selectedTrack.duration_ms / 1000
        : 0;

  const youtubeEmbedOriginParam =
    typeof window !== 'undefined' && window.location?.origin
      ? `&origin=${encodeURIComponent(window.location.origin)}`
      : '';

  return (
    <section className="karaoke-studio-page" aria-labelledby={`${baseId}-heading`}>
      <header className="ks-hero">
        <div className="ks-hero-copy">
          <span className="ks-eyebrow">KARAOKE STUDIO · DSP THỜI GIAN THỰC</span>
          <h1 id={`${baseId}-heading`} className="ks-title">
            Phòng thu Karaoke &amp; Chỉnh Tone
          </h1>
          <p className="ks-subtitle">
            Đổi cao độ trực tiếp từ -6 đến +6 bán cung qua AudioWorklet giữ nguyên nhịp độ, căn bù trễ lời LRC, hoặc hát trên Video Karaoke YouTube công khai.
          </p>
        </div>

        <div
          className="ks-mode-tabs"
          role="tablist"
          aria-label="Chế độ Karaoke Studio"
          onKeyDown={handleTabKeyDown}
        >
          <button
            id={tabAudioId}
            type="button"
            role="tab"
            className="ks-mode-tab"
            aria-selected={studioMode === 'audio'}
            tabIndex={studioMode === 'audio' ? 0 : -1}
            onClick={() => handleSelectMode('audio')}
          >
            <Sliders size={16} aria-hidden="true" />
            <span>Phòng thu Chỉnh Tone</span>
          </button>
          <button
            id={tabVideoId}
            type="button"
            role="tab"
            className="ks-mode-tab"
            aria-selected={studioMode === 'video'}
            tabIndex={studioMode === 'video' ? 0 : -1}
            onClick={() => handleSelectMode('video')}
          >
            <Video size={16} aria-hidden="true" />
            <span>Karaoke Video YouTube</span>
          </button>
        </div>
      </header>

      {activeTrack && activeTrackCapability && activeTrack.id !== selectedTrack?.id && (
        <div className="ks-handoff-bar">
          <div className="ks-handoff-info">
            <span className="ks-handoff-dot" aria-hidden="true" />
            <span className="ks-handoff-text">
              Bài đang mở trên trình phát: <strong>{activeTrack.title}</strong>
              {activeTrack.artist ? ` · ${activeTrack.artist}` : ''}
            </span>
          </div>
          {activeTrackCapability.canPitchShift ? (
            <button
              type="button"
              className="ks-handoff-btn"
              onClick={() => {
                onPauseMainRef.current?.();
                handleSelectMode('audio');
                void engine.loadTrack(activeTrack, { autoplay: false });
              }}
            >
              <Mic2 size={14} aria-hidden="true" />
              <span>Nhận vào Phòng thu Tone</span>
            </button>
          ) : (
            <button
              type="button"
              className="ks-handoff-btn"
              onClick={() => switchToVideoForTrackRef.current(activeTrack)}
            >
              <Video size={14} aria-hidden="true" />
              <span>Tìm Video Karaoke bài này</span>
            </button>
          )}
        </div>
      )}

      {/* TAB 1: AUDIO PITCH STUDIO */}
      <div
        id={panelAudioId}
        role="tabpanel"
        aria-labelledby={tabAudioId}
        hidden={studioMode !== 'audio'}
      >
        {studioMode === 'audio' && (
          <div className="ks-audio-grid">
            {/* Source Picker Rail */}
            <aside className="ks-card" aria-label="Bộ chọn nguồn âm thanh">
              <div className="ks-card-head">
                <div>
                  <h2 className="ks-card-title">Nguồn nhạc chỉnh tone</h2>
                  <p className="ks-card-sub">Hỗ trợ 100% tệp cục bộ (blob:) &amp; 12 bản Incompetech nội bộ</p>
                </div>
              </div>

              <div className="ks-upload-actions">
                <input
                  ref={audioFileInputRef}
                  type="file"
                  className="visually-hidden"
                  accept=".mp3,.wav,.m4a,.ogg,.flac,.aac,.lrc,audio/*"
                  multiple
                  data-testid="ks-audio-file-input"
                  onChange={handleAudioFileUpload}
                />
                <button
                  type="button"
                  className="ks-upload-btn"
                  onClick={() => audioFileInputRef.current?.click()}
                >
                  <Upload size={15} aria-hidden="true" />
                  <span>Tải nhạc / .lrc</span>
                </button>

                <input
                  ref={lrcFileInputRef}
                  type="file"
                  className="visually-hidden"
                  accept=".lrc,text/plain"
                  data-testid="ks-lrc-file-input"
                  onChange={handleLrcFileUpload}
                />
                <button
                  type="button"
                  className="ks-upload-btn"
                  onClick={() => lrcFileInputRef.current?.click()}
                >
                  <FileText size={15} aria-hidden="true" />
                  <span>Nạp tệp .lrc</span>
                </button>
              </div>

              <div className="ks-source-group">
                <div className="ks-group-label">
                  <span>Thư viện cục bộ</span>
                  <span>{combinedLocalTracks.length} bài</span>
                </div>
                {combinedLocalTracks.length > 0 ? (
                  <ul className="ks-track-list" aria-label="Danh sách bài cục bộ">
                    {combinedLocalTracks.map((track, idx) => {
                      const isSelected = selectedTrack?.id === track.id;
                      const isPlaying = isSelected && snapshot.playing;
                      return (
                        <li key={track.id}>
                          <button
                            type="button"
                            className={`ks-track-btn${isSelected ? ' is-selected' : ''}${isPlaying ? ' is-playing' : ''}`}
                            onClick={() => handleSelectStudioTrack(track)}
                          >
                            <span className="ks-track-idx">{String(idx + 1).padStart(2, '0')}</span>
                            <span className="ks-track-meta">
                              <span className="ks-track-name">{track.title}</span>
                              <span className="ks-track-artist">{track.artist || 'Tệp cục bộ'}</span>
                            </span>
                            <span className="ks-track-dur">
                              {track.duration_ms > 0 ? formatClock(track.duration_ms / 1000) : 'Blob'}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="ks-empty-note">
                    Chưa có tệp nhạc trên máy. Nhấn “Tải nhạc / .lrc” để nạp ngay tệp .mp3, .wav, .m4a, .ogg cùng lời .lrc.
                  </p>
                )}
              </div>

              <div className="ks-source-group">
                <div className="ks-group-label">
                  <span>Incompetech sẵn sàng (Same-origin)</span>
                  <span>{BUNDLED_KARAOKE_INCOMPETECH_TRACKS.length} bản</span>
                </div>
                <ul className="ks-track-list" aria-label="12 bản Incompetech sẵn sàng">
                  {BUNDLED_KARAOKE_INCOMPETECH_TRACKS.map((track, idx) => {
                    const isSelected = selectedTrack?.id === track.id;
                    const isPlaying = isSelected && snapshot.playing;
                    return (
                      <li key={track.id}>
                        <button
                          type="button"
                          className={`ks-track-btn${isSelected ? ' is-selected' : ''}${isPlaying ? ' is-playing' : ''}`}
                          data-track-id={track.id}
                          onClick={() => handleSelectStudioTrack(track)}
                        >
                          <span className="ks-track-idx">{String(idx + 1).padStart(2, '0')}</span>
                          <span className="ks-track-meta">
                            <span className="ks-track-name">{track.title}</span>
                            <span className="ks-track-artist">{track.artist} · CC BY 4.0</span>
                          </span>
                          <span className="ks-track-dur">{formatClock(track.duration_ms / 1000)}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </aside>

            {/* Main DSP Console + Karaoke Lyrics Stage */}
            <div className="ks-stage-stack">
              {/* DSP Console Card */}
              <div className="ks-card">
                <div className="ks-now-header">
                  <div className="ks-now-meta">
                    <h2 className="ks-now-title">{selectedTrack?.title ?? 'Chọn bản nhạc để bắt đầu'}</h2>
                    <p className="ks-now-sub">
                      {selectedTrack
                        ? `${selectedTrack.artist}${selectedTrack.license_type ? ` · ${selectedTrack.license_type}` : ''}`
                        : 'Phòng thu AudioWorklet'}
                    </p>
                  </div>
                  <span
                    className="ks-telemetry-pill"
                    data-active={snapshot.dspStatus === 'worklet-active' ? 'true' : undefined}
                    data-warn={snapshot.dspStatus === 'cors-fallback' ? 'true' : undefined}
                    data-testid="ks-dsp-telemetry"
                  >
                    {dspTelemetryText}
                  </span>
                </div>

                {snapshot.statusMessage && snapshot.dspStatus === 'cors-fallback' && (
                  <p className="ks-status-banner" role="status">
                    {snapshot.statusMessage}
                  </p>
                )}

                {snapshot.error && (
                  <p className="ks-status-banner is-error" role="alert">
                    {snapshot.error}
                  </p>
                )}

                {/* Transport Row */}
                <div className="ks-transport-row">
                  <button
                    type="button"
                    className="ks-play-cta"
                    disabled={!selectedTrack}
                    aria-label={snapshot.playing ? 'Tạm dừng phòng thu' : 'Phát phòng thu'}
                    onClick={() => {
                      void engine.toggle();
                    }}
                  >
                    {snapshot.playing ? (
                      <Pause size={18} fill="currentColor" aria-hidden="true" />
                    ) : (
                      <Play size={18} fill="currentColor" aria-hidden="true" />
                    )}
                    <span>{snapshot.playing ? 'Tạm dừng' : 'Phát'}</span>
                  </button>

                  <div className="ks-scrubber-wrap">
                    <span className="ks-time">{formatClock(snapshot.currentTime)}</span>
                    <input
                      type="range"
                      className="ks-range"
                      min={0}
                      max={effectiveDuration > 0 ? effectiveDuration : 100}
                      step={0.1}
                      value={Math.min(snapshot.currentTime, effectiveDuration > 0 ? effectiveDuration : 100)}
                      aria-label="Tua tiến độ phòng thu"
                      onChange={(e) => engine.seek(Number(e.currentTarget.value))}
                    />
                    <span className="ks-time is-end">{formatClock(effectiveDuration)}</span>
                  </div>

                  <div className="ks-volume-wrap">
                    <button
                      type="button"
                      className="ks-icon-btn"
                      aria-label={snapshot.muted ? 'Bật tiếng phòng thu' : 'Tắt tiếng phòng thu'}
                      onClick={() => engine.setMuted(!snapshot.muted)}
                    >
                      {snapshot.muted || snapshot.volume === 0 ? (
                        <VolumeX size={17} aria-hidden="true" />
                      ) : (
                        <Volume2 size={17} aria-hidden="true" />
                      )}
                    </button>
                    <input
                      type="range"
                      className="ks-range ks-volume-range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={snapshot.muted ? 0 : snapshot.volume}
                      aria-label="Âm lượng phòng thu"
                      onChange={(e) => engine.setVolume(Number(e.currentTarget.value))}
                    />
                  </div>
                </div>

                {/* Pitch Shift & Vocal Cut Controls */}
                <div className="ks-dsp-controls">
                  <div className="ks-dsp-box">
                    <div className="ks-dsp-head">
                      <span className="ks-dsp-label">Chỉnh Tone (Giữ nguyên nhịp độ)</span>
                      <span
                        className={`ks-dsp-readout${snapshot.semitones !== 0 ? ' is-shifted' : ''}`}
                        data-testid="ks-pitch-readout"
                      >
                        {formatSemitoneLabel(snapshot.semitones)}
                      </span>
                    </div>

                    <div className="ks-pitch-row">
                      <button
                        type="button"
                        className="ks-step-btn"
                        aria-label="Giảm 1 bán cung"
                        disabled={snapshot.semitones <= MIN_KARAOKE_SEMITONES || snapshot.dspStatus === 'cors-fallback'}
                        onClick={() => engine.nudgeSemitones(-1)}
                      >
                        -1
                      </button>

                      <input
                        type="range"
                        className="ks-range"
                        min={MIN_KARAOKE_SEMITONES}
                        max={MAX_KARAOKE_SEMITONES}
                        step={1}
                        value={snapshot.semitones}
                        disabled={snapshot.dspStatus === 'cors-fallback'}
                        aria-label="Thanh trượt chỉnh tone bán cung"
                        onChange={(e) => engine.setSemitones(Number(e.currentTarget.value))}
                      />

                      <button
                        type="button"
                        className="ks-step-btn"
                        aria-label="Tăng 1 bán cung"
                        disabled={snapshot.semitones >= MAX_KARAOKE_SEMITONES || snapshot.dspStatus === 'cors-fallback'}
                        onClick={() => engine.nudgeSemitones(1)}
                      >
                        +1
                      </button>

                      <button
                        type="button"
                        className="ks-reset-btn"
                        aria-label="Đặt lại tone 0"
                        disabled={snapshot.semitones === 0}
                        onClick={() => engine.resetPitch()}
                      >
                        <RotateCcw size={13} aria-hidden="true" />
                        <span>0</span>
                      </button>
                    </div>

                    <div className="ks-pitch-ticks" aria-hidden="true">
                      <span>-6</span>
                      <span>-3</span>
                      <span>0</span>
                      <span>+3</span>
                      <span>+6</span>
                    </div>
                  </div>

                  <div className="ks-dsp-box">
                    <div className="ks-dsp-head">
                      <span className="ks-dsp-label">Giảm giọng hát (Vocal Cut)</span>
                      <span className={`ks-dsp-readout${snapshot.vocalCut > 0 ? ' is-shifted' : ''}`}>
                        {snapshot.vocalCut > 0 ? 'Đang bật' : 'Tắt'}
                      </span>
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={snapshot.vocalCut > 0}
                      aria-label="Giảm giọng hát (Vocal Cut)"
                      className="ks-vocal-toggle"
                      disabled={snapshot.dspStatus === 'cors-fallback'}
                      onClick={() => engine.toggleVocalCut()}
                    >
                      <Mic2 size={16} aria-hidden="true" />
                      <span>{snapshot.vocalCut > 0 ? 'Đang khử giọng trung tâm' : 'Bật khử giọng trung tâm'}</span>
                    </button>

                    <p className="ks-dsp-hint">
                      Khử kênh giữa stereo (L - R) và giữ dải trầm &lt; 135 Hz; tự bảo toàn tín hiệu mono.
                    </p>
                  </div>
                </div>
              </div>

              {/* Karaoke Lyrics Stage + LRC Offset */}
              <div className="ks-card" aria-label="Sân khấu lời bài hát Karaoke">
                <div className="ks-lyrics-toolbar">
                  <div className="ks-offset-bar">
                    <span className="ks-offset-title">Bù trễ LRC:</span>
                    <button
                      type="button"
                      className="ks-step-btn"
                      aria-label="Giảm bù trễ LRC 0.1 giây"
                      disabled={lrcOffsetSec <= MIN_KARAOKE_LRC_OFFSET_SEC}
                      onClick={() => handleUpdateLrcOffset(lrcOffsetSec - 0.1)}
                    >
                      -0.1s
                    </button>
                    <input
                      type="range"
                      className="ks-range ks-offset-range"
                      min={MIN_KARAOKE_LRC_OFFSET_SEC}
                      max={MAX_KARAOKE_LRC_OFFSET_SEC}
                      step={0.1}
                      value={lrcOffsetSec}
                      aria-label="Thanh trượt bù trễ lời LRC"
                      onChange={(e) => handleUpdateLrcOffset(Number(e.currentTarget.value))}
                    />
                    <button
                      type="button"
                      className="ks-step-btn"
                      aria-label="Tăng bù trễ LRC 0.1 giây"
                      disabled={lrcOffsetSec >= MAX_KARAOKE_LRC_OFFSET_SEC}
                      onClick={() => handleUpdateLrcOffset(lrcOffsetSec + 0.1)}
                    >
                      +0.1s
                    </button>
                    <span
                      className={`ks-offset-badge${lrcOffsetSec !== 0 ? ' is-shifted' : ''}`}
                      data-testid="ks-lrc-offset-readout"
                    >
                      {formatOffsetLabel(lrcOffsetSec)}
                    </span>
                    <button
                      type="button"
                      className="ks-reset-btn"
                      aria-label="Đặt lại bù trễ 0.0s"
                      disabled={lrcOffsetSec === 0}
                      onClick={() => handleUpdateLrcOffset(0)}
                    >
                      0.0s
                    </button>
                  </div>

                  <div className="ks-lrc-actions">
                    <button
                      type="button"
                      className="ks-step-btn"
                      aria-expanded={lrcEditorOpen}
                      onClick={() => setLrcEditorOpen((prev) => !prev)}
                    >
                      <FileText size={14} aria-hidden="true" />
                      <span>Dán lời LRC</span>
                    </button>
                  </div>
                </div>

                {lrcEditorOpen && (
                  <div className="ks-lrc-editor">
                    <label htmlFor={`${baseId}-lrc-textarea`} className="ks-dsp-label">
                      Dán lời bài hát chuẩn LRC ([mm:ss.xx])
                    </label>
                    <textarea
                      id={`${baseId}-lrc-textarea`}
                      className="ks-lrc-textarea"
                      value={lrcDraft}
                      onChange={(e) => setLrcDraft(e.currentTarget.value)}
                      placeholder={'[00:02.00] Câu hát mở đầu\n[00:05.50] Câu hát tiếp theo'}
                    />
                    <div className="ks-lrc-editor-btns">
                      {selectedTrack && customLyricsByTrackId[selectedTrack.id] && (
                        <button
                          type="button"
                          className="ks-step-btn"
                          onClick={() => {
                            setCustomLyricsByTrackId((prev) => {
                              const next = { ...prev };
                              delete next[selectedTrack.id];
                              return next;
                            });
                            setLrcEditorOpen(false);
                          }}
                        >
                          Xóa lời tùy chỉnh
                        </button>
                      )}
                      <button type="button" className="ks-play-cta" onClick={handleApplyPastedLrc}>
                        Áp dụng lời LRC
                      </button>
                    </div>
                  </div>
                )}

                <div ref={lyricsViewportRef} className="ks-lyrics-viewport" data-testid="ks-lyrics-stage">
                  {activeLyricsLines.length > 0 ? (
                    activeLyricsLines.map((line, idx) => {
                      const isActive = idx === activeLyricIndex;
                      const isPast = activeLyricIndex > idx;
                      return (
                        <button
                          key={`${line.time}-${idx}`}
                          type="button"
                          className={`ks-lyric-line${isActive ? ' is-active' : ''}${isPast ? ' is-past' : ''}`}
                          data-active={isActive ? 'true' : undefined}
                          aria-current={isActive ? 'time' : undefined}
                          onClick={() => engine.seek(Math.max(0, line.time - lrcOffsetSec))}
                        >
                          <span className="ks-lyric-time">{formatClock(line.time)}</span>
                          <span className="ks-lyric-text">{line.text}</span>
                        </button>
                      );
                    })
                  ) : (
                    <div className="ks-lyrics-empty">
                      <Music size={28} color="#9494a0" aria-hidden="true" />
                      <p>
                        {selectedTrack?.provider === 'incompetech'
                          ? 'Bản nhạc hòa tấu Incompetech không lời sẵn. Bạn có thể nạp tệp .lrc hoặc dán lời LRC để thử sân khấu chạy chữ và thanh bù trễ.'
                          : 'Chưa có lời đồng bộ LRC cho bản nhạc này. Hãy nhấn “Nạp tệp .lrc” hoặc “Dán lời LRC” để căn nhịp hát.'}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* TAB 2: YOUTUBE PUBLIC VIDEO KARAOKE */}
      <div
        id={panelVideoId}
        role="tabpanel"
        aria-labelledby={tabVideoId}
        hidden={studioMode !== 'video'}
      >
        {studioMode === 'video' && (
          <div className="ks-card">
            <form className="ks-search-form" onSubmit={handleVideoFormSubmit}>
              <div className="ks-search-input-wrap">
                <Search size={16} aria-hidden="true" />
                <input
                  type="search"
                  className="ks-search-input"
                  value={videoSearchInput}
                  onChange={(e) => setVideoSearchInput(e.currentTarget.value)}
                  aria-label="Tìm bài hát Karaoke YouTube"
                  placeholder="Tìm bài hát hoặc ca sĩ (tự động ghép 'karaoke beat')..."
                />
              </div>
              <button type="submit" className="ks-search-submit" disabled={videoSearching}>
                Tìm Karaoke
              </button>
            </form>

            <div className="ks-suggestions" role="group" aria-label="Gợi ý Karaoke nổi bật">
              {FEATURED_KARAOKE_PRESETS.map((preset) => {
                const isActive = selectedVideo.youtube_id === preset.fallbackVideo.youtube_id;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    className={`ks-suggestion-chip${isActive ? ' is-active' : ''}`}
                    onClick={() => handlePickPreset(preset)}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            {lastNormalizedQuery && (
              <p className="ks-card-sub" data-testid="ks-normalized-query">
                Truy vấn Karaoke: <strong>{lastNormalizedQuery}</strong>
              </p>
            )}

            {videoSearchNote && (
              <p className="ks-status-banner" role="status">
                {videoSearchNote}
              </p>
            )}

            <div className="ks-video-layout">
              <div className="ks-stage-stack">
                <div className="ks-video-frame-wrap">
                  <iframe
                    ref={videoIframeRef}
                    key={selectedVideo.youtube_id}
                    className="ks-video-frame"
                    src={`https://www.youtube.com/embed/${encodeURIComponent(selectedVideo.youtube_id)}?enablejsapi=1&rel=0&playsinline=1${youtubeEmbedOriginParam}`}
                    title={`Karaoke YouTube: ${selectedVideo.title}`}
                    allow="autoplay; encrypted-media; fullscreen; web-share"
                    allowFullScreen
                    referrerPolicy="strict-origin-when-cross-origin"
                    onLoad={handleVideoIframeLoad}
                  />
                </div>

                <div className="ks-video-footer">
                  <div className="ks-now-meta">
                    <h2 className="ks-now-title">{selectedVideo.title}</h2>
                    <p className="ks-now-sub">
                      {selectedVideo.artist} · Khung nhúng YouTube công khai
                    </p>
                  </div>
                  <a
                    className="ks-video-ext-link"
                    href={selectedVideo.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span>Mở trên YouTube</span>
                    <ArrowUpRight size={15} aria-hidden="true" />
                  </a>
                </div>
              </div>

              <div className="ks-source-group">
                <div className="ks-group-label">
                  <span>Kết quả Video Karaoke</span>
                  <span>{videoResults.length} video</span>
                </div>

                {videoSearching ? (
                  <div className="ks-video-results" aria-label="Đang tìm video Karaoke">
                    {[0, 1, 2, 3].map((item) => (
                      <div key={item} className="ks-video-result-btn">
                        <span className="sw-skeleton ks-video-thumb" />
                        <span className="sw-sk-stack">
                          <span className="sw-skeleton sw-sk-line" style={{ width: '84%' }} />
                          <span className="sw-skeleton sw-sk-line is-sm" style={{ width: '56%' }} />
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <ul className="ks-video-results" aria-label="Danh sách video Karaoke">
                    {videoResults.map((video) => {
                      const isSelected = selectedVideo.youtube_id === video.youtube_id;
                      return (
                        <li key={video.youtube_id}>
                          <button
                            type="button"
                            className={`ks-video-result-btn${isSelected ? ' is-selected' : ''}`}
                            onClick={() => {
                              engine.pause();
                              onPauseMainRef.current?.();
                              setSelectedVideo(video);
                            }}
                          >
                            <span className="ks-video-thumb">
                              <img src={video.artwork_url} alt="" loading="lazy" />
                            </span>
                            <span className="ks-track-meta">
                              <span className="ks-track-name">{video.title}</span>
                              <span className="ks-track-artist">
                                {video.artist}
                                {video.duration_ms > 0 ? ` · ${formatClock(video.duration_ms / 1000)}` : ''}
                              </span>
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
