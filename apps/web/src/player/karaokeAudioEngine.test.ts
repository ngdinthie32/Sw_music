// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Track } from '@swmusic/contracts';
import {
  BUNDLED_KARAOKE_INCOMPETECH_TRACKS,
  clampLrcOffset,
  clampSemitones,
  CORS_FALLBACK_STATUS_MESSAGE,
  getKaraokePitchCapability,
  KaraokeAudioEngine,
  normalizeKaraokeSearchQuery,
  semitonesToPitchRatio,
} from './karaokeAudioEngine';

describe('KaraokeAudioEngine & DSP Capability Policy (Batch 8C)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('classifies local, bundled Incompetech, Jamendo/Audius, and YouTube sources accurately', () => {
    // 1. Local track (File / blob:) -> full pitch shift guaranteed
    const localFile = new File(['mock-mp3'], 'MySong.mp3', { type: 'audio/mpeg' });
    const localCap = getKaraokePitchCapability({
      id: 'local:["MySong.mp3",8,1]',
      provider: 'local',
      title: 'My Song',
      artist: 'Local Artist',
      duration_ms: 180_000,
      source_url: '',
      artwork_url: null,
      streamable: true,
      localFile,
    });
    expect(localCap.sourceKind).toBe('local');
    expect(localCap.originPolicy).toBe('blob');
    expect(localCap.mode).toBe('pitch-worklet');
    expect(localCap.canPitchShift).toBe(true);
    expect(localCap.guaranteedPitchShift).toBe(true);
    expect(localCap.requiresCorsProbe).toBe(false);
    expect(localCap.redirectToVideoKaraoke).toBe(false);

    // 2. All 12 bundled Incompetech tracks -> 100% same-origin (/music/incompetech/USUAN*.mp3)
    expect(BUNDLED_KARAOKE_INCOMPETECH_TRACKS).toHaveLength(12);
    for (const bundled of BUNDLED_KARAOKE_INCOMPETECH_TRACKS) {
      const cap = getKaraokePitchCapability(bundled);
      expect(cap.sourceKind).toBe('incompetech');
      expect(cap.originPolicy).toBe('same-origin');
      expect(cap.canPitchShift).toBe(true);
      expect(cap.guaranteedPitchShift).toBe(true);
      expect(cap.requiresCorsProbe).toBe(false);
      expect(cap.resolvedStreamUrl).toMatch(/^\/music\/incompetech\/USUAN\d{7}\.mp3$/);
      expect(cap.analytics_allowed).toBe(false);
    }

    // Even if an openCatalog shelf track carries external https://incompetech.com/ stream_url, bundled ISRC resolves to same-origin
    const catalogMorning: Track = {
      id: 'incompetech:USUAN2300003',
      provider: 'incompetech',
      title: 'Morning',
      artist: 'Kevin MacLeod',
      duration_ms: 153_000,
      source_url: 'https://incompetech.com/music/royalty-free/index.html?isrc=USUAN2300003',
      stream_url: 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Morning.mp3',
      artwork_url: null,
      streamable: true,
      analytics_allowed: false,
    };
    const morningCap = getKaraokePitchCapability(catalogMorning);
    expect(morningCap.originPolicy).toBe('same-origin');
    expect(morningCap.resolvedStreamUrl).toBe('/music/incompetech/USUAN2300003.mp3');

    // 3. Jamendo & Audius external streams -> require CORS probe with automatic fail-soft
    const jamendoTrack: Track = {
      id: 'jamendo:192837',
      provider: 'jamendo',
      title: 'Indie Sunrise',
      artist: 'Studio Band',
      duration_ms: 205_000,
      source_url: 'https://www.jamendo.com/track/192837',
      stream_url: 'https://prod-1.storage.jamendo.com/?trackid=192837&format=mp31',
      artwork_url: null,
      streamable: true,
    };
    const jamendoCap = getKaraokePitchCapability(jamendoTrack);
    expect(jamendoCap.sourceKind).toBe('jamendo');
    expect(jamendoCap.mode).toBe('cors-failsoft');
    expect(jamendoCap.requiresCorsProbe).toBe(true);
    expect(jamendoCap.failSoftNativePlayback).toBe(true);
    expect(jamendoCap.canPitchShift).toBe(true);

    const audiusTrack: Track = {
      id: 'audius:abc12',
      provider: 'audius',
      title: 'Neon Drift',
      artist: 'Synth Producer',
      duration_ms: 198_000,
      source_url: 'https://audius.co/synth/neon-drift',
      stream_url: 'https://discoveryprovider.audius.co/v1/tracks/abc12/stream',
      artwork_url: null,
      streamable: true,
    };
    const audiusCap = getKaraokePitchCapability(audiusTrack);
    expect(audiusCap.sourceKind).toBe('audius');
    expect(audiusCap.mode).toBe('cors-failsoft');
    expect(audiusCap.requiresCorsProbe).toBe(true);
    expect(audiusCap.failSoftNativePlayback).toBe(true);

    // 4. YouTube track -> redirects to public Video Karaoke mode with analytics_allowed: false & streamable: false
    const youtubeTrack: Track = {
      id: 'yt-Zzn9-ATB9aU',
      provider: 'youtube',
      youtube_id: 'Zzn9-ATB9aU',
      title: 'Nàng Thơ',
      artist: 'Hoàng Dũng',
      duration_ms: 254_000,
      source_url: 'https://www.youtube.com/watch?v=Zzn9-ATB9aU',
      artwork_url: 'https://i.ytimg.com/vi/Zzn9-ATB9aU/hqdefault.jpg',
      streamable: false,
      analytics_allowed: false,
    };
    const ytCap = getKaraokePitchCapability(youtubeTrack);
    expect(ytCap.sourceKind).toBe('youtube');
    expect(ytCap.mode).toBe('video-karaoke');
    expect(ytCap.canPitchShift).toBe(false);
    expect(ytCap.redirectToVideoKaraoke).toBe(true);
    expect(ytCap.analytics_allowed).toBe(false);
    expect(ytCap.streamable).toBe(false);
  });

  it('clamps semitones [-6, 6], computes 2^(semitones/12), clamps LRC offset [-2.0, 2.0], and normalizes karaoke queries', () => {
    expect(clampSemitones(-12)).toBe(-6);
    expect(clampSemitones(-6)).toBe(-6);
    expect(clampSemitones(-0)).toBe(0);
    expect(clampSemitones(3)).toBe(3);
    expect(clampSemitones(9)).toBe(6);
    expect(clampSemitones(Number.NaN)).toBe(0);

    expect(semitonesToPitchRatio(0)).toBeCloseTo(1, 8);
    expect(semitonesToPitchRatio(6)).toBeCloseTo(Math.SQRT2, 6);
    expect(semitonesToPitchRatio(-6)).toBeCloseTo(1 / Math.SQRT2, 6);
    expect(semitonesToPitchRatio(2)).toBeCloseTo(Math.pow(2, 2 / 12), 6);
    expect(semitonesToPitchRatio(-3)).toBeCloseTo(Math.pow(2, -3 / 12), 6);

    expect(clampLrcOffset(-4.2)).toBe(-2.0);
    expect(clampLrcOffset(-1.26)).toBe(-1.3);
    expect(clampLrcOffset(-0)).toBe(0);
    expect(clampLrcOffset(0.84)).toBe(0.8);
    expect(clampLrcOffset(3.7)).toBe(2.0);
    expect(clampLrcOffset(Number.POSITIVE_INFINITY)).toBe(0);

    expect(normalizeKaraokeSearchQuery('Nàng Thơ Hoàng Dũng')).toBe('Nàng Thơ Hoàng Dũng karaoke beat');
    expect(normalizeKaraokeSearchQuery('  Nàng Thơ   KARAOKE tone nam ')).toBe('Nàng Thơ KARAOKE tone nam');
    expect(normalizeKaraokeSearchQuery('   ')).toBe('');
  });

  it('fails soft cleanly in happy-dom when AudioWorklet is unavailable without throwing or losing playback controls', async () => {
    const onBeforePlay = vi.fn();
    const createAudioContext = vi.fn(() => null);
    const createdElements: HTMLAudioElement[] = [];

    const engine = new KaraokeAudioEngine({
      onBeforePlay,
      createAudioContext,
      createAudioElement: () => {
        const el = document.createElement('audio');
        el.play = vi.fn().mockResolvedValue(undefined);
        el.pause = vi.fn();
        createdElements.push(el);
        return el;
      },
    });

    const bundled = BUNDLED_KARAOKE_INCOMPETECH_TRACKS[0]!;
    await engine.loadTrack(bundled, { autoplay: false });

    expect(createAudioContext).not.toHaveBeenCalled();
    expect(engine.getSnapshot().dspStatus).toBe('idle');
    expect(engine.getSnapshot().track?.id).toBe(bundled.id);

    await engine.play();
    expect(createAudioContext).toHaveBeenCalledTimes(1);
    expect(engine.getSnapshot().dspStatus).toBe('worklet-unavailable');
    expect(onBeforePlay).toHaveBeenCalledTimes(1);
    expect(engine.getSnapshot().playing).toBe(true);

    engine.setSemitones(4);
    expect(engine.getSnapshot().semitones).toBe(4);
    expect(engine.getSnapshot().pitchRatio).toBeCloseTo(Math.pow(2, 4 / 12), 6);

    engine.resetPitch();
    expect(engine.getSnapshot().semitones).toBe(0);

    engine.seek(42.5);
    expect(engine.getSnapshot().currentTime).toBe(42.5);

    await engine.destroy();
    expect(engine.getSnapshot().playing).toBe(false);
    expect(engine.getSnapshot().dspStatus).toBe('idle');
  });

  it('automatically falls back to native non-CORS playback when an external stream rejects crossOrigin="anonymous"', async () => {
    const createdElements: HTMLAudioElement[] = [];

    class FakeAudioWorkletNode {
      parameters = new Map([
        ['semitones', { setValueAtTime: vi.fn() }],
        ['vocalCut', { setValueAtTime: vi.fn() }],
        ['bypass', { setValueAtTime: vi.fn() }],
      ]);
      port = { postMessage: vi.fn() };
      connect = vi.fn();
      disconnect = vi.fn();
    }
    vi.stubGlobal('AudioWorkletNode', FakeAudioWorkletNode);

    const fakeCtx = {
      state: 'running',
      currentTime: 0,
      destination: {},
      audioWorklet: {
        addModule: vi.fn().mockResolvedValue(undefined),
      },
      createGain: () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }),
      createMediaElementSource: () => ({ connect: vi.fn(), disconnect: vi.fn() }),
      resume: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    } as unknown as AudioContext;

    const engine = new KaraokeAudioEngine({
      createAudioContext: () => fakeCtx,
      createAudioElement: () => {
        const el = document.createElement('audio');
        el.play = vi.fn().mockResolvedValue(undefined);
        el.pause = vi.fn();
        createdElements.push(el);
        return el;
      },
    });

    const audiusTrack: Track = {
      id: 'audius:cors-blocked',
      provider: 'audius',
      title: 'Creator Node Track',
      artist: 'Audius Artist',
      duration_ms: 200_000,
      source_url: 'https://audius.co/artist/track',
      stream_url: 'https://creatornode99.audius.co/tracks/stream/cors-blocked',
      artwork_url: null,
      streamable: true,
    };

    await engine.loadTrack(audiusTrack, { autoplay: true });
    expect(createdElements).toHaveLength(1);
    expect(createdElements[0]!.crossOrigin).toBe('anonymous');

    // Simulate browser CORS media load error on the anonymous element
    createdElements[0]!.dispatchEvent(new Event('error'));

    expect(createdElements).toHaveLength(2);
    expect(createdElements[1]!.getAttribute('crossorigin')).toBeNull();
    expect(engine.getSnapshot().dspStatus).toBe('cors-fallback');
    expect(engine.getSnapshot().statusMessage).toBe(CORS_FALLBACK_STATUS_MESSAGE);
    expect(engine.getSnapshot().error).toBeNull();

    await engine.destroy();
  });

  it('defers createAudioContext() on loadTrack({ autoplay: false }) until play() and preserves pre-selected pitch/vocalCut & CORS fail-soft', async () => {
    const createdElements: HTMLAudioElement[] = [];
    const portMessages: unknown[] = [];

    class FakeAudioWorkletNode {
      parameters = new Map([
        ['semitones', { setValueAtTime: vi.fn() }],
        ['vocalCut', { setValueAtTime: vi.fn() }],
        ['bypass', { setValueAtTime: vi.fn() }],
      ]);
      port = {
        postMessage: vi.fn((msg: unknown) => {
          portMessages.push(msg);
        }),
      };
      connect = vi.fn();
      disconnect = vi.fn();
    }
    vi.stubGlobal('AudioWorkletNode', FakeAudioWorkletNode);

    const createMediaElementSource = vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() }));
    const fakeCtx = {
      state: 'running',
      currentTime: 0,
      destination: {},
      audioWorklet: {
        addModule: vi.fn().mockResolvedValue(undefined),
      },
      createGain: () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }),
      createMediaElementSource,
      resume: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
    } as unknown as AudioContext;

    const createAudioContext = vi.fn(() => fakeCtx);

    const engine = new KaraokeAudioEngine({
      createAudioContext,
      createAudioElement: () => {
        const el = document.createElement('audio');
        el.play = vi.fn().mockResolvedValue(undefined);
        el.pause = vi.fn();
        createdElements.push(el);
        return el;
      },
    });

    const bundled = BUNDLED_KARAOKE_INCOMPETECH_TRACKS[0]!;
    await engine.loadTrack(bundled, { autoplay: false });

    // No AudioContext created at mount/preload before user gesture
    expect(createAudioContext).not.toHaveBeenCalled();
    expect(createdElements).toHaveLength(1);
    expect(createdElements[0]!.src).toContain('/music/incompetech/');
    expect(engine.getSnapshot().dspStatus).toBe('idle');

    // User adjusts pitch & vocal cut before clicking Play
    engine.setSemitones(3);
    engine.toggleVocalCut();
    expect(createAudioContext).not.toHaveBeenCalled();
    expect(engine.getSnapshot().semitones).toBe(3);
    expect(engine.getSnapshot().vocalCut).toBe(0.85);

    // First Play gesture initializes AudioContext + AudioWorklet + MediaElementSource and syncs pre-selected DSP params
    await engine.play();
    expect(createAudioContext).toHaveBeenCalledTimes(1);
    expect(createMediaElementSource).toHaveBeenCalledTimes(1);
    expect(createMediaElementSource).toHaveBeenCalledWith(createdElements[0]);
    expect(engine.getSnapshot().playing).toBe(true);
    expect(engine.getSnapshot().dspStatus).toBe('worklet-active');
    expect(portMessages).toContainEqual({
      type: 'set-params',
      semitones: 3,
      vocalCut: 0.85,
      bypass: false,
    });

    // External track with deferred preload also preserves CORS fail-soft upon error
    await engine.destroy();
    const engine2 = new KaraokeAudioEngine({
      createAudioContext,
      createAudioElement: () => {
        const el = document.createElement('audio');
        el.play = vi.fn().mockResolvedValue(undefined);
        el.pause = vi.fn();
        createdElements.push(el);
        return el;
      },
    });
    const externalTrack: Track = {
      id: 'jamendo:deferred-cors',
      provider: 'jamendo',
      title: 'Deferred External',
      artist: 'Jamendo Artist',
      duration_ms: 180_000,
      source_url: 'https://www.jamendo.com/track/1',
      stream_url: 'https://prod-1.storage.jamendo.com/?trackid=1&format=mp31',
      artwork_url: null,
      streamable: true,
    };
    await engine2.loadTrack(externalTrack, { autoplay: false });
    expect(createAudioContext).toHaveBeenCalledTimes(1); // still 1 from first engine, not called for engine2 yet
    await engine2.play();
    expect(createAudioContext).toHaveBeenCalledTimes(2);
    createdElements[1]!.dispatchEvent(new Event('error'));
    expect(engine2.getSnapshot().dspStatus).toBe('cors-fallback');
    expect(createdElements[2]!.getAttribute('crossorigin')).toBeNull();

    await engine2.destroy();
  });
});
