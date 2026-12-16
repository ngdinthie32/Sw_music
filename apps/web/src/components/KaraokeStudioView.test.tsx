// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KaraokeStudioView } from './KaraokeStudioView';
import { BUNDLED_KARAOKE_INCOMPETECH_TRACKS } from '../player/karaokeAudioEngine';

describe('KaraokeStudioView (Batch 8C)', () => {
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
    vi.restoreAllMocks();
  });

  it('renders Audio Studio & Video Karaoke tabs, selects from 12 bundled Incompetech tracks, adjusts pitch -6..+6 & resets to 0', async () => {
    const onPauseMainPlayback = vi.fn();

    await act(async () => {
      root.render(<KaraokeStudioView onPauseMainPlayback={onPauseMainPlayback} />);
      await Promise.resolve();
    });

    // Verify 2 mode tabs exist
    const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(tabs).toHaveLength(2);
    expect(tabs[0]?.textContent).toContain('Phòng thu Chỉnh Tone');
    expect(tabs[1]?.textContent).toContain('Karaoke Video YouTube');
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');

    // Verify all 12 bundled Incompetech tracks render
    const incompetechList = container.querySelector('[aria-label="12 bản Incompetech sẵn sàng"]')!;
    expect(incompetechList).not.toBeNull();
    const trackButtons = [...incompetechList.querySelectorAll<HTMLButtonElement>('.ks-track-btn')];
    expect(trackButtons).toHaveLength(12);

    // Select another Incompetech track (e.g., Galactic Rap / Morning)
    const targetTrack = BUNDLED_KARAOKE_INCOMPETECH_TRACKS[3]!;
    const targetBtn = trackButtons[3]!;
    await act(async () => {
      targetBtn.click();
      await Promise.resolve();
    });
    expect(container.querySelector('.ks-now-title')?.textContent).toBe(targetTrack.title);

    // Adjust pitch +1 / slider -6..+6 / reset 0
    const readout = () => container.querySelector('[data-testid="ks-pitch-readout"]')?.textContent?.trim();
    expect(readout()).toBe('0 bán cung');

    const plusOneBtn = container.querySelector<HTMLButtonElement>('[aria-label="Tăng 1 bán cung"]')!;
    const minusOneBtn = container.querySelector<HTMLButtonElement>('[aria-label="Giảm 1 bán cung"]')!;
    const pitchSlider = container.querySelector<HTMLInputElement>('[aria-label="Thanh trượt chỉnh tone bán cung"]')!;
    const resetPitchBtn = container.querySelector<HTMLButtonElement>('[aria-label="Đặt lại tone 0"]')!;

    await act(async () => plusOneBtn.click());
    expect(readout()).toBe('+1 bán cung');

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(pitchSlider, '-4');
      pitchSlider.dispatchEvent(new Event('change', { bubbles: true }));
      pitchSlider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(readout()).toBe('-4 bán cung');

    await act(async () => minusOneBtn.click());
    await act(async () => minusOneBtn.click());
    expect(readout()).toBe('-6 bán cung');
    expect(minusOneBtn.disabled).toBe(true);

    await act(async () => resetPitchBtn.click());
    expect(readout()).toBe('0 bán cung');
    expect(resetPitchBtn.disabled).toBe(true);
  });

  it('shifts active synced LRC lyric line accurately when LRC offset changes across -2.0s..+2.0s and resets to 0.0s', async () => {
    await act(async () => {
      root.render(<KaraokeStudioView />);
      await Promise.resolve();
    });

    // Open paste LRC editor and apply 3 timestamped lines
    const openEditorBtn = [...container.querySelectorAll<HTMLButtonElement>('button')].find((btn) =>
      btn.textContent?.includes('Dán lời LRC'),
    )!;
    await act(async () => openEditorBtn.click());

    const textarea = container.querySelector<HTMLTextAreaElement>('.ks-lrc-textarea')!;
    const sampleLrc = '[00:02.00] Câu mở đầu\n[00:05.00] Câu điệp khúc\n[00:08.50] Câu kết bài';
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(textarea, sampleLrc);
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
      textarea.dispatchEvent(new Event('change', { bubbles: true }));
    });

    const applyBtn = [...container.querySelectorAll<HTMLButtonElement>('button')].find((btn) =>
      btn.textContent?.includes('Áp dụng lời LRC'),
    )!;
    await act(async () => applyBtn.click());

    expect(container.querySelectorAll('.ks-lyric-line')).toHaveLength(3);

    // Seek Studio position to 4.0s -> at 0.0s offset, line 0 ([00:02.00] Câu mở đầu) is active
    const seekSlider = container.querySelector<HTMLInputElement>('[aria-label="Tua tiến độ phòng thu"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(seekSlider, '4');
      seekSlider.dispatchEvent(new Event('change', { bubbles: true }));
      seekSlider.dispatchEvent(new Event('input', { bubbles: true }));
    });

    const activeLineText = () =>
      container.querySelector('.ks-lyric-line.is-active .ks-lyric-text')?.textContent?.trim();
    const offsetReadout = () => container.querySelector('[data-testid="ks-lrc-offset-readout"]')?.textContent?.trim();

    expect(offsetReadout()).toBe('0.0s');
    expect(activeLineText()).toBe('Câu mở đầu');

    // Shift LRC offset to +1.5s -> effectiveTime = 4.0 + 1.5 = 5.5s -> line 1 ([00:05.00] Câu điệp khúc) activates
    const offsetSlider = container.querySelector<HTMLInputElement>('[aria-label="Thanh trượt bù trễ lời LRC"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(offsetSlider, '1.5');
      offsetSlider.dispatchEvent(new Event('change', { bubbles: true }));
      offsetSlider.dispatchEvent(new Event('input', { bubbles: true }));
    });

    expect(offsetReadout()).toBe('+1.5s');
    expect(activeLineText()).toBe('Câu điệp khúc');

    // Shift LRC offset to -2.0s -> effectiveTime = 4.0 - 2.0 = 2.0s -> reverts to line 0 ([00:02.00] Câu mở đầu)
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(offsetSlider, '-2');
      offsetSlider.dispatchEvent(new Event('change', { bubbles: true }));
      offsetSlider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(offsetReadout()).toBe('-2.0s');
    expect(activeLineText()).toBe('Câu mở đầu');

    // Reset LRC offset to 0.0s
    const resetOffsetBtn = container.querySelector<HTMLButtonElement>('[aria-label="Đặt lại bù trễ 0.0s"]')!;
    await act(async () => resetOffsetBtn.click());
    expect(offsetReadout()).toBe('0.0s');
  });

  it('switches to YouTube Video Karaoke tab, pauses background playback, appends "karaoke beat" to /api/youtube/search, and renders 16:9 embed frame', async () => {
    const onPauseMainPlayback = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        items: [
          {
            id: 'yt-Zzn9-ATB9aU',
            youtube_id: 'Zzn9-ATB9aU',
            provider: 'youtube',
            title: 'Nàng Thơ (Karaoke Beat Chuẩn)',
            artist: 'Hoàng Dũng',
            duration_ms: 254_000,
            artwork_url: 'https://i.ytimg.com/vi/Zzn9-ATB9aU/hqdefault.jpg',
            source_url: 'https://www.youtube.com/watch?v=Zzn9-ATB9aU',
            streamable: false,
            analytics_allowed: false,
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await act(async () => {
      root.render(<KaraokeStudioView onPauseMainPlayback={onPauseMainPlayback} />);
      await Promise.resolve();
    });

    // Switch to Tab 2 (Karaoke Video YouTube)
    const videoTab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')][1]!;
    await act(async () => videoTab.click());

    expect(videoTab.getAttribute('aria-selected')).toBe('true');
    expect(onPauseMainPlayback).toHaveBeenCalled();

    // Public 16:9 YouTube iframe is rendered
    const initialIframe = container.querySelector<HTMLIFrameElement>('iframe.ks-video-frame')!;
    expect(initialIframe).not.toBeNull();
    expect(initialIframe.src).toContain('https://www.youtube.com/embed/');

    // Submit a query without "karaoke" -> automatically appends "karaoke beat" and calls /api/youtube/search
    const searchInput = container.querySelector<HTMLInputElement>('[aria-label="Tìm bài hát Karaoke YouTube"]')!;
    const form = container.querySelector<HTMLFormElement>('form.ks-search-form')!;

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(searchInput, 'Nàng Thơ Hoàng Dũng');
      searchInput.dispatchEvent(new Event('input', { bubbles: true }));
      searchInput.dispatchEvent(new Event('change', { bubbles: true }));
    });

    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestedUrl = String(fetchMock.mock.calls[0]?.[0] ?? '');
    expect(requestedUrl).toContain('/api/youtube/search?q=');
    expect(decodeURIComponent(requestedUrl)).toContain('Nàng Thơ Hoàng Dũng karaoke beat');

    const updatedIframe = container.querySelector<HTMLIFrameElement>('iframe.ks-video-frame')!;
    expect(updatedIframe.src).toContain('https://www.youtube.com/embed/Zzn9-ATB9aU');
    expect(updatedIframe.src).toContain(`&origin=${encodeURIComponent(window.location.origin)}`);
    expect(container.querySelector('.ks-video-footer .ks-now-title')?.textContent).toBe('Nàng Thơ (Karaoke Beat Chuẩn)');
  });

  it('pauses main playback on YouTube playerState === 1 postMessage only when origin and iframe.contentWindow match', async () => {
    const onPauseMainPlayback = vi.fn();

    await act(async () => {
      root.render(<KaraokeStudioView initialMode="video" onPauseMainPlayback={onPauseMainPlayback} />);
      await Promise.resolve();
    });

    const iframe = container.querySelector<HTMLIFrameElement>('iframe.ks-video-frame')!;
    expect(iframe).not.toBeNull();
    expect(iframe.src).toContain(`&origin=${encodeURIComponent(window.location.origin)}`);

    const postMessageSpy = vi.fn();
    const targetWindow = { postMessage: postMessageSpy } as unknown as Window;
    const otherWindow = { postMessage: vi.fn() } as unknown as Window;
    Object.defineProperty(iframe, 'contentWindow', {
      value: targetWindow,
      configurable: true,
    });

    await act(async () => {
      iframe.dispatchEvent(new Event('load'));
    });
    expect(postMessageSpy).toHaveBeenCalledWith(
      JSON.stringify({ event: 'listening', id: 'ks-yt' }),
      'https://www.youtube.com',
    );

    onPauseMainPlayback.mockClear();

    // 1. Message from a different iframe source (e.g., background YouTubeEmbedPlayer) -> MUST be ignored
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://www.youtube.com',
          source: otherWindow,
          data: JSON.stringify({ event: 'infoDelivery', info: { playerState: 1 } }),
        }),
      );
    });
    expect(onPauseMainPlayback).not.toHaveBeenCalled();

    // 2. Message from an untrusted origin even with matching source -> MUST be ignored
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://evil.example.com',
          source: targetWindow,
          data: JSON.stringify({ event: 'infoDelivery', info: { playerState: 1 } }),
        }),
      );
    });
    expect(onPauseMainPlayback).not.toHaveBeenCalled();

    // 3. Message with playerState === 1 from exact iframe.contentWindow & trusted YouTube origin -> pauses main playback
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://www.youtube.com',
          source: targetWindow,
          data: JSON.stringify({ event: 'infoDelivery', info: { playerState: 1 } }),
        }),
      );
    });
    expect(onPauseMainPlayback).toHaveBeenCalledTimes(1);

    // 4. onStateChange === 1 from youtube-nocookie.com & exact iframe.contentWindow -> pauses main playback
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://www.youtube-nocookie.com',
          source: targetWindow,
          data: JSON.stringify({ event: 'onStateChange', info: 1 }),
        }),
      );
    });
    expect(onPauseMainPlayback).toHaveBeenCalledTimes(2);
  });
});
