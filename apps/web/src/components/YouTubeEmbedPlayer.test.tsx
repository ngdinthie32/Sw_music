// @vitest-environment happy-dom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {YouTubeEmbedPlayer} from './YouTubeEmbedPlayer';

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('keeps the official video visible and offers a watch link when embedding is denied', async () => {
  const player = {playVideo: vi.fn(), pauseVideo: vi.fn(), destroy: vi.fn()};
  let reportError: ((event: {target: typeof player; data: number}) => void) | undefined;
  vi.stubGlobal('YT', {Player: class {
    constructor(_frame: HTMLIFrameElement, options: {events: {onError: typeof reportError}}) {
      reportError = options.events.onError;
      return player;
    }
  }});
  const close = vi.fn(() => root.render(null));
  await act(async () => root.render(<YouTubeEmbedPlayer selection={{id: 'zepHPnUDROE', title: 'Từng Quen', artist: 'Wren Evans'}}
    onClose={close} queueOpen onPlayback={vi.fn()} controls={{current: null}} />));

  expect(container.querySelector('section.youtube-player')).not.toBeNull();
  const frame = container.querySelector('iframe')!;
  const url = new URL(frame.src);
  expect(url.origin).toBe('https://www.youtube.com');
  expect(url.pathname).toBe('/embed/zepHPnUDROE');
  expect(url.searchParams.get('origin')).toBe(window.location.origin);
  expect(url.searchParams.get('enablejsapi')).toBe('1');
  expect(url.searchParams.has('autoplay')).toBe(false);
  expect(frame.referrerPolicy).toBe('strict-origin-when-cross-origin');
  expect(player.playVideo).not.toHaveBeenCalled();

  expect(reportError).toBeDefined();
  act(() => reportError?.({target: player, data: 150}));
  expect(container.querySelector('[role="status"]')?.textContent).toContain('tắt quyền phát nhúng');
  expect(container.querySelector('a')?.href).toBe('https://www.youtube.com/watch?v=zepHPnUDROE');

  act(() => container.querySelector('button')?.click());
  expect(close).toHaveBeenCalledOnce();
  expect(player.destroy).toHaveBeenCalledOnce();
  expect(container.querySelector('iframe')).toBeNull();
});

it('keeps the queue order, custom labels and position for repeated videos', async () => {
  const queue = ['zepHPnUDROE', 'WgYQhO5D9uk', 'zepHPnUDROE'];
  const player = {
    playVideo: vi.fn(), playVideoAt: vi.fn(), cuePlaylist: vi.fn(), pauseVideo: vi.fn(), destroy: vi.fn(),
    getPlaylist: () => queue, getPlaylistIndex: () => 2, getPlayerState: () => 1,
    getDuration: () => 120, getCurrentTime: () => 24, getVolume: () => 100, isMuted: () => false
  };
  let ready: ((event: {target: typeof player}) => void) | undefined;
  let visible: (() => void) | undefined;
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: (entries: {intersectionRatio: number}[]) => void) {
      visible = () => callback([{intersectionRatio: 1}]);
    }
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal('YT', {Player: class {
    constructor(_frame: HTMLIFrameElement, options: {events: {onReady: typeof ready}}) {
      ready = options.events.onReady;
      return player;
    }
  }});
  const first = {id: queue[0], title: 'Từng Quen', artist: 'Wren Evans'};
  const second = {id: queue[1], title: 'Nghe lại Đôi Mươi', customTitle: true};
  vi.stubGlobal('fetch', vi.fn(async () => Response.json({track: {title: 'ĐÔI MƯƠI', artist: 'Hoàng Dũng'}})));
  const controlsRef = { current: null as any };
  await act(async () => root.render(<YouTubeEmbedPlayer selection={{...first, queue: [first, second, first], queueName: 'Playlist cá nhân'}}
    onClose={vi.fn()} queueOpen onPlayback={vi.fn()} controls={controlsRef} />));
  await act(async () => ready?.({target: player}));
  act(() => controlsRef.current?.playAt(2, { skipPlaybackCall: true }));
  act(() => visible?.());

  const rows = [...container.querySelectorAll<HTMLButtonElement>('.youtube-queue-list button')];
  expect(rows.map(row => row.querySelector('strong')?.textContent)).toEqual(['Từng Quen', 'Nghe lại Đôi Mươi', 'Từng Quen']);
  expect(rows[1].querySelector('small')?.textContent).toBe('Hoàng Dũng');
  expect(container.querySelector('#youtube-queue header p')?.textContent).toBe('Playlist cá nhân');
  expect(rows[2].getAttribute('aria-current')).toBe('true');
  act(() => rows[0].click());
  expect(player.playVideoAt).toHaveBeenLastCalledWith(0);
});

async function mountBlockedPlaylist(continuous = false) {
  vi.useFakeTimers();
  let queue = ['zepHPnUDROE', 'zepHPnUDROE', 'WgYQhO5D9uk', 'I-Y4kN5LXy8'];
  let slot = 0;
  let state = -1;
  const player = {
    playVideo: vi.fn(), playVideoAt: vi.fn(), cuePlaylist: vi.fn(), pauseVideo: vi.fn(), destroy: vi.fn(),
    loadPlaylist: vi.fn((ids: string[], startIndex: number, _startSeconds: number) => {queue = ids; slot = startIndex;}),
    getPlaylist: () => queue, getPlaylistIndex: () => slot, getPlayerState: () => state,
    getDuration: () => 0, getCurrentTime: () => 0, getVolume: () => 100, isMuted: () => false
  };
  type Events = {
    onReady: (event: {target: typeof player}) => void;
    onError: (event: {target: typeof player; data: number}) => void;
    onStateChange: (event: {target: typeof player; data: number}) => void;
  };
  let events: Events;
  let showFrame: (() => void) | undefined;
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: (entries: {intersectionRatio: number}[]) => void) {
      showFrame = () => callback([{intersectionRatio: 1}]);
    }
    observe() {}
    disconnect() {}
  });
  vi.stubGlobal('YT', {Player: class {
    constructor(_frame: HTMLIFrameElement, options: {events: Events}) {
      events = options.events;
      return player;
    }
  }});
  const controlsRef = { current: null as any };
  const videos = queue.map((id, index) => ({id, title: `Bài ${index + 1}`, artist: 'Nghệ sĩ'}));
  const pool = [{id: 'hjYOanJelUs', title: 'Vạn Sự Như Ý', artist: 'Trúc Nhân'}, ...videos];
  await act(async () => root.render(<YouTubeEmbedPlayer selection={{...videos[0], queue: videos}}
    onClose={vi.fn()} queueOpen onPlayback={vi.fn()} controls={controlsRef}
    autoplayPool={continuous ? pool : undefined} />));
  act(() => events.onReady({target: player}));
  act(() => showFrame?.());
  return {
    calls: player.playVideoAt,
    loads: player.loadPlaylist,
    at: (index: number) => { slot = index; controlsRef.current?.playAt?.(index, { skipPlaybackCall: true }); },
    playing: () => act(() => {state = 1; events.onStateChange({target: player, data: state});}),
    ended: () => act(() => {state = 0; events.onStateChange({target: player, data: state});}),
    block: (code: number) => act(() => {state = -1; events.onError({target: player, data: code});}),
    advanceTime: (ms: number) => act(() => {vi.advanceTimersByTime(ms);})
  };
}

it('continues at the last song in the same visible player without loadPlaylist and honors the toggle', async () => {
  const playlist = await mountBlockedPlaylist(true);
  const frame = container.querySelector('iframe');
  playlist.playing();
  playlist.ended();
  expect(playlist.loads).not.toHaveBeenCalled();
  playlist.at(3);
  playlist.playing();
  playlist.ended();
  expect(playlist.loads).not.toHaveBeenCalled();
  expect(container.querySelector('iframe')).toBe(frame);
  const itemsText = [...container.querySelectorAll('.youtube-queue-list strong')].map((el) => el.textContent);
  expect(itemsText).toContain('Vạn Sự Như Ý');

  const toggle = container.querySelector<HTMLButtonElement>('.youtube-queue-continuous')!;
  expect(toggle.getAttribute('aria-pressed')).toBe('true');
  act(() => toggle.click());
  playlist.at(3);
  playlist.playing();
  playlist.ended();
  expect(playlist.loads).not.toHaveBeenCalled();
  expect(toggle.getAttribute('aria-pressed')).toBe('false');
});

it('refills proactively when the final song is blocked and excludes that ID when skipping', async () => {
  const playlist = await mountBlockedPlaylist(true);
  playlist.at(3);
  playlist.block(150);
  playlist.advanceTime(1250);
  expect(playlist.loads).not.toHaveBeenCalled();
  expect(playlist.calls).toHaveBeenCalledWith(4);
  const listTitles = [...container.querySelectorAll('.youtube-queue-list strong')].map((el) => el.textContent);
  expect(listTitles).toContain('Vạn Sự Như Ý');
});

it('deduplicates embed errors by queue position and stops after two consecutive automatic skips', async () => {
  const playlist = await mountBlockedPlaylist();
  playlist.block(150);
  playlist.block(101);
  playlist.advanceTime(1249);
  expect(playlist.calls).not.toHaveBeenCalled();
  playlist.advanceTime(1);
  expect(playlist.calls.mock.calls).toEqual([[1]]);

  playlist.at(1);
  playlist.block(101);
  playlist.advanceTime(1250);
  expect(playlist.calls.mock.calls).toEqual([[1], [2]]);

  playlist.at(2);
  playlist.block(150);
  playlist.advanceTime(1250);
  expect(playlist.calls.mock.calls).toEqual([[1], [2]]);
  expect(container.querySelector('.youtube-embed-fallback')?.textContent).toContain('Đã dừng tự chuyển');
  playlist.playing();
  playlist.block(150);
  playlist.advanceTime(1250);
  expect(playlist.calls.mock.calls).toEqual([[1], [2], [3]]);
});

it('respects a request to stay and avoids skipping if YouTube has already changed the index', async () => {
  const playlist = await mountBlockedPlaylist();
  playlist.block(150);
  const actions = [...container.querySelectorAll<HTMLButtonElement>('.youtube-embed-fallback button')];
  act(() => actions.find((button) => button.textContent === 'Ở lại bài này')?.click());
  playlist.advanceTime(1250);
  expect(playlist.calls).not.toHaveBeenCalled();

  act(() => actions.find((button) => button.textContent?.includes('Bài tiếp theo'))?.click());
  expect(playlist.calls.mock.calls).toEqual([[1]]);
  playlist.at(1);
  playlist.block(150);
  playlist.at(2);
  playlist.advanceTime(1250);
  expect(playlist.calls.mock.calls).toEqual([[1]]);

  playlist.block(153);
  playlist.advanceTime(1250);
  expect(playlist.calls.mock.calls).toEqual([[1]]);
  playlist.at(3);
  playlist.block(150);
  playlist.advanceTime(1250);
  expect(playlist.calls.mock.calls).toEqual([[1]]);
  expect(container.querySelector('.youtube-embed-fallback button')).toBeNull();
});

it('advances sequentially on rapid multiple next clicks without transition lock and calls loadVideoById', async () => {
  const queue = ['zepHPnUDROE', 'WgYQhO5D9uk', 'I-Y4kN5LXy8', 'J-123456789'];
  let slot = 0;
  const player = {
    playVideo: vi.fn(),
    playVideoAt: vi.fn((idx: number) => { slot = idx; }),
    loadVideoById: vi.fn((_id: string) => {}),
    cuePlaylist: vi.fn(),
    pauseVideo: vi.fn(),
    destroy: vi.fn(),
    getPlaylist: () => queue,
    getPlaylistIndex: () => slot,
    getPlayerState: () => 1,
    getDuration: () => 180,
    getCurrentTime: () => 10,
    getVolume: () => 100,
    isMuted: () => false
  };
  let ready: ((event: {target: typeof player}) => void) | undefined;
  vi.stubGlobal('YT', {Player: class {
    constructor(_frame: HTMLIFrameElement, options: {events: {onReady: typeof ready}}) {
      ready = options.events.onReady;
      return player;
    }
  }});
  const playbackUpdates: any[] = [];
  const controlsRef = { current: null as any };
  const videos = queue.map((id, index) => ({id, title: `Bài ${index + 1}`, artist: 'Nghệ sĩ'}));

  await act(async () => root.render(<YouTubeEmbedPlayer
    selection={{ ...videos[0], queue: videos }}
    onClose={vi.fn()}
    queueOpen={true}
    onPlayback={(state) => playbackUpdates.push(state)}
    controls={controlsRef}
    audioOnly={true}
  />));

  await act(async () => ready?.({ target: player }));

  expect(controlsRef.current).toBeDefined();

  // Bấm controls.next() 3 lần liên tiếp trong < 100ms
  act(() => {
    controlsRef.current.next();
    controlsRef.current.next();
    controlsRef.current.next();
  });

  // Nhảy đúng tới bài thứ 3 (index 3 trong mảng 0..3)
  expect(player.loadVideoById).toHaveBeenCalledTimes(3);
  expect(player.loadVideoById).toHaveBeenLastCalledWith('J-123456789');

  // Check that onPlayback was called with live queue
  const queueUpdate = playbackUpdates.find((u) => Array.isArray(u.queue));
  expect(queueUpdate).toBeDefined();
  expect(queueUpdate.queue.length).toBe(4);
});

it('exposes playback errors with proper codes and video URLs to onPlayback callback', async () => {
  const queue = ['zepHPnUDROE', 'WgYQhO5D9uk'];
  const player = {
    playVideo: vi.fn(), playVideoAt: vi.fn(), cuePlaylist: vi.fn(), pauseVideo: vi.fn(), destroy: vi.fn(),
    getPlaylist: () => queue, getPlaylistIndex: () => 0, getPlayerState: () => -1,
    getDuration: () => 0, getCurrentTime: () => 0, getVolume: () => 100, isMuted: () => false
  };
  let reportError: ((event: {target: typeof player; data: number}) => void) | undefined;
  vi.stubGlobal('YT', {Player: class {
    constructor(_frame: HTMLIFrameElement, options: {events: {onError: typeof reportError}}) {
      reportError = options.events.onError;
      return player;
    }
  }});
  const playbackUpdates: any[] = [];
  const videos = queue.map((id, index) => ({id, title: `Bài ${index + 1}`, artist: 'Nghệ sĩ'}));

  await act(async () => root.render(<YouTubeEmbedPlayer
    selection={{ ...videos[0], queue: videos }}
    onClose={vi.fn()}
    queueOpen={false}
    onPlayback={(state) => playbackUpdates.push(state)}
    controls={{ current: null }}
    audioOnly={true}
  />));

  // Trigger error 150 (embed blocked)
  act(() => reportError?.({ target: player, data: 150 }));

  const lastUpdate = playbackUpdates[playbackUpdates.length - 1];
  expect(lastUpdate).toBeDefined();
  expect(lastUpdate.errorCode).toBe(150);
  expect(lastUpdate.error).toContain('không cho phát nhúng');
  expect(lastUpdate.blockedUrl).toBe('https://www.youtube.com/watch?v=zepHPnUDROE');
});

it('does not send -1 or call playVideoAt(-1) when previous() is called at index = 0', async () => {
  const queue = ['zepHPnUDROE', 'WgYQhO5D9uk'];
  const player = {
    playVideo: vi.fn(), playVideoAt: vi.fn(), cuePlaylist: vi.fn(), pauseVideo: vi.fn(), destroy: vi.fn(),
    getPlaylist: () => queue, getPlaylistIndex: () => 0, getPlayerState: () => 1,
    getDuration: () => 120, getCurrentTime: () => 10, getVolume: () => 100, isMuted: () => false
  };
  let ready: ((event: {target: typeof player}) => void) | undefined;
  vi.stubGlobal('YT', {Player: class {
    constructor(_frame: HTMLIFrameElement, options: {events: {onReady: typeof ready}}) {
      ready = options.events.onReady;
      return player;
    }
  }});
  const controlsRef = { current: null as any };
  const videos = queue.map((id, index) => ({id, title: `Bài ${index + 1}`, artist: 'Nghệ sĩ'}));

  await act(async () => root.render(<YouTubeEmbedPlayer
    selection={{ ...videos[0], queue: videos }}
    onClose={vi.fn()}
    queueOpen={true}
    onPlayback={vi.fn()}
    controls={controlsRef}
    audioOnly={true}
  />));

  await act(async () => ready?.({ target: player }));
  expect(controlsRef.current).toBeDefined();

  // At index 0, previous() should safely no-op and never call playVideoAt(-1)
  act(() => controlsRef.current.previous());
  expect(player.playVideoAt).not.toHaveBeenCalledWith(-1);
});

it('preserves React-managed queue and does not let iframe poll overwrite synced queue', async () => {
  const queue = ['zepHPnUDROE', 'WgYQhO5D9uk'];
  const player = {
    playVideo: vi.fn(), playVideoAt: vi.fn(), cuePlaylist: vi.fn(), pauseVideo: vi.fn(), destroy: vi.fn(),
    getPlaylist: () => queue, getPlaylistIndex: () => 0, getPlayerState: () => 1,
    getDuration: () => 120, getCurrentTime: () => 10, getVolume: () => 100, isMuted: () => false
  };
  let ready: ((event: {target: typeof player}) => void) | undefined;
  vi.stubGlobal('YT', {Player: class {
    constructor(_frame: HTMLIFrameElement, options: {events: {onReady: typeof ready}}) {
      ready = options.events.onReady;
      return player;
    }
  }});
  const playbackUpdates: any[] = [];
  const controlsRef = { current: null as any };
  const videos = queue.map((id, index) => ({id, title: `Bài ${index + 1}`, artist: 'Nghệ sĩ'}));

  await act(async () => root.render(<YouTubeEmbedPlayer
    selection={{ ...videos[0], queue: videos }}
    onClose={vi.fn()}
    queueOpen={true}
    onPlayback={(state) => playbackUpdates.push(state)}
    controls={controlsRef}
    audioOnly={true}
  />));

  await act(async () => ready?.({ target: player }));

  // Simulate updating queue from React via syncQueue (e.g. user added track 3)
  const updatedQueue = [
    ...videos,
    { id: 'I-Y4kN5LXy8', title: 'Bài 3 mới thêm', artist: 'Nghệ sĩ mới' }
  ];

  act(() => {
    controlsRef.current?.syncQueue?.(updatedQueue);
  });

  // Verify that live queue emitted to onPlayback has 3 items
  const lastQueue = playbackUpdates.filter((u) => Array.isArray(u.queue)).pop()?.queue;
  expect(lastQueue).toBeDefined();
  expect(lastQueue.length).toBe(3);
  expect(lastQueue[2].id).toBe('I-Y4kN5LXy8');
});

it('guards previous() at index 0 and does not pass negative index or call playVideoAt(-1)', async () => {
  const queue = ['zepHPnUDROE', 'WgYQhO5D9uk'];
  const player = {
    playVideo: vi.fn(), playVideoAt: vi.fn(), cuePlaylist: vi.fn(), pauseVideo: vi.fn(), destroy: vi.fn(),
    getPlaylist: () => queue, getPlaylistIndex: () => 0, getPlayerState: () => 1,
    getDuration: () => 120, getCurrentTime: () => 10, getVolume: () => 100, isMuted: () => false
  };
  let ready: ((event: {target: typeof player}) => void) | undefined;
  vi.stubGlobal('YT', {Player: class {
    constructor(_frame: HTMLIFrameElement, options: {events: {onReady: typeof ready}}) {
      ready = options.events.onReady;
      return player;
    }
  }});
  const controlsRef = { current: null as any };
  const videos = queue.map((id, index) => ({id, title: `Bài ${index + 1}`, artist: 'Nghệ sĩ'}));

  await act(async () => root.render(<YouTubeEmbedPlayer
    selection={{ ...videos[0], queue: videos }}
    onClose={vi.fn()}
    queueOpen={true}
    onPlayback={vi.fn()}
    controls={controlsRef}
    audioOnly={true}
  />));

  await act(async () => ready?.({ target: player }));

  act(() => {
    controlsRef.current?.previous();
  });

  // Must not call playVideoAt with -1
  expect(player.playVideoAt).not.toHaveBeenCalledWith(-1);
});

it('polls progress at 120ms only when playing and position changes >= 0.04s without spamming static clocks', async () => {
  vi.useFakeTimers();
  let currentTime = 5.0;
  let duration = 200;
  let state = 1;
  const player = {
    playVideo: vi.fn(),
    playVideoAt: vi.fn(),
    cuePlaylist: vi.fn(),
    pauseVideo: vi.fn(),
    destroy: vi.fn(),
    seekTo: vi.fn(),
    getPlaylist: () => ['zepHPnUDROE'],
    getPlaylistIndex: () => 0,
    getPlayerState: () => state,
    getDuration: () => duration,
    getCurrentTime: () => currentTime,
    getVolume: () => 100,
    isMuted: () => false,
  };
  let ready: ((event: { target: typeof player }) => void) | undefined;
  vi.stubGlobal('YT', {
    Player: class {
      constructor(_frame: HTMLIFrameElement, options: { events: { onReady: typeof ready } }) {
        ready = options.events.onReady;
        return player;
      }
    },
  });

  const patches: Array<Record<string, unknown>> = [];
  const controlsRef = { current: null as any };
  await act(async () =>
    root.render(
      <YouTubeEmbedPlayer
        selection={{ id: 'zepHPnUDROE', title: 'Từng Quen', artist: 'Wren Evans' }}
        onClose={vi.fn()}
        queueOpen={false}
        onPlayback={(patch) => patches.push(patch)}
        controls={controlsRef}
        audioOnly={true}
      />,
    ),
  );

  act(() => ready?.({ target: player }));
  patches.length = 0;

  // Static clock (delta < 0.04s): 120ms fast poll emits 0 updates before 750ms sync
  act(() => {
    vi.advanceTimersByTime(360);
  });
  expect(patches).toHaveLength(0);

  // Moving clock (delta >= 0.04s): 120ms fast poll emits lightweight { position, duration } only
  currentTime = 5.14;
  act(() => {
    vi.advanceTimersByTime(120);
  });
  expect(patches).toEqual([{ position: 5.14, duration: 200 }]);

  // Paused player (state = 2): fast poll stays silent even if currentTime changed
  patches.length = 0;
  state = 2;
  currentTime = 6.0;
  act(() => {
    vi.advanceTimersByTime(240);
  });
  expect(patches).toHaveLength(0);
});
