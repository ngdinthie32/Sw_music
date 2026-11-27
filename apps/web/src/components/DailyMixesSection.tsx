import { memo, useEffect, useMemo, useState } from 'react';
import { Disc3, Play, Shuffle } from 'lucide-react';
import { generateDailyMixes, getTodayDateString, millisecondsUntilVietnamDayChanges } from '../player/dailyMixEngine';
import { youtubeTrackSelection, type YouTubeSelection } from '../player/trackSources';
import './dailyMixes.css';

const storageKey = 'swmusic.daily-mix.v3';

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
  const [excludeSnapshot, setExcludeSnapshot] = useState<string[]>(() => recentTrackIds ?? []);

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
    };
  }, []);

  const mixes = useMemo(
    () => generateDailyMixes(day, variant, { excludeTrackIds: excludeSnapshot }),
    [day, variant, excludeSnapshot]
  );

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
                      className={mix.coverImage.includes('i.ytimg.com') ? 'is-yt-crop' : undefined}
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
