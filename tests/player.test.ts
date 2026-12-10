import { beforeEach, it, expect, vi } from 'vitest';
import type { CaptureContext } from '../apps/web/src/analytics/client';
const { captured } = vi.hoisted(() => ({ captured: [] as [string, string, CaptureContext, Record<string, unknown>][] }));
vi.mock('../apps/web/src/analytics/client', () => ({
    capture: (...args: typeof captured[number]) => captured.push(args), flush: async () => { },
    getUserGroup: () => 'internal_dogfood', getTrackingRevision: () => 1, isTrackingEnabled: () => true
}));
import { PlayerEngine } from '../apps/web/src/player/engine';
import { getOpenCatalogTrack, openCatalogShelves, searchOpenCatalog } from '../apps/web/src/data/openCatalog';
import { checkTrackAvailability } from '../apps/web/src/player/trackAvailability';
import { bundledIncompetechStream, type Track } from '@swmusic/contracts';

class FakeAudio extends EventTarget {
    static instances: FakeAudio[] = [];
    currentTime = 0; paused = true; ended = false; seeking = false; readyState = 4; volume = 1; src = ''; error = null;
    constructor() { super(); FakeAudio.instances.push(this); }
    async play() { this.paused = false; this.dispatchEvent(new Event('playing')); }
    pause() { this.paused = true; this.dispatchEvent(new Event('pause')); }
    load() { } removeAttribute() { }
}
const track = (id: string): Track => ({
    id, title: id, artist: 'Artist', duration_ms: 180000, source_url: 'https://audius.co/a/b', artwork_url: null, streamable: true,
    provider: 'audius', stream_url: `https://api.audius.co/v1/tracks/${encodeURIComponent(id)}/stream`, analytics_allowed: true
});

beforeEach(() => { captured.length = 0; FakeAudio.instances = []; vi.stubGlobal('Audio', FakeAudio); });

it('rejects a YouTube track in the native audio engine even when it has a stream URL', async () => {
    const engine = new PlayerEngine();
    await engine.load({ ...track('external'), provider: 'youtube', youtube_id: 'zoEtcR5EW08' });
    expect(engine.getSnapshot().track?.id).toBe('external');
    expect(engine.getSnapshot().phase).toBe('error');
    expect(FakeAudio.instances).toHaveLength(1);
    expect(FakeAudio.instances[0].src).toBe('');
    expect(captured).toEqual([]);
    engine.clear();
});

it('reuses a singleton audio element across tracks to prevent mobile autoplay blocking', async () => {
    const engine = new PlayerEngine();
    await engine.load(track('old'));
    expect(FakeAudio.instances).toHaveLength(1);
    const audio = FakeAudio.instances[0];

    await engine.load(track('new'), 'user_next');
    // Singleton must be preserved so mobile user-gesture blessing is not lost
    expect(FakeAudio.instances).toHaveLength(1);
    expect(audio.src).toContain('new');

    const ended = captured.find(e => e[0] === 'play_ended');
    expect(ended?.[2]).toMatchObject({ provider: 'audius', providerTrackId: 'old' });
    expect(ended?.[3]).toMatchObject({ reason: 'user_next' });

    const starts = captured.filter(e => e[0] === 'play_started');
    expect(starts).toHaveLength(2);
    expect(starts[0][1]).not.toBe(starts[1][1]);
});

it('preserves volume set before first load when new Audio element is created', async () => {
    const engine = new PlayerEngine();
    engine.volume(0.2);
    await engine.load(track('vol-test'));
    expect(FakeAudio.instances).toHaveLength(1);
    expect(FakeAudio.instances[0].volume).toBe(0.2);
    engine.clear();
});

it('auto-advances to next track on natural_end when transport handler is registered', async () => {
    const engine = new PlayerEngine();
    let nextCalled = false;
    engine.setTransportHandlers(() => { nextCalled = true; });
    await engine.load(track('first'));
    const audio = FakeAudio.instances[0];
    audio.dispatchEvent(new Event('ended'));
    expect(nextCalled).toBe(true);
});

it.each([
    'https://mp3l.jamendo.com/?trackid=42',
    'https://prod-1.storage.jamendo.com/?trackid=42&format=mp32',
])('plays the approved Jamendo stream %s and records it only when policy permits', async (stream) => {
    const engine = new PlayerEngine();
    const jamendo = { ...track('jamendo:42'), provider: 'jamendo' as const, stream_url: stream };
    await engine.load({ ...jamendo, analytics_allowed: false });
    expect(FakeAudio.instances[0].src).toBe(stream);
    expect(engine.getSnapshot().playing).toBe(true);
    expect(captured).toEqual([]);
    await engine.load(jamendo);
    expect(captured.find(([type]) => type === 'play_started')?.[2]).toMatchObject({ provider: 'jamendo', providerTrackId: '42', environment: 'dev', isSynthetic: false, userId: null });
    engine.clear();
});

it('plays only canonical entries from the open catalog without enabling telemetry', async () => {
    const engine = new PlayerEngine();
    const known = openCatalogShelves[0].tracks[0];
    const replaced = { ...known, stream_url: 'https://example.test/replaced.mp3', analytics_allowed: true };
    const unknown = { ...replaced, id: 'incompetech:missing' };
    try {
        expect(await checkTrackAvailability(replaced)).toBe(known);
        expect(await checkTrackAvailability(unknown)).toBeNull();
        expect(await checkTrackAvailability({ ...known, provider: 'youtube' })).toBeNull();
        await engine.load(replaced);
        expect(FakeAudio.instances[0].src).toBe(known.stream_url);
        expect(engine.getSnapshot().phase).toBe('playing');
        expect(captured).toEqual([]);
        await engine.load(unknown);
        expect(engine.getSnapshot().phase).toBe('error');
    } finally { engine.clear(); }
});

it('finds the open catalog by song, artist and Vietnamese genre', () => {
    const jazz = openCatalogShelves.find(({ id }) => id.endsWith('_jazz'))!;
    const electric = openCatalogShelves.find(({ id }) => id.endsWith('_electronic'))!;
    expect(searchOpenCatalog('space jazz')[0]?.title).toBe('Space Jazz');
    expect(searchOpenCatalog('DIEN TU')).toEqual(electric.tracks);
    expect(searchOpenCatalog('Jazz')).toEqual(expect.arrayContaining(jazz.tracks));
    expect(searchOpenCatalog('Kevin MacLeod')).toHaveLength(30);
    expect(openCatalogShelves.flatMap(({ tracks }) => tracks).every((track) => getOpenCatalogTrack(track.id) === track)).toBe(true);
});

it('plays the bundled Incompetech file and emits its ISRC only after availability approval', async () => {
    const engine = new PlayerEngine();
    const isrc = 'USUAN2500001';
    const approved: Track = {
        ...track(`incompetech:${isrc}`),
        provider: 'incompetech',
        stream_url: bundledIncompetechStream(isrc),
        source_url: `https://incompetech.com/music/royalty-free/index.html?isrc=${isrc}`,
        license_url: 'https://creativecommons.org/licenses/by/4.0/'
    };
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json({ track: approved }))
        .mockResolvedValueOnce(new Response(null, { status: 404 }))
        .mockResolvedValueOnce(Response.json({ track: { ...approved, stream_url: 'https://example.test/wrong.mp3' } }));
    try {
        const result = await checkTrackAvailability(approved);
        expect(fetch.mock.calls[0][0]).toBe(`/api/tracks/availability?provider=incompetech&id=incompetech%3A${isrc}`);
        expect(result).toEqual(approved);
        await engine.load(result!);
        expect(FakeAudio.instances[0].src).toBe(bundledIncompetechStream(isrc));
        expect(captured.find(([event]) => event === 'play_started')?.[2])
            .toMatchObject({ provider: 'incompetech', providerTrackId: isrc });
        expect(await checkTrackAvailability(approved)).toBeNull();
        expect(await checkTrackAvailability(approved)).toBeNull();
    } finally {
        fetch.mockRestore();
        engine.clear();
    }
});

it('uses an opaque local track ID without exposing a filename or a library key', async () => {
    const engine = new PlayerEngine();
    const localId = crypto.randomUUID();
    const file = new File(['test content'], 'private-name.mp3', { type: 'audio/mpeg' });
    try {
        await engine.load({ ...track('local:["private-name.mp3"]'), localFile: file, analyticsTrackId: localId, provider: undefined });
        expect(captured.find(([type]) => type === 'play_started')?.[2]).toMatchObject({ provider: 'local', providerTrackId: localId });
        expect(JSON.stringify(captured)).not.toContain(file.name);
    } finally { engine.clear(); }
});

it('keeps Pause available while a seek buffers and records the final position', async () => {
    const engine = new PlayerEngine();
    await engine.load(track('seekable'));
    const audio = FakeAudio.instances[0];

    engine.seek(70);
    audio.seeking = true;
    audio.dispatchEvent(new Event('seeking'));
    audio.dispatchEvent(new Event('waiting'));
    expect(engine.getSnapshot()).toMatchObject({ phase: 'buffering', playing: true, position: 70 });

    audio.seeking = false;
    audio.dispatchEvent(new Event('seeked'));
    audio.dispatchEvent(new Event('playing'));
    expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', playing: true, position: 70 });
    const seeks = captured.filter(([type]) => type === 'seek_completed');
    expect(seeks).toHaveLength(1);
    expect(seeks[0][3]).toMatchObject({ from_ms: 0, to_ms: 70000 });
    expect(captured.find(([type]) => type === 'play_resumed')?.[3]).toMatchObject({ resume_reason: 'seek' });

    engine.pause();
    expect(engine.getSnapshot()).toMatchObject({ phase: 'paused', playing: false });
});

it('shows loading until audio plays and offers an explicit retry if autoplay is blocked', async () => {
    const engine = new PlayerEngine();
    let rejectPlay!: (reason: Error) => void;
    const play = vi.spyOn(FakeAudio.prototype, 'play').mockImplementationOnce(() => new Promise<void>((_resolve, reject) => {
        rejectPlay = reject;
    }));
    try {
        expect(engine.getSnapshot().phase).toBe('idle');
        const loading = engine.load(track('delayed'));
        expect(engine.getSnapshot()).toMatchObject({ phase: 'loading', playing: false });
        FakeAudio.instances[0].dispatchEvent(new Event('canplay'));
        expect(engine.getSnapshot().phase).toBe('loading');
        expect(captured.map(([type]) => type)).toEqual(['play_requested']);
        rejectPlay(new DOMException('Gesture needed', 'NotAllowedError'));
        await loading;
        expect(engine.getSnapshot()).toMatchObject({ phase: 'error', playing: false, error: 'Nhấn Phát để tiếp tục nghe.' });
        await engine.toggle();
        expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', playing: true, error: null });
        expect(FakeAudio.instances).toHaveLength(1);
    } finally {
        engine.clear();
        play.mockRestore();
    }
});

it('rejects a foreign Audius stream and tracks only approved Audius telemetry', async () => {
    const engine = new PlayerEngine();
    const source = 'https://api.audius.co/v1/tracks/test/stream?app_name=SWMusicLocal';
    try {
        await engine.load({ ...track('test'), provider: undefined, stream_url: undefined });
        expect(engine.getSnapshot()).toMatchObject({ phase: 'error', playing: false });
        await engine.load({ ...track('test'), provider: 'audius', stream_url: 'https://example.com/stream' });
        expect(engine.getSnapshot()).toMatchObject({ phase: 'error', playing: false });
        await engine.load({ ...track('test'), provider: 'audius', stream_url: source, analytics_allowed: false });
        expect(FakeAudio.instances[0].src).toBe(source);
        expect(captured).toEqual([]);
        await engine.load({ ...track('test'), provider: 'audius', stream_url: source, analytics_allowed: true }, { context_type: 'list', rank: 2 });
        expect(captured.find(([event]) => event === 'play_requested')?.[3]).toMatchObject({ context_type: 'list', rank: 2 });
    } finally { engine.clear(); }
});

it('delegates Media Session play to the app resume guard when registered', async () => {
    const actions = new Map<string, () => void>();
    vi.stubGlobal('navigator', { mediaSession: { setActionHandler: (action: string, handler: () => void) => actions.set(action, handler) } });
    vi.stubGlobal('MediaMetadata', class { });
    const engine = new PlayerEngine();
    const play = vi.fn();
    try {
        engine.setTransportHandlers(undefined, undefined, play);
        await engine.load(track('media-session'));
        actions.get('play')!();
        expect(play).not.toHaveBeenCalled();
        actions.get('pause')!();
        actions.get('play')!();
        expect(play).toHaveBeenCalledExactlyOnceWith();
        expect(engine.getSnapshot().phase).toBe('paused');
    } finally {
        engine.clear();
        vi.unstubAllGlobals();
    }
});

it('separates natural completion from Media Session transport and clears the active session', async () => {
    const actions = new Map<MediaSessionAction, MediaSessionActionHandler | null>();
    const mediaSession = {
        metadata: null,
        playbackState: 'none',
        setActionHandler(action: MediaSessionAction, handler: MediaSessionActionHandler | null) {
            if (action === 'seekto') throw new DOMException('Unsupported media action', 'NotSupportedError');
            actions.set(action, handler);
        }
    };
    vi.stubGlobal('navigator', { mediaSession });
    vi.stubGlobal('MediaMetadata', class {
        constructor(metadata: MediaMetadataInit) { Object.assign(this, metadata); }
    });
    const engine = new PlayerEngine();
    const next = vi.fn();
    const previous = vi.fn();
    const ended = vi.fn();
    const artwork = 'https://example.test/cover.png';
    try {
        engine.setTransportHandlers(next, previous, undefined, ended);
        await engine.load({ ...track('repeatable'), album: 'Album', artwork_url: artwork });
        expect(mediaSession.metadata).toMatchObject({
            title: 'repeatable', artist: 'Artist', album: 'Album', artwork: [{ src: artwork }]
        });
        expect(mediaSession.playbackState).toBe('playing');

        actions.get('nexttrack')!({ action: 'nexttrack' });
        actions.get('previoustrack')!({ action: 'previoustrack' });
        expect(next).toHaveBeenCalledOnce();
        expect(previous).toHaveBeenCalledOnce();
        expect(ended).not.toHaveBeenCalled();

        const audio = FakeAudio.instances[0];
        audio.ended = true;
        audio.dispatchEvent(new Event('ended'));
        audio.dispatchEvent(new Event('ended'));
        expect(ended).toHaveBeenCalledOnce();
        expect(next).toHaveBeenCalledOnce();

        engine.clear();
        expect(mediaSession.metadata).toBeNull();
        expect(mediaSession.playbackState).toBe('none');
        expect(actions.get('nexttrack')).toBeNull();
        expect(actions.get('previoustrack')).toBeNull();
    } finally {
        engine.clear();
        vi.unstubAllGlobals();
    }
});

it('replay after natural end makes a fresh play_id', async () => {
    const engine = new PlayerEngine();
    await engine.load(track('same'));
    const audio = FakeAudio.instances[0];
    audio.ended = true;
    audio.dispatchEvent(new Event('ended'));
    await engine.toggle();
    const requests = captured.filter(e => e[0] === 'play_requested');
    expect(requests).toHaveLength(2);
    expect(requests[0][1]).not.toBe(requests[1][1]);
});

it('propagates dynamic context_type and distinct reasons for user_prev and track_ended', async () => {
    const engine = new PlayerEngine();
    await engine.load(track('song1'), { context_type: 'home_shelf', context_id: 'trending_shelf' });

    const req1 = captured.find((e) => e[0] === 'play_requested' && e[2].providerTrackId === 'song1');
    expect(req1?.[3]).toMatchObject({
        context_type: 'home_shelf',
        context_id: 'trending_shelf',
        track_duration_ms: 180000
    });

    // Switch to song2 via user_prev
    await engine.load(track('song2'), { context_type: 'search_results', context_id: 'lofi_query' }, 'user_prev');

    const end1 = captured.find((e) => e[0] === 'play_ended' && e[2].providerTrackId === 'song1');
    expect(end1?.[3]).toMatchObject({ reason: 'user_prev' });

    const req2 = captured.find((e) => e[0] === 'play_requested' && e[2].providerTrackId === 'song2');
    expect(req2?.[3]).toMatchObject({
        context_type: 'search_results',
        context_id: 'lofi_query',
        track_duration_ms: 180000
    });

    // song2 finishes naturally
    const audio = FakeAudio.instances[0];
    audio.dispatchEvent(new Event('ended'));
    const end2 = captured.find((e) => e[0] === 'play_ended' && e[2].providerTrackId === 'song2');
    expect(end2?.[3]).toMatchObject({ reason: 'track_ended' });
});

it('resumes restored session at exact position without jumping to 0s', async () => {
    const engine = new PlayerEngine();
    const t = track('restore-37');
    engine.restoreTrack(t, 37);
    expect(engine.getSnapshot()).toMatchObject({ phase: 'paused', playing: false, position: 37 });

    await engine.toggle();
    expect(engine.getSnapshot()).toMatchObject({ phase: 'playing', playing: true, position: 37 });
    expect(FakeAudio.instances[0].currentTime).toBe(37);
    engine.clear();
});

it('does not seek to resumed position if user switches to another track during load', async () => {
    const engine = new PlayerEngine();
    const tA = track('trackA');
    const tB = track('trackB');
    engine.restoreTrack(tA, 37);

    // Start toggle for trackA
    const togglePromise = engine.toggle();
    // Immediately switch to trackB while trackA is loading
    await engine.load(tB, 'user_next');
    await togglePromise;

    expect(engine.getSnapshot().track?.id).toBe('trackB');
    // trackB must start at 0s, not 37s
    expect(FakeAudio.instances[0].currentTime).toBe(0);
    engine.clear();
});
