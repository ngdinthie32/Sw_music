import React, { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Disc3, Loader2, Play, Shuffle } from 'lucide-react';
import { isMusicTrackCandidate, type Track } from '@swmusic/contracts';
import { generateDailyMixes, getTodayDateString, millisecondsUntilVietnamDayChanges } from '../player/dailyMixEngine';
import { cleanMusicTitle, youtubeTrackSelection, type YouTubeSelection } from '../player/trackSources';
import { CURATED_ALBUMS, albumTracksToAllPlayable } from '../data/curatedAlbums';
import { ALL_CURATED_SHELVES } from '../data/curatedTracks';
import './dailyMixes.css';

const storageKey = 'swmusic.daily-mix.v3';

const MOOD_SEARCH_TOPICS: Record<string, string[]> = {
  vpop: [
    'vpop ballad nhẹ nhàng sâu lắng',
    'nhạc ballad việt acoustic hay nhất',
    'hoàng dũng vũ ballad cảm xúc',
    'nhạc tình ca việt trữ tình sâu lắng',
    'phùng khánh linh nhạc hay nhất',
    'trung quân idol ballad cảm xúc',
    'bùi anh tuấn ballad trữ tình',
    'vpop acoustic mộc mạc lắng đọng',
  ],
  genz: [
    'gen z vpop hot tiktok trending',
    'nhạc trẻ vpop thịnh hành mới nhất',
    'sơn tùng wren evans mono',
    'vpop indie beat năng lượng',
    'hieuthuhai tlinh r&b việt',
    'grey d chillies ca khúc hay nhất',
    'mck tlinh wrx hiphop melody việt',
    'nhạc trẻ năng lượng tích cực 2026',
  ],
  international: [
    'top hits billboard hot 100 pop',
    'pop us uk chart toppers new',
    'the weeknd bruno mars pop hits',
    'global viral billboard songs',
    'sabrina carpenter billie eilish pop',
    'dua lipa taylor swift chart hits',
    'charlie puth ariana grande acoustic',
    'global acoustic chill pop english',
  ],
  asian: [
    'kpop hot trending comeback',
    'kpop asian wave new hits',
    'blackpink newjeans aespa hits',
    'asian lofi chill pop melody',
    'bts jungkook jimin solo hits',
    'ive le sserafim kpop hits',
    'jpop yoasobi fujii kaze hits',
    'k-indie korean chill r&b soul',
  ],
};

const JUNK_TITLE_REGEX = /tuyển\s*tập|liên\s*khúc|\b\d+\s*bài|top\s*\d+|cover|guitar\s*cover|nhạc\s*không\s*lời|karaoke|beat\s*chuẩn|mashup\s*\d+/i;

function isValidSingleSong(item: any): boolean {
  const title = (item.title || '').trim();
  const durationSec = (item.duration_ms || 210000) / 1000;
  if (durationSec < 90 || durationSec > 420) return false;
  if (JUNK_TITLE_REGEX.test(title)) return false;
  return isMusicTrackCandidate({
    title,
    channel: item.artist || '',
    durationSec
  });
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

const DAILY_MOODS = [
  { id: 'all', label: 'Tất cả' },
  { id: 'vpop', label: 'V-Pop Ballad' },
  { id: 'genz', label: 'Gen Z & Trend' },
  { id: 'international', label: 'Pop Quốc Tế' },
  { id: 'asian', label: 'K-Pop & Asian' },
] as const;

export const DailyMixesSection = memo(function DailyMixesSection({
  onPlayYouTube,
  recentTrackIds = []
}: {
  onPlayYouTube: (selection: YouTubeSelection) => void;
  recentTrackIds?: string[];
}) {
  const [{ day, variant }, setMix] = useState(() => readMix(getTodayDateString()));
  const [selectedMood, setSelectedMood] = useState<string>('all');
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [freshTracksByMix, setFreshTracksByMix] = useState<Record<string, Track[]>>({});
  const [excludeSnapshot, setExcludeSnapshot] = useState<string[]>(() => recentTrackIds ?? []);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const abortRef = useRef<AbortController | null>(null);
  const rerollSeqRef = useRef(0);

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
    () => generateDailyMixes(day, variant, { selectedMood, excludeTrackIds: excludeSnapshot }),
    [day, variant, selectedMood, excludeSnapshot]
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

  async function reroll() {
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
    const controller = new AbortController();
    abortRef.current = controller;
    const currentSeq = ++rerollSeqRef.current;

    // Dynamically fetch 100% fresh tracks from YouTube for all Daily Mixes
    setIsRefreshing(true);
    try {
      const vpopTopic = MOOD_SEARCH_TOPICS.vpop[nextVariant % MOOD_SEARCH_TOPICS.vpop.length];
      const genzTopic = MOOD_SEARCH_TOPICS.genz[nextVariant % MOOD_SEARCH_TOPICS.genz.length];
      const intlTopic = MOOD_SEARCH_TOPICS.international[nextVariant % MOOD_SEARCH_TOPICS.international.length];
      const asianTopic = MOOD_SEARCH_TOPICS.asian[nextVariant % MOOD_SEARCH_TOPICS.asian.length];

      const parseItems = (data: any): Track[] => {
        if (!data?.ok || !Array.isArray(data.items)) return [];
        const seen = seenIdsRef.current;
        const candidates = data.items.filter(isValidSingleSong);
        if (candidates.length < 4) return [];
        const mapped: Track[] = candidates.map((item: any) => ({
          id: item.id || `yt-${item.youtube_id}`,
          title: cleanMusicTitle(item.title),
          artist: item.artist || 'YouTube',
          youtube_id: item.youtube_id,
          provider: 'youtube' as const,
          streamable: true,
          duration_ms: item.duration_ms || 210000,
          artwork_url: item.artwork_url || `https://i.ytimg.com/vi/${item.youtube_id}/hqdefault.jpg`,
          source_url: item.source_url || `https://www.youtube.com/watch?v=${item.youtube_id}`
        }));
        const fresh = mapped.filter((t) => t.youtube_id && !seen.has(t.youtube_id));
        const selected = fresh.length >= 4 ? fresh : mapped;
        if (seen.size > 80) seen.clear();
        for (const t of selected) {
          if (t.youtube_id) seen.add(t.youtube_id);
        }
        return selected;
      };

      const [res1, res2, res3, res4] = await Promise.allSettled([
        fetch(`/api/youtube/search?q=${encodeURIComponent(vpopTopic)}&fallback=true`, { signal: controller.signal }).then((r) => r.json()),
        fetch(`/api/youtube/search?q=${encodeURIComponent(genzTopic)}&fallback=true`, { signal: controller.signal }).then((r) => r.json()),
        fetch(`/api/youtube/search?q=${encodeURIComponent(intlTopic)}&fallback=true`, { signal: controller.signal }).then((r) => r.json()),
        fetch(`/api/youtube/search?q=${encodeURIComponent(asianTopic)}&fallback=true`, { signal: controller.signal }).then((r) => r.json()),
      ]);

      if (rerollSeqRef.current !== currentSeq) return;

      const newMixTracks: Record<string, Track[]> = {};
      if (res1.status === 'fulfilled') {
        const items = parseItems(res1.value);
        if (items.length > 0) newMixTracks['daily_mix_vpop'] = items;
      }
      if (res2.status === 'fulfilled') {
        const items = parseItems(res2.value);
        if (items.length > 0) newMixTracks['daily_mix_genz'] = items;
      }
      if (res3.status === 'fulfilled') {
        const items = parseItems(res3.value);
        if (items.length > 0) newMixTracks['daily_mix_international'] = items;
      }
      if (res4.status === 'fulfilled') {
        const items = parseItems(res4.value);
        if (items.length > 0) newMixTracks['daily_mix_asian'] = items;
      }

      const vpopAlbums = CURATED_ALBUMS.filter((a) => a.category === 'vpop' || a.category === 'indie');
      const intlAlbums = CURATED_ALBUMS.filter((a) => a.category === 'international');
      const kpopAlbums = CURATED_ALBUMS.filter((a) => a.category === 'kpop');

      const vpopShelfTracks = ALL_CURATED_SHELVES.filter((s) => s.category === 'vpop').flatMap((s) => s.tracks);
      const intlShelfTracks = ALL_CURATED_SHELVES.filter((s) => s.category === 'international').flatMap((s) => s.tracks);
      const kpopShelfTracks = ALL_CURATED_SHELVES.filter((s) => s.id.includes('kpop') || s.id.includes('asian')).flatMap((s) => s.tracks);

      const makeFallbackTracks = (albums: typeof CURATED_ALBUMS, extraTracks: Track[] = []) => {
        const fromAlbums = albums.flatMap((a) => albumTracksToAllPlayable(a.tracks ?? [], a.cover_url));
        const combined = [...fromAlbums, ...extraTracks];
        return combined
          .filter(isValidSingleSong)
          .sort(() => Math.random() - 0.5)
          .slice(0, 8);
      };

      if (!newMixTracks['daily_mix_vpop']?.length) newMixTracks['daily_mix_vpop'] = makeFallbackTracks(vpopAlbums, vpopShelfTracks);
      if (!newMixTracks['daily_mix_genz']?.length) newMixTracks['daily_mix_genz'] = makeFallbackTracks(vpopAlbums, vpopShelfTracks);
      if (!newMixTracks['daily_mix_international']?.length) newMixTracks['daily_mix_international'] = makeFallbackTracks(intlAlbums, intlShelfTracks);
      if (!newMixTracks['daily_mix_asian']?.length) newMixTracks['daily_mix_asian'] = makeFallbackTracks(kpopAlbums, kpopShelfTracks);

      if (rerollSeqRef.current === currentSeq && Object.keys(newMixTracks).length > 0) {
        setFreshTracksByMix(newMixTracks);
      }
    } catch {
      // Graceful fallback to seeded mix generation
    } finally {
      if (rerollSeqRef.current === currentSeq) {
        setIsRefreshing(false);
      }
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
          disabled={isRefreshing}
          aria-label="Đổi gợi ý Daily Mix từ YouTube"
        >
          {isRefreshing ? (
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
          ) : (
            <Shuffle size={16} aria-hidden="true" />
          )}
          <span>Đổi gợi ý</span>
        </button>
      </header>

      {/* Mood Filter Chips */}
      <div className="daily-mix-mood-bar" role="tablist" aria-label="Bộ lọc thể loại Daily Mix">
        {DAILY_MOODS.map((mood) => {
          const isActive = selectedMood === mood.id;
          return (
            <button
              key={mood.id}
              type="button"
              className={`daily-mix-mood-pill ${isActive ? 'active' : ''}`}
              role="tab"
              aria-selected={isActive}
              onClick={() => setSelectedMood(mood.id)}
            >
              {mood.label}
            </button>
          );
        })}
      </div>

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
                onClick={() => onPlayYouTube({ ...first, queue, queueName: mix.title })}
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
                {mix.recommendationReason && (
                  <span className="daily-mix-reason" title={mix.recommendationReason}>
                    {mix.recommendationReason}
                  </span>
                )}
                <span className="daily-mix-preview" title={first.title}>{queue.length} bài · {first.title}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
});
