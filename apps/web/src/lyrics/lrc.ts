import type {LyricLine} from './sampleLyrics';

export function parseLrc(contents: string): LyricLine[] {
  const offset = Number(contents.match(/^\s*\[offset:([+-]?\d+)\]/im)?.[1] ?? 0) / 1000;
  const lines: LyricLine[] = [];
  for (const row of contents.split(/\r?\n/)) {
    const stamps = [...row.matchAll(/\[(\d{1,4}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g)];
    const last = stamps.at(-1);
    const text = last && row.slice(last.index! + last[0].length).trim();
    if (!text) continue;
    for (const [, minutes, seconds, fraction] of stamps) {
      const time = Math.max(0, Number(minutes) * 60 + Number(seconds) + Number(`0.${fraction ?? 0}`) + offset);
      lines.push({time, text});
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}
