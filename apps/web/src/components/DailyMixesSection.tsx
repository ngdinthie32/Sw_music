import { memo, useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { Track } from '@swmusic/contracts';
import { Disc3, Pause, Play, Shuffle } from 'lucide-react';
import { generateDailyMixes, getTodayDateString, millisecondsUntilVietnamDayChanges } from '../player/dailyMixEngine';
import { youtubeTrackSelection, type YouTubeSelection } from '../player/trackSources';
import './dailyMixes.css';

const storageKey = 'swmusic.daily-mix.v3';

function readMix(day: string): { day: string; variant: number; excluded?: string[] } {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (saved?.day === day && Number.isSafeInteger(saved.variant) && saved.variant > 0) {
      const excluded = Array.isArray(saved.excluded)
        ? saved.excluded.filter((item: unknown): item is string => typeof item === 'string')
        : undefined;
      return { day, variant: Number(saved.variant), ...(excluded ? { excluded } : {}) };
    }
  } catch {
    // The mix still works when storage is unavailable.
  }
  return { day, variant: 0 };
}

function extractLeadArtist(artist: string): string {
  return artist.split(/\s+(?:ft\.?|feat\.?|x|&)\s+|,\s*/i)[0]?.trim() || artist.trim();
}

function normalizeArtistKey(name: string): string {
  return name.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
}

function formatMixArtistDescription(tracks: Track[], fallback?: string): string {
  const safeFallback = fallback?.trim() || 'Tuyển chọn dành riêng cho bạn';
  const seen = new Set<string>();
  const artists: string[] = [];
  for (const track of tracks) {
    const lead = extractLeadArtist(track.artist ?? '');
    if (!lead) continue;
    const key = normalizeArtistKey(lead);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    artists.push(lead);
  }
  if (artists.length < 2) return safeFallback;
  if (artists.length <= 3) return artists.join(', ');
  return `${artists.slice(0, 3).join(', ')} và nhiều hơn nữa`;
}

export const DailyMixesSection = memo(function DailyMixesSection({
  onPlayYouTube,
  recentTrackIds = [],
  accountId = null,
  activeQueueName,
  activeTrackId,
  activePlaying = false,
  onTogglePlayback,
}: {
  onPlayYouTube: (selection: YouTubeSelection) => void;
  recentTrackIds?: string[];
  accountId?: string | null;
  activeQueueName?: string;
  activeTrackId?: string | null;
  activePlaying?: boolean;
  onTogglePlayback?: () => void;
}) {
  const [{ day, variant }, setMix] = useState(() => {
    const initial = readMix(getTodayDateString());
    return { day: initial.day, variant: initial.variant };
  });
  const [excludeSnapshot, setExcludeSnapshot] = useState<string[]>(() => {
    const initial = readMix(getTodayDateString());
    return initial.variant > 0 && initial.excluded ? initial.excluded : (recentTrackIds ?? []);
  });
  const prevAccountIdRef = useMemo(() => ({ current: accountId }), []);

  useEffect(() => {
    if (prevAccountIdRef.current !== accountId) {
      prevAccountIdRef.current = accountId;
      const saved = readMix(getTodayDateString());
      if (saved.variant === 0 || !saved.excluded) {
        setExcludeSnapshot(recentTrackIds ?? []);
      }
    }
  }, [accountId, prevAccountIdRef, recentTrackIds]);

  useEffect(() => {
    let timer: number;
    function refreshDay() {
      window.clearTimeout(timer);
      const today = getTodayDateString();
      setMix((current) => (current.day === today ? current : readMix(today)));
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
    const latestExcluded = recentTrackIds ?? [];
    const next = { day: today, variant: nextVariant };
    setMix(next);
    setExcludeSnapshot(latestExcluded);
    try {
      localStorage.setItem(storageKey, JSON.stringify({ ...next, excluded: latestExcluded }));
    } catch {
      // Keep the new selection for this tab even when storage is unavailable.
    }
  }

  return (
    <section className="daily-mixes-section" aria-labelledby="daily-mixes-heading">
      <header className="daily-mixes-header">
        <div>
          <h2 id="daily-mixes-heading" className="discovery-section-title" tabIndex={-1}>
            Daily Mix hôm nay
          </h2>
          <p>Tuyển chọn giai điệu riêng cho nhịp nghe của bạn</p>
        </div>
        <button
          type="button"
          className="daily-mixes-refresh"
          onClick={reroll}
          aria-label="Đổi gợi ý Daily Mix"
        >
          <Shuffle size={14} aria-hidden="true" />
          <span>Đổi gợi ý</span>
        </button>
      </header>

      <ul className="daily-mixes-grid">
        {mixes.map((mix) => {
          const queue = mix.tracks.map(youtubeTrackSelection).filter((video) => video !== null);
          if (queue.length === 0) return null;
          const first = queue[0];
          const description = formatMixArtistDescription(
            mix.tracks,
            mix.subtitle || mix.recommendationReason || 'Tuyển chọn dành riêng cho bạn'
          );
          const isMixActive = Boolean(
            activeQueueName === mix.title &&
              activeTrackId &&
              queue.some((video) => video.id === activeTrackId)
          );
          const isMixPlaying = isMixActive && activePlaying;
          const mixNumberText = String(mix.mixNumber).padStart(2, '0');

          return (
            <li key={mix.id}>
              <button
                type="button"
                className={`daily-mix-card${isMixActive ? ' is-active' : ''}${isMixPlaying ? ' is-playing' : ''}`}
                style={{ '--mix-accent': mix.accentColor } as CSSProperties}
                data-active={isMixActive ? 'true' : undefined}
                data-playing={isMixPlaying ? 'true' : undefined}
                aria-label={`${isMixPlaying ? 'Tạm dừng' : 'Phát'} ${mix.title} · ${description}`}
                onClick={() => {
                  if (isMixActive && onTogglePlayback) {
                    onTogglePlayback();
                  } else {
                    onPlayYouTube({ ...first, queue, queueName: mix.title, replaceQueue: true });
                  }
                }}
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
                      onError={({ currentTarget: image }) => {
                        image.hidden = true;
                      }}
                    />
                  )}
                  <span className="daily-mix-scrim" />
                  <span className="daily-mix-badge">SW MIX</span>
                  <span className="daily-mix-poster-label">
                    <span className="daily-mix-poster-name">Daily Mix</span>
                    <span className="daily-mix-poster-num">{mixNumberText}</span>
                  </span>
                  <span className="daily-mix-accent-bar" />
                  <span className="daily-mix-play">
                    {isMixPlaying ? (
                      <Pause size={18} fill="currentColor" className="daily-mix-pause-icon" />
                    ) : (
                      <Play size={18} fill="currentColor" />
                    )}
                  </span>
                </span>
                <span className="daily-mix-footer">
                  <span className="daily-mix-title-row">
                    <span className="daily-mix-title">{mix.title}</span>
                    <span className="daily-mix-count">{queue.length} bài</span>
                  </span>
                  <span className="daily-mix-theme" title={description}>
                    {description}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
});
