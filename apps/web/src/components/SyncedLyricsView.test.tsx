// @vitest-environment happy-dom
import {act, createElement} from 'react';
import {createRoot, type Root} from 'react-dom/client';
import {afterEach, beforeEach, expect, it, vi, type Mock} from 'vitest';
import type {Track} from '@swmusic/contracts';

const mocks = vi.hoisted(() => ({seek: vi.fn(), reducedMotion: false}));
vi.mock('../player/engine', () => ({player: {seek: mocks.seek}}));
vi.mock('../lyrics/sampleLyrics', () => ({getTrackLyrics: () => [
  {time: 0, text: 'Câu đầu'}, {time: 10, text: 'Câu giữa'}, {time: 20, text: 'Câu cuối'}
]}));
import {SyncedLyricsView} from './SyncedLyricsView';

let host: HTMLDivElement;
let root: Root;
let scrollTo: Mock<(...args: unknown[]) => void>;
const track = {id: 'test-track'} as Track;
function render(position: number, selectedTrack = track) {
  act(() => root.render(createElement(SyncedLyricsView, {track: selectedTrack, position})));
}
function container() { return host.querySelector('.synced-lyrics-container')!; }
function resume() { return [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Về câu đang hát')); }

beforeEach(() => {
  vi.useFakeTimers();
  mocks.seek.mockReset(); mocks.reducedMotion = false;
  Object.assign(globalThis, {IS_REACT_ACT_ENVIRONMENT: true});
  vi.stubGlobal('matchMedia', vi.fn(() => ({matches: mocks.reducedMotion, addEventListener() {}, removeEventListener() {}})));
  scrollTo = vi.fn();
  vi.spyOn(HTMLElement.prototype, 'scrollTo').mockImplementation((...args: unknown[]) => {scrollTo(...args);});
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(100);
  vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function(this: HTMLElement) {
    return this.classList.contains('lyric-line') ? [...this.parentElement!.children].indexOf(this) * 100 : 0;
  });
  host = document.createElement('div'); document.body.append(host); root = createRoot(host);
});
afterEach(() => {act(() => root.unmount());host.remove();vi.restoreAllMocks();vi.unstubAllGlobals();vi.useRealTimers();});

it('keeps manual reading until explicit resume, then centers the latest line without seeking audio', () => {
  render(10);
  act(() => container().dispatchEvent(new WheelEvent('wheel', {bubbles: true, deltaY: 120})));
  expect(resume()).toBeDefined();
  scrollTo.mockClear();
  act(() => vi.advanceTimersByTime(5000)); render(20);
  expect(scrollTo).not.toHaveBeenCalled(); expect(resume()).toBeDefined();
  act(() => resume()!.click());
  expect(resume()).toBeUndefined(); expect(scrollTo).toHaveBeenCalled(); expect(mocks.seek).not.toHaveBeenCalled();
});

it('does not treat scroll events from its own auto-scroll as manual reading', () => {
  render(10); scrollTo.mockClear();
  act(() => container().dispatchEvent(new Event('scroll')));
  render(20);
  expect(resume()).toBeUndefined(); expect(scrollTo).toHaveBeenCalled();
});

it('uses immediate scrolling for reduced motion and resets manual mode on track change', () => {
  mocks.reducedMotion = true; render(10);
  expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({behavior: 'auto'}));
  act(() => container().dispatchEvent(new WheelEvent('wheel', {bubbles: true, deltaY: 100})));
  expect(resume()).toBeDefined();
  render(20, {...track, id: 'next-track'});
  expect(resume()).toBeUndefined(); expect(mocks.seek).not.toHaveBeenCalled();
});

it('allows keyboard seeking without toggling playback', () => {
  render(0);
  const line = host.querySelectorAll('.lyric-line')[1];
  act(() => line.dispatchEvent(new KeyboardEvent('keydown', {key: 'Enter', bubbles: true})));
  expect(mocks.seek).toHaveBeenCalledExactlyOnceWith(10);
});

it('cancels lyric seeking after an 8px drag even if the finger returns to its origin', () => {
  render(0);
  const line = host.querySelectorAll('.lyric-line')[1];
  act(() => {
    line.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, pointerId: 1, isPrimary: true, clientX: 20, clientY: 20}));
    line.dispatchEvent(new PointerEvent('pointermove', {bubbles: true, pointerId: 1, isPrimary: true, clientX: 20, clientY: 29}));
    line.dispatchEvent(new PointerEvent('pointermove', {bubbles: true, pointerId: 1, isPrimary: true, clientX: 20, clientY: 20}));
    line.dispatchEvent(new PointerEvent('pointerup', {bubbles: true, pointerId: 1, isPrimary: true}));
    line.dispatchEvent(new MouseEvent('click', {bubbles: true}));
  });
  expect(mocks.seek).not.toHaveBeenCalled(); expect(resume()).toBeDefined();
});

it('keeps a short tap seekable but ignores pointercancel', () => {
  render(0);
  const line = host.querySelectorAll('.lyric-line')[1];
  act(() => {
    line.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, pointerId: 1, isPrimary: true, clientX: 20, clientY: 20}));
    line.dispatchEvent(new PointerEvent('pointerup', {bubbles: true, pointerId: 1, isPrimary: true}));
    line.dispatchEvent(new MouseEvent('click', {bubbles: true}));
  });
  expect(mocks.seek).toHaveBeenCalledExactlyOnceWith(10); mocks.seek.mockClear();
  act(() => {
    line.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, pointerId: 2, isPrimary: true}));
    line.dispatchEvent(new PointerEvent('pointercancel', {bubbles: true, pointerId: 2, isPrimary: true}));
    line.dispatchEvent(new MouseEvent('click', {bubbles: true}));
  });
  expect(mocks.seek).not.toHaveBeenCalled();
});
