import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Disc3, Play, Shuffle } from 'lucide-react';
import type { Track } from '@swmusic/contracts';
import { generateDailyMixes, getTodayDateString, millisecondsUntilVietnamDayChanges } from '../player/dailyMixEngine';
import { cleanMusicTitle, youtubeTrackSelection, type YouTubeSelection } from '../player/trackSources';
import { CURATED_ALBUMS, albumTracksToAllPlayable } from '../data/curatedAlbums';
import { ALL_CURATED_SHELVES } from '../data/curatedTracks';
import './dailyMixes.css';

const storageKey = 'swmusic.daily-mix.v3';

const JUNK_TITLE_REGEX = /tuyển\s*tập|liên\s*khúc|\b\d+\s*bài|top\s*\d+|cover|guitar\s*cover|nhạc\s*không\s*lời|karaoke|beat\s*chuẩn|mashup\s*\d+/i;

function isValidSingleSong(item: any): boolean {
  const title = (item.title || '').trim();
  const durationSec = (item.duration_ms || 210000) / 1000;
  if (!title || durationSec < 30 || durationSec > 420) return false;
  if (JUNK_TITLE_REGEX.test(title)) return false;
  return true;
}

function readMix(day: string) {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (saved?.day === day && Number.isSafeInteger(saved.variant) && saved.variant > 0) {
      return { day, variant: Number(saved.variant) };
    }
  } catch {
    // The mix still works when storage is unavailable.
  }
  return { day, variant: 0 };
}

export const DailyMixesSection = memo(function DailyMixesSection({
  onPlayYouTube,
  recentTrackIds = []
}: {
  onPlayYouTube: (selection: YouTubeSelection) => void;
  recentTrackIds?: string[];
}) {
  const [{ day, variant }, setMix] = useState(() => readMix(getTodayDateString()));
  const [freshTracksByMix, setFreshTracksByMix] = useState<Record<string, Track[]>>({});
  const [excludeSnapshot, setExcludeSnapshot] = useState<string[]>(() => recentTrackIds ?? []);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    let timer: number;
    function refreshDay() {
      window.clearTimeout(timer);
      const today = getTodayDateString();
      setMix((current) => current.day === today ? current : readMix(today));
      timer = window.setTimeout(refreshDay, millisecondsUntilVietnamDayChanges() + 50);
    }
    refreshDay();
    document.addEventListener('visibilitychange', refreshDay);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refreshDay);
      abortRef.current?.abort();
    };
  }, []);

  const baseMixes = useMemo(
    () => generateDailyMixes(day, variant, { excludeTrackIds: excludeSnapshot }),
    [day, variant, excludeSnapshot]
  );

  useEffect(() => {
    for (const mix of baseMixes) {
      for (const t of mix.tracks) {
        if (t.youtube_id) seenIdsRef.current.add(t.youtube_id);
      }
    }
  }, [baseMixes]);

  const mixes = useMemo(() => {
    return baseMixes.map((mix) => {
      const freshForMix = freshTracksByMix[mix.id];
      if (freshForMix && freshForMix.length >= 4) {
        return {
          ...mix,
          coverImage: freshForMix[0]?.artwork_url || mix.coverImage,
          tracks: freshForMix.slice(0, 8),
        };
      }
      return mix;
    });
  }, [baseMixes, freshTracksByMix]);

  function reroll() {
    const today = getTodayDateString();
    const current = day === today ? { day, variant } : readMix(today);
    const nextVariant = (current.variant % 1_000_000) + 1;
    const next = { day: today, variant: nextVariant };
    setMix(next);
    setExcludeSnapshot(recentTrackIds ?? []);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Keep the new selection for this tab even when storage is unavailable.
    }

    // Cancel any in-flight reroll request
    abortRef.current?.abort();

    // Generate instant clean variants purely from verified single tracks of each mood
    // Excludes tracks currently displayed on the same Daily Mix
    const currentDisplayedIds = new Set<string>();
    for (const m of mixes) {
      for (const t of m.tracks) {
        if (t.id) currentDisplayedIds.add(t.id);
        if (t.youtube_id) currentDisplayedIds.add(t.youtube_id);
      }
    }

    const vpopAlbums = CURATED_ALBUMS.filter((a) => a.category === 'vpop' || a.category === 'indie');
    const intlAlbums = CURATED_ALBUMS.filter((a) => a.category === 'international');
    const kpopAlbums = CURATED_ALBUMS.filter((a) => a.category === 'kpop');

    const vpopShelfTracks = ALL_CURATED_SHELVES.filter((s) => s.category === 'vpop').flatMap((s) => s.tracks);
    const genzShelfTracks = ALL_CURATED_SHELVES.filter((s) => s.id === 'vpop_hot_trend' || s.id === 'indie_viet_chill').flatMap((s) => s.tracks);
    const intlShelfTracks = ALL_CURATED_SHELVES.filter((s) => s.category === 'international').flatMap((s) => s.tracks);
    const kpopShelfTracks = ALL_CURATED_SHELVES.filter((s) => s.id.includes('kpop') || s.id.includes('asian')).flatMap((s) => s.tracks);

    const makeCuratedTracks = (albums: typeof CURATED_ALBUMS, extraTracks: Track[], seedOffset: number) => {
      const fromAlbums = albums.flatMap((a) => albumTracksToAllPlayable(a.tracks ?? [], a.cover_url));
      const combined = [...fromAlbums, ...extraTracks];
      const valid = combined.filter(isValidSingleSong);
      const unique = new Map<string, Track>();
      for (const t of valid) {
        if (t.id && !unique.has(t.id)) unique.set(t.id, t);
      }
      const allUnique = [...unique.values()];
      const unshown = allUnique.filter((t) => !currentDisplayedIds.has(t.id) && (!t.youtube_id || !currentDisplayedIds.has(t.youtube_id)));
      const pool = unshown.length >= 8 ? unshown : allUnique;
      const offset = (nextVariant * 3 + seedOffset) % Math.max(1, pool.length);
      const rotated = [...pool.slice(offset), ...pool.slice(0, offset)];
      return rotated.slice(0, 8);
    };

    const newMixTracks: Record<string, Track[]> = {
      daily_mix_vpop: makeCuratedTracks(vpopAlbums, vpopShelfTracks, 1),
      daily_mix_genz: makeCuratedTracks(vpopAlbums, genzShelfTracks, 3),
      daily_mix_international: makeCuratedTracks(intlAlbums, intlShelfTracks, 5),
      daily_mix_asian: makeCuratedTracks(kpopAlbums, kpopShelfTracks, 7),
    };

    setFreshTracksByMix(newMixTracks);
  }

  return (
    <section className="daily-mixes-section" aria-labelledby="daily-mixes-heading">
      <header className="daily-mixes-header">
        <div>
          <h2 id="daily-mixes-heading" className="discovery-section-title" tabIndex={-1}>Daily Mix hôm nay</h2>
          <p>Gợi ý giai điệu tuyển chọn mỗi ngày</p>
        </div>
        <button
          type="button"
          className="daily-mixes-refresh"
          onClick={reroll}
          aria-label="Đổi gợi ý Daily Mix"
        >
          <Shuffle size={16} aria-hidden="true" />
          <span>Đổi gợi ý</span>
        </button>
      </header>

      <ul className="daily-mixes-grid">
        {mixes.map((mix) => {
          const queue = mix.tracks.map(youtubeTrackSelection).filter((video) => video !== null);
          if (queue.length === 0) return null;
          const first = queue[0];
          return (
            <li key={mix.id}>
              <button
                type="button"
                className="daily-mix-card"
                aria-label={`Phát ${mix.title} · ${mix.subtitle}`}
                onClick={() => onPlayYouTube({ ...first, queue, queueName: mix.title, replaceQueue: true })}
              >
                <span className="daily-mix-artwork" style={{ background: mix.gradient }} aria-hidden="true">
                  <Disc3 size={48} strokeWidth={1.1} />
                  {mix.coverImage && (
                    <img
                      key={mix.coverImage}
                      src={mix.coverImage}
                      alt=""
                      loading="lazy"
                      onError={({ currentTarget: image }) => { image.hidden = true; }}
                    />
                  )}
                  <span className="daily-mix-play"><Play size={18} fill="currentColor" /></span>
                </span>
                <span className="daily-mix-title">{mix.title}</span>
                <span className="daily-mix-theme" title={mix.subtitle}>{mix.subtitle}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
});
