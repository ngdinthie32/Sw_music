import {expect, it} from 'vitest';
import {parseLrc} from '../apps/web/src/lyrics/lrc';

it('applies offsets and parses repeated timestamps while skipping metadata and untimed text', () => {
  expect(parseLrc('[ar:Artist]\n[offset:-500]\n[00:12.50][01:02.400] Chorus\n[00:00.1] Intro\nNo timestamp')).toEqual([
    {time: 0, text: 'Intro'}, {time: 12, text: 'Chorus'}, {time: 61.9, text: 'Chorus'}
  ]);
});
