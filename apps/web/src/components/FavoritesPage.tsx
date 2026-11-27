import { useRef, type CSSProperties, type ReactNode } from 'react';
import { ArrowUpRight, Clock3, Heart, Play, Shuffle } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { PlaybackContext, Track } from '@swmusic/contracts';
import { isInAppTrack, youtubeTrackSelection } from '../player/trackSources';
import { DetailHeroTracksSkeleton } from './PageSkeletons';
import { StickyScrollHeader } from './StickyScrollHeader';
import './favorites.css';

const FAVORITES_ADAPTIVE_RGB = '79, 70, 229';

type FavoritesPageProps = {
  tracks: Track[];
  hasProfile: boolean;
  loading?: boolean;
  loadError?: string;
  onRetry?: () => void;
  checkingAvailability: boolean;
  canPlayTrack?: (track: Track) => boolean;
  onOpenProfile: () => void;
  onPlay: (track: Track, context: PlaybackContext, queue?: Track[], replaceQueue?: boolean) => void;
  renderTrack: (track: Track, index: number, context: PlaybackContext) => ReactNode;
  activeQueueName?: string;
  activePlaying?: boolean;
  onTogglePlayback?: () => void;
};

const favoriteContext = {context_type: 'playlist', context_id: 'favorites'} as const;

const defaultCanPlayTrack = (track: Track) => isInAppTrack(track) || Boolean(youtubeTrackSelection(track));

export function FavoritesPage({
  tracks,
  hasProfile,
  loading,
  loadError,
  onRetry,
  checkingAvailability,
  canPlayTrack = defaultCanPlayTrack,
  onOpenProfile,
  onPlay,
  renderTrack,
  activeQueueName,
  activePlaying = false,
  onTogglePlayback,
}: FavoritesPageProps) {
  const heroSentinelRef = useRef<HTMLDivElement>(null);
  const playable = tracks.filter(canPlayTrack);
  const first = playable[0];
  const firstRank = first ? tracks.indexOf(first) + 1 : undefined;
  const minutes = Math.round(tracks.reduce((sum, track) => sum + track.duration_ms, 0) / 60000);
  const duration = minutes >= 60 ? `${Math.floor(minutes / 60)} giờ${minutes % 60 ? ` ${minutes % 60} phút` : ''}` : `${minutes} phút`;
  const isFavActive = activeQueueName === 'Bài hát yêu thích';
  const isFavPlaying = isFavActive && activePlaying;

  const shuffle = () => {
    const queue = [...playable];
    for (let index = queue.length - 1; index > 0; index--) {
      const other = Math.floor(Math.random() * (index + 1));
      [queue[index], queue[other]] = [queue[other], queue[index]];
    }
    if (queue[0]) onPlay(queue[0], {...favoriteContext, context_id: 'favorites_shuffle', rank: 1}, queue, true);
  };

  return (
    <section
      className="favorites-page sw-adaptive-page"
      aria-labelledby="favorites-title"
      style={{ '--adaptive-rgb': FAVORITES_ADAPTIVE_RGB } as CSSProperties}
    >
      <div className="sw-hero-wash" aria-hidden="true" />
      <StickyScrollHeader
        title="Bài hát yêu thích"
        adaptiveRgb={FAVORITES_ADAPTIVE_RGB}
        playing={isFavPlaying}
        canPlay={Boolean(first)}
        sentinelRef={heroSentinelRef}
        onPlayToggle={() => {
          if (isFavActive && onTogglePlayback) {
            onTogglePlayback();
          } else if (first) {
            onPlay(first, { ...favoriteContext, rank: firstRank }, playable, true);
          }
        }}
      />
      <header className="favorites-hero">
        <div className="favorites-cover" aria-hidden="true"><Heart fill="currentColor" strokeWidth={0} /></div>
        <div className="favorites-hero-text">
          <h1 id="favorites-title">Bài hát yêu thích</h1>
          {tracks.length > 0 && <p>{tracks.length} bài hát{minutes > 0 && <> <span aria-hidden="true">·</span> {duration}</>}</p>}
        </div>
      </header>
      <div ref={heroSentinelRef} className="sw-sticky-sentinel" aria-hidden="true" />

      {loading && !loadError ? (
        <DetailHeroTracksSkeleton rows={6} label="Đang tải bài hát yêu thích" />
      ) : loadError ? (
        <div className="favorites-empty-wrap">
          <div className="favorites-empty">
            <p role="alert">{loadError}</p>
            <button type="button" className="favorites-empty-action" onClick={onRetry}>Thử lại</button>
          </div>
        </div>
      ) : tracks.length === 0 ? (
        <div className="favorites-empty-wrap">
          <div className="favorites-empty">
            <h2>{hasProfile ? 'Bạn chưa lưu bài nào' : 'Lưu lại những bài bạn thích'}</h2>
            <p>{hasProfile ? 'Bấm trái tim bên cạnh một bài hát để thêm vào đây.' : 'Đăng nhập để lưu bài hát vào danh sách yêu thích.'}</p>
            {hasProfile ? <Link className="favorites-empty-action" to="/">Khám phá nhạc <ArrowUpRight size={16} aria-hidden="true" /></Link>
              : <button className="favorites-empty-action" type="button" onClick={onOpenProfile}>Đăng nhập</button>}
          </div>
        </div>
      ) : (
        <div className="favorites-list">
          {first && <div className="favorites-controls">
            <button type="button" className="favorites-play" disabled={checkingAvailability}
              data-track-id={first.id} data-context-type="playlist" data-context-id="favorites" data-rank={firstRank}
              onClick={() => onPlay(first, {...favoriteContext, rank: firstRank}, playable, true)}>
              <Play size={17} fill="currentColor" aria-hidden="true" />
              {playable.length === tracks.length ? 'Phát tất cả' : 'Phát các bài có audio'}
            </button>
            {playable.length > 1 && <button type="button" className="favorites-shuffle" disabled={checkingAvailability} onClick={shuffle}>
              <Shuffle size={19} aria-hidden="true" /> Trộn bài
            </button>}
          </div>}
          {!first && <p>Nhập bản audio của các bài đã lưu vào <Link to="/library">Thư viện</Link> để nghe trong SW Music.</p>}
          <div className="favorites-list-heading" aria-hidden="true"><span>#</span><span>Bài hát</span><Clock3 size={17} /></div>
          <ol className="favorites-tracks" aria-label="Danh sách bài hát yêu thích">
            {tracks.map((track, index) => <li key={track.id}>{renderTrack(track, index, favoriteContext)}</li>)}
          </ol>
        </div>
      )}
    </section>
  );
}
