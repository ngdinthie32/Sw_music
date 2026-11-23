// @vitest-environment happy-dom
import {act} from 'react';
import {createRoot} from 'react-dom/client';
import {afterEach, beforeEach, expect, it, vi} from 'vitest';
import {YouTubeLinkInput} from './YouTubeLinkInput';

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
});

it('validates a pasted video URL and requests native YouTube playback without opening a new tab', () => {
  const play = vi.fn();
  act(() => root.render(<YouTubeLinkInput onPlayYouTube={play} />));

  const form = container.querySelector('form')!;
  const input = container.querySelector('input')!;
  const setInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  function paste(value: string) {
    act(() => {
      setInputValue?.call(input, value);
      input.dispatchEvent(new Event('input', {bubbles: true}));
    });
  }

  paste('https://example.test/music');
  act(() => form.requestSubmit());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('liên kết trực tiếp');
  expect(play).not.toHaveBeenCalled();

  paste('https://youtu.be/M7lc1UVf-VE?si=example');
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(container.querySelector('a')?.href).toBe('https://www.youtube.com/watch?v=M7lc1UVf-VE');
  expect(play).not.toHaveBeenCalled();
  act(() => form.requestSubmit());
  expect(play).toHaveBeenCalledExactlyOnceWith({id: 'M7lc1UVf-VE', title: 'Video YouTube'});
});

it('keeps the playlist and its original watch position when opening a Mix', () => {
  const play = vi.fn();
  act(() => root.render(<YouTubeLinkInput onPlayYouTube={play} />));
  const input = container.querySelector('input')!;
  const href = 'https://www.youtube.com/watch?v=hdG28jrzjmU&list=RDhdG28jrzjmU&index=2&start_radio=1';
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, href);
    input.dispatchEvent(new Event('input', {bubbles: true}));
  });
  act(() => container.querySelector('form')?.requestSubmit());
  expect(play).toHaveBeenCalledExactlyOnceWith({id: 'hdG28jrzjmU', title: 'Danh sách phát YouTube',
    playlist: {id: 'RDhdG28jrzjmU', watchUrl: href, startIndex: 1}});
});
