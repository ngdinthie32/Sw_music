import { youtubeTrackSelection, type YouTubeVideo } from '../player/trackSources';
import { ALL_HOT_TRACKS, KPOP_HITS_SHELF, POP_DANCE_ENERGY_SHELF } from './curatedTracks';

const trucNhanSongs: YouTubeVideo[] = [
  { id: 'hjYOanJelUs', title: 'Vạn Sự Như Ý', artist: 'Trúc Nhân' },
  { id: 'kdVeYgGtO3Q', title: 'Có Không Giữ Mất Đừng Tìm', artist: 'Trúc Nhân' },
  { id: 'rDhx4ejrPPA', title: 'Sáng Mắt Chưa?', artist: 'Trúc Nhân' },
];

// Discovery and continuous playback use individual editorial song IDs.
// A channel's uploads playlist may include Shorts, trailers or backstage clips.
export const youtubeCuratedSongPool: readonly YouTubeVideo[] = [
  ...new Map(
    [...trucNhanSongs, ...ALL_HOT_TRACKS.map(youtubeTrackSelection).filter((song) => song !== null)]
      .map((song) => [song.id, song]),
  ).values(),
];

function artistSongs(artist: string) {
  return youtubeCuratedSongPool.filter((song) => song.artist === artist || song.artist?.startsWith(`${artist} ft. `));
}

export const youtubeDiscoveryCatalog = [
  { id: 'truc_nhan', title: 'Trúc Nhân', genre: 'Nhạc Việt', queue: trucNhanSongs },
  { id: 'phung_khanh_linh', title: 'Phùng Khánh Linh', genre: 'Nhạc Việt', queue: artistSongs('Phùng Khánh Linh') },
  { id: 'son_tung', title: 'Sơn Tùng M-TP', genre: 'Nhạc Việt', queue: artistSongs('Sơn Tùng M-TP') },
  { id: 'hoang_dung', title: 'Hoàng Dũng', genre: 'Nhạc Việt', queue: artistSongs('Hoàng Dũng') },
  { id: 'taylor_swift', title: 'Taylor Swift', genre: 'US-UK', queue: artistSongs('Taylor Swift') },
  { id: 'the_weeknd', title: 'The Weeknd', genre: 'US-UK', queue: artistSongs('The Weeknd') },
  { id: 'blackpink', title: 'BLACKPINK', genre: 'K-Pop', queue: artistSongs('BLACKPINK') },
  { id: 'kpop_hits', title: 'K-Pop tuyển chọn', genre: 'K-Pop', queue: KPOP_HITS_SHELF.tracks.map(youtubeTrackSelection).filter((song) => song !== null) },
  { id: 'pop_dance', title: 'Pop Dance & EDM', genre: 'Nhạc điện tử', queue: POP_DANCE_ENERGY_SHELF.tracks.map(youtubeTrackSelection).filter((song) => song !== null) },
].filter(({ queue }) => queue.length > 0);
