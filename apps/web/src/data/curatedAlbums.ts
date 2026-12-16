// apps/web/src/data/curatedAlbums.ts
import type {Track} from '@swmusic/contracts';
import {youtubeWatchUrl, type YouTubeVideo} from '../player/trackSources';

export interface AlbumTrackItem {
  release_track_id: string;
  disc_number: number;
  track_number: number;
  recording_id: string;
  title: string;
  artist: string;
  duration_ms: number;
  play_count: number;
  provider: 'audius' | 'jamendo' | 'youtube' | null;
  provider_track_id: string | null;
  source_page_url?: string | null;
  stream_url?: string | null;
  license_type?: string | null;
  license_url?: string | null;
  attribution_text?: string | null;
  analytics_allowed?: boolean;
}

export type AlbumCategory = 'vpop' | 'international' | 'indie' | 'kpop' | 'data';

export interface AlbumDetailData {
  release_id: string;
  release_title: string;
  artist_name: string;
  release_type: string;
  release_date: string;
  cover_url: string;
  dominant_color_hex: string;
  category?: AlbumCategory;
  total_tracks: number;
  swmusic_tracks_count?: number;
  total_duration_ms: number;
  total_album_plays: number;
  max_track_plays: number;
  top_track_title: string;
  hit_concentration_ratio_pct: number | null;
  concentration_tier: string;
  tracks: AlbumTrackItem[];
}

function albTrk(
  albumId: string,
  num: number,
  title: string,
  artist: string,
  duration_ms: number,
  ytId?: string,
  play_count = 120000
): AlbumTrackItem {
  return {
    release_track_id: `${albumId}_trk_${num}`,
    disc_number: 1,
    track_number: num,
    recording_id: `rec_${albumId}_${num}`,
    title,
    artist,
    duration_ms,
    play_count,
    provider: ytId ? 'youtube' : null,
    provider_track_id: ytId || null,
    source_page_url: ytId ? `https://www.youtube.com/watch?v=${ytId}` : null,
    stream_url: ytId ? `https://www.youtube.com/watch?v=${ytId}` : null,
    license_type: ytId ? 'YouTube Standard' : null,
    license_url: ytId ? 'https://www.youtube.com/t/terms' : null,
    attribution_text: ytId ? `${artist} Official` : null,
    analytics_allowed: false
  };
}

export function normalizeCuratedAlbum(album: AlbumDetailData): AlbumDetailData {
  const tracks = album.tracks ?? [];
  const total_tracks = tracks.length;
  const swmusic_tracks_count = total_tracks;
  const total_duration_ms = tracks.reduce(
    (sum, track) => sum + (Number.isFinite(track.duration_ms) ? track.duration_ms : 0),
    0,
  );
  const total_album_plays = tracks.reduce(
    (sum, track) => sum + (Number.isFinite(track.play_count) ? track.play_count : 0),
    0,
  );
  let topTrack: AlbumTrackItem | null = null;
  for (const track of tracks) {
    if (!topTrack || track.play_count > topTrack.play_count) {
      topTrack = track;
    }
  }
  const max_track_plays = topTrack ? topTrack.play_count : 0;
  const top_track_title = topTrack ? topTrack.title : album.top_track_title;
  const hit_concentration_ratio_pct =
    total_album_plays > 0
      ? Math.round((max_track_plays / total_album_plays) * 1000) / 10
      : null;
  const concentration_tier =
    hit_concentration_ratio_pct === null
      ? 'Chưa có dữ liệu'
      : hit_concentration_ratio_pct < 25
        ? 'Phân bổ đều'
        : hit_concentration_ratio_pct < 50
          ? 'Tập trung trung bình'
          : hit_concentration_ratio_pct < 75
            ? 'Tập trung cao'
            : 'Tập trung rất cao';

  return {
    ...album,
    total_tracks,
    swmusic_tracks_count,
    total_duration_ms,
    total_album_plays,
    max_track_plays,
    top_track_title,
    hit_concentration_ratio_pct,
    concentration_tier,
  };
}

const RAW_CURATED_ALBUMS: AlbumDetailData[] = [
  // 1. Phùng Khánh Linh - CITOPIA
  {
    release_id: 'album_citopia',
    release_title: 'CITOPIA',
    artist_name: 'Phùng Khánh Linh',
    release_type: 'album',
    release_date: '2022-11-11',
    cover_url: 'https://upload.wikimedia.org/wikipedia/vi/5/59/Citopia.webp',
    dominant_color_hex: '#ec4899',
    category: 'vpop',
    total_tracks: 10,
    swmusic_tracks_count: 10,
    total_duration_ms: 2105000,
    total_album_plays: 196900,
    max_track_plays: 31200,
    top_track_title: 'quý cô say xỉn (secret sunday)',
    hit_concentration_ratio_pct: 15.8,
    concentration_tier: 'Phân bổ đều',
    tracks: [
      albTrk('citopia', 1, 'căn gác mùa hè (sweet summer)', 'Phùng Khánh Linh', 191000, 'lGutm8BT84Q', 28500),
      albTrk('citopia', 2, 'quý cô say xỉn (secret sunday)', 'Phùng Khánh Linh', 202000, '9RqYTF5M72c', 31200),
      albTrk('citopia', 3, 'nói lời có giữ lời (words of wind)', 'Phùng Khánh Linh', 209000, '2HKq70AdeKA', 18400),
      albTrk('citopia', 4, 'ngưu tầm ngưu mã tầm mã (bye bye)', 'Phùng Khánh Linh', 203000, 'bH9xkG_r6N4', 16200),
      albTrk('citopia', 5, '1 2 3 4 tí tách (cry cry)', 'Phùng Khánh Linh', 201000, 'jnYOhBEOeAA', 15900),
      albTrk('citopia', 6, 'năm ngoái giờ này (after all)', 'Phùng Khánh Linh', 206000, 'lJkiUFGjRe4', 21400),
      albTrk('citopia', 7, 'mùa hè 1994 (summer 1994)', 'Phùng Khánh Linh', 206000, 'ft8ZsbftBjE', 14800),
      albTrk('citopia', 8, 'đằng sau sân khấu (mystic moonlight)', 'Phùng Khánh Linh', 195000, 'IIKJeZLd_NY', 13500),
      albTrk('citopia', 9, 'sài gòn ôm lấy em (sentimental saigon)', 'Phùng Khánh Linh', 219000, 'AD-oznycRLc', 17800),
      albTrk('citopia', 10, 'em tạm đi vắng khi anh thức giấc (day dreamer)', 'Phùng Khánh Linh', 273000, 'iaWH4eDtRxU', 19200)
    ]
  },

  // 2. The Weeknd - After Hours
  {
    release_id: 'album_after_hours',
    release_title: 'After Hours',
    artist_name: 'The Weeknd',
    release_type: 'album',
    release_date: '2020-03-20',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/2b/b9/fe/2bb9fef5-d7f3-8345-25a9-db0e79fde4e4/20UMGIM11048.rgb.jpg/600x600bb.jpg',
    dominant_color_hex: '#dc2626',
    category: 'international',
    total_tracks: 14,
    swmusic_tracks_count: 14,
    total_duration_ms: 3360000,
    total_album_plays: 2850000,
    max_track_plays: 890000,
    top_track_title: 'Blinding Lights',
    hit_concentration_ratio_pct: 31.2,
    concentration_tier: 'Tập trung trung bình',
    tracks: [
      albTrk('after_hours', 1, 'Alone Again', 'The Weeknd', 250000, 'JH398xAYpZA', 180000),
      albTrk('after_hours', 2, 'Too Late', 'The Weeknd', 239000, 'nl71vFvVOvw', 210000),
      albTrk('after_hours', 3, 'Hardest to Love', 'The Weeknd', 211000, 'pM3nIOYF2W8', 190000),
      albTrk('after_hours', 4, 'Scared to Live', 'The Weeknd', 191000, 'MzsU_sn2aIE', 175000),
      albTrk('after_hours', 5, 'Snowchild', 'The Weeknd', 247000, 'G0JKdFjWkLA', 160000),
      albTrk('after_hours', 6, 'Escape from LA', 'The Weeknd', 355000, 'vsARlcGW0jE', 150000),
      albTrk('after_hours', 7, 'Heartless', 'The Weeknd', 200000, '-uj9b9JCIJM', 380000),
      albTrk('after_hours', 8, 'Faith', 'The Weeknd', 283000, '8xH0sdjMINY', 220000),
      albTrk('after_hours', 9, 'Blinding Lights', 'The Weeknd', 200000, '4NRXx6U8ABQ', 890000),
      albTrk('after_hours', 10, 'In Your Eyes', 'The Weeknd', 237000, 'dqRZDebPIGs', 340000),
      albTrk('after_hours', 11, 'Save Your Tears', 'The Weeknd', 215000, 'XXYlFuWEuKI', 420000),
      albTrk('after_hours', 12, 'Repeat After Me (Interlude)', 'The Weeknd', 195000, 'CE-Iy24NOTY', 110000),
      albTrk('after_hours', 13, 'After Hours', 'The Weeknd', 361000, 'ygTZZpVkmKg', 310000),
      albTrk('after_hours', 14, 'Until I Bleed Out', 'The Weeknd', 190000, 'i58MNnk6BhY', 95000)
    ]
  },

  // 3. Doja Cat - Planet Her
  {
    release_id: 'album_planet_her',
    release_title: 'Planet Her',
    artist_name: 'Doja Cat',
    release_type: 'album',
    release_date: '2021-06-25',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/4f/4b/ee/4f4bee71-d197-67ab-2a42-913dc416df0d/886449138869.jpg/600x600bb.jpg',
    dominant_color_hex: '#a855f7',
    category: 'international',
    total_tracks: 12,
    swmusic_tracks_count: 12,
    total_duration_ms: 2228000,
    total_album_plays: 820000,
    max_track_plays: 490000,
    top_track_title: 'Woman',
    hit_concentration_ratio_pct: 59.8,
    concentration_tier: 'Tập trung cao',
    tracks: [
      albTrk('planet_her', 1, 'Woman', 'Doja Cat', 172000, 'yxW5yuzVi8w', 490000),
      albTrk('planet_her', 2, 'Naked', 'Doja Cat', 224000, 'NlGBKVcXZq0', 260000),
      albTrk('planet_her', 3, 'Payday', 'Doja Cat ft. Young Thug', 212000, 'Qn8v3si_mDI', 250000),
      albTrk('planet_her', 4, 'Get Into It (Yuh)', 'Doja Cat', 138000, '9Ko-nEYJ1GE', 390000),
      albTrk('planet_her', 5, 'Need to Know', 'Doja Cat', 210000, 'dI3xkL7qUAc', 580000),
      albTrk('planet_her', 6, "I Don't Do Drugs", 'Doja Cat ft. Ariana Grande', 189000, 'OjHAOvR8kps', 340000),
      albTrk('planet_her', 7, 'Love to Dream', 'Doja Cat', 216000, 'pOZpy3vlNwE', 240000),
      albTrk('planet_her', 8, 'You Right', 'Doja Cat & The Weeknd', 186000, 'JXgV1rXUoME', 470000),
      albTrk('planet_her', 9, 'Been Like This', 'Doja Cat', 177000, 'rc9f8-gFa7Q', 210000),
      albTrk('planet_her', 10, 'Options', 'Doja Cat ft. JID', 159000, 'TJoS_CZlbjc', 230000),
      albTrk('planet_her', 11, "Ain't Shit", 'Doja Cat', 174000, '13MvatpPQv4', 350000),
      albTrk('planet_her', 12, 'Imagine', 'Doja Cat', 148000, 'v_gld3_hExw', 190000),
      albTrk('planet_her', 13, 'Alone', 'Doja Cat', 228000, 'dVJWhCl-IBg', 180000),
      albTrk('planet_her', 14, 'Kiss Me More', 'Doja Cat ft. SZA', 208000, '0EVVKs6DQLo', 430000)
    ]
  },

  // 4. Wren Evans - LoiChoi: The Cassette
  {
    release_id: 'album_loichoi',
    release_title: 'LoiChoi: The Cassette',
    artist_name: 'Wren Evans',
    release_type: 'album',
    release_date: '2023-12-17',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/8f/6b/8d/8f6b8d5d-dcb4-3205-6e11-2af72f46437b/23UM1IM65964.rgb.jpg/600x600bb.jpg',
    dominant_color_hex: '#f59e0b',
    category: 'vpop',
    total_tracks: 11,
    swmusic_tracks_count: 11,
    total_duration_ms: 1906000,
    total_album_plays: 340000,
    max_track_plays: 280000,
    top_track_title: 'Từng Quen',
    hit_concentration_ratio_pct: 82.3,
    concentration_tier: 'Tập trung rất cao',
    tracks: [
      albTrk('loichoi', 1, 'Phóng Đổ Tim Em', 'Wren Evans', 165000, 'B9otsRRe0BE', 180000),
      albTrk('loichoi', 2, 'Call Me', 'Wren Evans', 200000, 'WRCoRYtiDDQ', 150000),
      albTrk('loichoi', 3, 'Cầu Vĩnh Tuy', 'Wren Evans', 198000, 'CXzhWT88OXU', 140000),
      albTrk('loichoi', 4, 'Từng Quen', 'Wren Evans', 176000, 'zepHPnUDROE', 280000),
      albTrk('loichoi', 5, 'Bé Ơi Từ Từ', 'Wren Evans', 182000, 'HW2pJ1SzhR8', 160000),
      albTrk('loichoi', 6, 'Lối Chơi (Interlude)', 'Wren Evans', 95000, 'jj0N_lzwXVE', 90000),
      albTrk('loichoi', 7, 'Tình Yêu Vĩ Mô', 'Wren Evans', 184000, 'v-q1zFZR-wY', 145000),
      albTrk('loichoi', 8, 'Việt Kiều', 'Wren Evans', 192000, '1XBr5BCKoTE', 170000),
      albTrk('loichoi', 9, 'ĐĐĐ', 'Wren Evans', 170000, 'uWPy5-4jBSE', 135000),
      albTrk('loichoi', 10, 'Quyền Anh', 'Wren Evans', 180000, 'eHLSikhKB7g', 130000),
      albTrk('loichoi', 11, 'Tò Te Tí', 'Wren Evans', 164000, 'aCqmdPaTVSg', 210000)
    ]
  },

  // 5. Hoàng Dũng - Yên
  {
    release_id: 'album_yen',
    release_title: 'Yên',
    artist_name: 'Hoàng Dũng',
    release_type: 'ep',
    release_date: '2022-08-24',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/65/4f/63/654f63fe-f59f-754d-0dea-e34dac9f702f/cover.jpg/600x600bb.jpg',
    dominant_color_hex: '#10b981',
    category: 'vpop',
    total_tracks: 4,
    swmusic_tracks_count: 4,
    total_duration_ms: 845000,
    total_album_plays: 290000,
    max_track_plays: 180000,
    top_track_title: 'Đoạn Kết Mới',
    hit_concentration_ratio_pct: 62.1,
    concentration_tier: 'Tập trung cao',
    tracks: [
      albTrk('yen', 1, 'Yên (Intro)', 'Hoàng Dũng', 86000, 'tPm2hCe2Hdg', 90000),
      albTrk('yen', 2, 'Ném Câu Yêu Vào Không Trung', 'Hoàng Dũng', 254000, '4vmq4HpozPA', 130000),
      albTrk('yen', 3, 'Đôi Mươi', 'Hoàng Dũng', 245000, '-KSKlHOreXo', 170000),
      albTrk('yen', 4, 'Đoạn Kết Mới', 'Hoàng Dũng', 260000, 'I-Y4kN5LXy8', 180000)
    ]
  },

  // 6. Hoàng Dũng - 25
  {
    release_id: 'album_25_hoang_dung',
    release_title: '25',
    artist_name: 'Hoàng Dũng',
    release_type: 'album',
    release_date: '2020-12-16',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/50/85/72/50857290-8bc1-5cf7-7d67-5963b8dd8412/190296174940.jpg/600x600bb.jpg',
    dominant_color_hex: '#3b82f6',
    category: 'vpop',
    total_tracks: 9,
    swmusic_tracks_count: 9,
    total_duration_ms: 2219000,
    total_album_plays: 520000,
    max_track_plays: 380000,
    top_track_title: 'Nàng Thơ',
    hit_concentration_ratio_pct: 73.1,
    concentration_tier: 'Tập trung cao',
    tracks: [
      albTrk('album25', 1, 'Nàng Thơ', 'Hoàng Dũng', 254000, 'Zzn9-ATB9aU', 380000),
      albTrk('album25', 2, 'Thói Quen', 'Hoàng Dũng', 235000, 'q0w7EenpwKo', 135000),
      albTrk('album25', 3, 'Chia Tay', 'Hoàng Dũng', 228000, 'O3wEzsezoHA', 140000),
      albTrk('album25', 4, 'Vì Một Câu Nói', 'Hoàng Dũng', 240000, 'p6LAzdCfhjU', 175000),
      albTrk('album25', 5, 'Ngủ Đi Để Thấy Nhau Còn Hồn Nhiên', 'Hoàng Dũng', 250000, 'OUZA0RAv85U', 150000),
      albTrk('album25', 6, 'Bụi', 'Hoàng Dũng', 215000, '9QajuKCGYyI', 120000),
      albTrk('album25', 7, 'Nửa Thập Kỷ', 'Hoàng Dũng', 248000, 'mVZoNpVt5pg', 190000),
      albTrk('album25', 8, 'Bữa Tiệc Của Những Giác Quan', 'Hoàng Dũng', 238000, 'F3JutNR57zM', 130000),
      albTrk('album25', 9, 'Về Nhà', 'Hoàng Dũng', 265000, 'NX71Uz6bqwo', 160000)
    ]
  },

  // 7. Phùng Khánh Linh - Yesteryear
  {
    release_id: 'album_yesteryear',
    release_title: 'Yesteryear',
    artist_name: 'Phùng Khánh Linh',
    release_type: 'album',
    release_date: '2020-12-03',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/f0/39/b7/f039b70e-a6e4-6a3c-96b7-53fe19d0b6ec/cover.jpg/600x600bb.jpg',
    dominant_color_hex: '#6366f1',
    category: 'vpop',
    total_tracks: 13,
    swmusic_tracks_count: 13,
    total_duration_ms: 2893000,
    total_album_plays: 180000,
    max_track_plays: 95000,
    top_track_title: 'chỉ buồn hôm nay',
    hit_concentration_ratio_pct: 52.8,
    concentration_tier: 'Tập trung trung bình',
    tracks: [
      albTrk('yesteryear', 1, 'yêu hết tấm thân này (in the mood for love)', 'Phùng Khánh Linh ft. Josh Frigo', 215000, 'k7UujgloAhE', 65000),
      albTrk('yesteryear', 2, 'chỉ còn lại hai ta (dance in the city)', 'Phùng Khánh Linh', 220000, 'TBhoo0Qzmxg', 58000),
      albTrk('yesteryear', 3, 'chỉ buồn hôm nay (one blue day)', 'Phùng Khánh Linh', 231000, 'f8ch9CR3JWA', 95000),
      albTrk('yesteryear', 4, 'lá thư #100 (letter #100)', 'Phùng Khánh Linh', 240000, '0Kw33dqqNaQ', 62000),
      albTrk('yesteryear', 5, 'mpg', 'Phùng Khánh Linh', 210000, 'nsyTgZdoa1g', 71000),
      albTrk('yesteryear', 6, 'đừng thả thính (don\'t flirt)', 'Phùng Khánh Linh', 208000, 'jzkND-U4M1g', 54000),
      albTrk('yesteryear', 7, 'anh đã không rõ ràng với em (love confusion)', 'Phùng Khánh Linh ft. MYRNE', 225000, 'll4ntSJ9Jok', 69000),
      albTrk('yesteryear', 8, 'sao anh không hiểu? (why can\'t you?)', 'Phùng Khánh Linh', 215000, 'Plog3T2VzI4', 57000),
      albTrk('yesteryear', 9, 'thế giới không anh (world without you)', 'Phùng Khánh Linh', 225000, 'JVdyx_aC_i8', 63000),
      albTrk('yesteryear', 10, 'cô gái nhân ái (he said she said)', 'Phùng Khánh Linh', 212000, '3Vf-0XCGJdo', 75000),
      albTrk('yesteryear', 11, 'hoa tiêu dao (fading flower)', 'Phùng Khánh Linh', 228000, '68uRWAjFQWY', 51000),
      albTrk('yesteryear', 12, 'gói tình em rồi về (packed my things and leave)', 'Phùng Khánh Linh', 238000, 'zAjrkG7YO3w', 82000),
      albTrk('yesteryear', 13, 'em của ngày hôm qua (yesterme)', 'Phùng Khánh Linh', 195000, 'otYMDD1fm5Y', 88000)
    ]
  },

  // 8. Sơn Tùng M-TP - m-tp M-TP
  {
    release_id: 'album_mtp_m_tp',
    release_title: 'm-tp M-TP',
    artist_name: 'Sơn Tùng M-TP',
    release_type: 'album',
    release_date: '2017-04-01',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/63/1b/1a/631b1a1d-f87c-2864-1b9f-47ffd625e33f/23UM1IM10806.rgb.jpg/600x600bb.jpg',
    dominant_color_hex: '#e11d48',
    category: 'vpop',
    total_tracks: 18,
    swmusic_tracks_count: 18,
    total_duration_ms: 4380000,
    total_album_plays: 4680000,
    max_track_plays: 680000,
    top_track_title: 'Nơi Này Có Anh',
    hit_concentration_ratio_pct: 14.5,
    concentration_tier: 'Phân bổ đều',
    tracks: [
      albTrk('mtp', 1, 'Cơn Mưa Ngang Qua', 'Sơn Tùng M-TP', 231000, 'hO4X_mJSqPI', 410000),
      albTrk('mtp', 2, 'Anh Sai Rồi', 'Sơn Tùng M-TP', 255000, '0zdaS6qvmWY', 280000),
      albTrk('mtp', 3, 'Nắng Ấm Xa Dần', 'Sơn Tùng M-TP', 235000, '488ceQWoGGw', 360000),
      albTrk('mtp', 4, 'Em Của Ngày Hôm Qua', 'Sơn Tùng M-TP', 232000, 'I_U4mU7Dq_4', 520000),
      albTrk('mtp', 5, 'Chắc Ai Đó Sẽ Về', 'Sơn Tùng M-TP', 262000, 'obUwyRm6hac', 490000),
      albTrk('mtp', 6, 'Không Phải Dạng Vừa Đâu', 'Sơn Tùng M-TP', 247000, 'opejV49frug', 390000),
      albTrk('mtp', 7, 'Thái Bình Mồ Hôi Rơi', 'Sơn Tùng M-TP', 294000, '5Jm9g0YdGDU', 320000),
      albTrk('mtp', 8, 'Khuôn Mặt Đáng Thương', 'Sơn Tùng M-TP', 248000, '2Zvx2cn37HQ', 270000),
      albTrk('mtp', 9, 'Tiến Lên Việt Nam Ơi', 'Sơn Tùng M-TP', 215000, 'wDGvlQRoIas', 210000),
      albTrk('mtp', 10, 'Ấn Nút Nhớ... Thả Giấc Mơ', 'Sơn Tùng M-TP', 220000, 'aTKQHlIG-BM', 250000),
      albTrk('mtp', 11, 'Âm Thầm Bên Em', 'Sơn Tùng M-TP', 290000, '30KI5SuECuc', 480000),
      albTrk('mtp', 12, 'Buông Đôi Tay Nhau Ra', 'Sơn Tùng M-TP', 228000, 'odX27UVKw2g', 430000),
      albTrk('mtp', 13, 'Như Ngày Hôm Qua', 'Sơn Tùng M-TP', 222000, 'wXdT8lF8LBo', 260000),
      albTrk('mtp', 14, 'Remember Me (SlimV Remix)', 'Sơn Tùng M-TP ft. SlimV', 202000, 'vfWbIEJDwe8', 230000),
      albTrk('mtp', 15, 'Một Năm Mới Bình An', 'Sơn Tùng M-TP', 240000, 'Thf6-faRGI4', 240000),
      albTrk('mtp', 16, 'Chúng Ta Không Thuộc Về Nhau', 'Sơn Tùng M-TP', 234000, 'qGRU3sRbaYw', 540000),
      albTrk('mtp', 17, 'Lạc Trôi', 'Sơn Tùng M-TP', 240000, 'Llw9Q6akRo4', 590000),
      albTrk('mtp', 18, 'Nơi Này Có Anh', 'Sơn Tùng M-TP', 260000, 'FN7ALfpGxiI', 680000)
    ]
  },

  // 9. Sơn Tùng M-TP - Chúng Ta Của Tương Lai
  {
    release_id: 'album_chung_ta_cua_tuong_lai',
    release_title: 'Chúng Ta Của Tương Lai',
    artist_name: 'Sơn Tùng M-TP',
    release_type: 'single',
    release_date: '2024-03-08',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/19/c5/b4/19c5b46f-62a3-e9aa-f9a1-ca3af338c1eb/24UMGIM48787.rgb.jpg/600x600bb.jpg',
    dominant_color_hex: '#14b8a6',
    category: 'vpop',
    total_tracks: 1,
    swmusic_tracks_count: 1,
    total_duration_ms: 250000,
    total_album_plays: 890000,
    max_track_plays: 620000,
    top_track_title: 'Chúng Ta Của Tương Lai',
    hit_concentration_ratio_pct: 69.7,
    concentration_tier: 'Tập trung cao',
    tracks: [
      albTrk('ctctl', 1, 'Chúng Ta Của Tương Lai', 'Sơn Tùng M-TP', 250000, 'zoEtcR5EW08', 620000),
    ]
  },

  // 10. HIEUTHUHAI - Ai Cũng Phải Bắt Đầu Từ Đâu Đó
  {
    release_id: 'album_ai_cung_phai_bat_dau_tu_dau_do',
    release_title: 'Ai Cũng Phải Bắt Đầu Từ Đâu Đó',
    artist_name: 'HIEUTHUHAI',
    release_type: 'album',
    release_date: '2023-10-16',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/9a/80/e5/9a80e53a-197d-6d4d-2799-ac0a68427d12/602458735987_Cover.jpg/600x600bb.jpg',
    dominant_color_hex: '#d97706',
    category: 'vpop',
    total_tracks: 13,
    swmusic_tracks_count: 13,
    total_duration_ms: 2470000,
    total_album_plays: 720000,
    max_track_plays: 350000,
    top_track_title: 'Không Thể Say',
    hit_concentration_ratio_pct: 48.6,
    concentration_tier: 'Tập trung trung bình',
    tracks: [
      albTrk('hieuthuhai', 1, 'Ai Cũng Phải Bắt Đầu Từ Đâu Đó', 'HIEUTHUHAI', 195000, '2rvMy0Itg1E', 180000),
      albTrk('hieuthuhai', 2, 'Giờ Thì Ai Cười', 'HIEUTHUHAI', 188000, 'R6p6c-feIqw', 190000),
      albTrk('hieuthuhai', 3, 'Không Phải Gu', 'HIEUTHUHAI ft. B Ray, Tage', 190000, 'd2X7VnUNJXk', 195000),
      albTrk('hieuthuhai', 4, 'Siêu Sao', 'HIEUTHUHAI', 176000, 'ZEj7D3ITDJg', 170000),
      albTrk('hieuthuhai', 5, 'Đi Họp Lớp', 'HIEUTHUHAI', 185000, 'GHglSnomLYg', 140000),
      albTrk('hieuthuhai', 6, 'Không Thể Say', 'HIEUTHUHAI', 214000, 'i0nd3NPJ4MI', 350000),
      albTrk('hieuthuhai', 7, 'Exit Sign', 'HIEUTHUHAI ft. marzuz', 205000, 'sJt_i0hOugA', 310000),
      albTrk('hieuthuhai', 8, 'Visa Interlude', 'HIEUTHUHAI', 105000, 'DO_YgxmvV9g', 160000),
      albTrk('hieuthuhai', 9, 'Sắp Nổi Tiếng', 'HIEUTHUHAI', 174000, '1aQvpcRHlCg', 135000),
      albTrk('hieuthuhai', 10, 'KPI', 'HIEUTHUHAI', 182000, 'fijVRhxmCIA', 165000),
      albTrk('hieuthuhai', 11, 'Everything Will Be Okay', 'HIEUTHUHAI', 195000, 'jy0bbnaIJ5E', 260000),
      albTrk('hieuthuhai', 12, 'Cho Em An Toàn', 'HIEUTHUHAI', 192000, 'Ft1Z3pXwlPM', 150000),
      albTrk('hieuthuhai', 13, 'NOLOVENOLIFE', 'HIEUTHUHAI', 198000, 'F084mTHtBpI', 175000)
    ]
  },

  // 11. MONO - 22
  {
    release_id: 'album_22_mono',
    release_title: '22',
    artist_name: 'MONO',
    release_type: 'album',
    release_date: '2022-08-18',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/42/b6/13/42b6139f-7e7a-c801-9823-f48522ad002e/22UMGIM86209.rgb.jpg/600x600bb.jpg',
    dominant_color_hex: '#8b5cf6',
    category: 'vpop',
    total_tracks: 9,
    swmusic_tracks_count: 9,
    total_duration_ms: 1906000,
    total_album_plays: 680000,
    max_track_plays: 490000,
    top_track_title: 'Waiting For You',
    hit_concentration_ratio_pct: 72.1,
    concentration_tier: 'Tập trung cao',
    tracks: [
      albTrk('mono22', 1, 'Intro', 'MONO', 59000, 'lBn4Vv0kH1o', 110000),
      albTrk('mono22', 2, 'Buông', 'MONO', 149000, 'H9uSCzUclMY', 170000),
      albTrk('mono22', 3, 'Em Là', 'MONO', 197000, 'bpOwZ68fcQE', 280000),
      albTrk('mono22', 4, 'Kill Me', 'MONO', 202000, '1CdHcteuFD0', 145000),
      albTrk('mono22', 5, 'Quên Anh Đi', 'MONO', 218000, 'j91oSWmr1f4', 210000),
      albTrk('mono22', 6, 'MONOlogue', 'MONO', 64000, 'AOeZLAN1JDw', 115000),
      albTrk('mono22', 7, 'Anh Không Thể', 'MONO', 212000, 'fyf8z1njZs4', 165000),
      albTrk('mono22', 8, 'Do You', 'MONO', 198000, 'mhaUUGz--cw', 150000),
      albTrk('mono22', 9, 'Cô nương Ahhhh~', 'MONO', 56000, '4XWcclXoLa0', 155000),
      albTrk('mono22', 10, 'Waiting For You', 'MONO', 265000, 'okz5RIZRT0U', 490000),
      albTrk('mono22', 11, 'L.I.E', 'MONO', 226000, 'KLZgIuTQDA4', 180000)
    ]
  },

  // 12. Vũ. - Một Vạn Năm
  {
    release_id: 'album_mot_van_nam',
    release_title: 'Một Vạn Năm',
    artist_name: 'Vũ.',
    release_type: 'album',
    release_date: '2022-09-08',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music112/v4/21/40/f8/2140f8b1-e47b-f1cc-ba6b-c97dbb9878bb/5054197340369.jpg/600x600bb.jpg',
    dominant_color_hex: '#059669',
    category: 'indie',
    total_tracks: 9,
    swmusic_tracks_count: 9,
    total_duration_ms: 2288000,
    total_album_plays: 420000,
    max_track_plays: 260000,
    top_track_title: 'Bước Qua Nhau',
    hit_concentration_ratio_pct: 61.9,
    concentration_tier: 'Tập trung cao',
    tracks: [
      albTrk('mvn', 1, 'Chậm Lại', 'Vũ.', 245000, '42fX4KKYNjQ', 140000),
      albTrk('mvn', 2, 'Cô Ta', 'Vũ.', 255000, 'lxBC4SYjb2I', 170000),
      albTrk('mvn', 3, 'Bước Qua Mùa Cô Đơn', 'Vũ.', 278000, 'n6Pnzi6r9NU', 210000),
      albTrk('mvn', 4, 'Anh Nhớ Ra', 'Vũ. ft. Trang', 235000, 'jpTGDGxmOig', 145000),
      albTrk('mvn', 5, 'Bước Qua Nhau', 'Vũ.', 257000, 'ixdSsW5n2rI', 260000),
      albTrk('mvn', 6, 'Cuộc Đối Thoại Không Hồi Kết', 'Vũ. ft. Mạc Mai Sương', 260000, 'mAn4oSdm1os', 135000),
      albTrk('mvn', 7, 'Nhường Lại Em', 'Vũ. ft. Phúc Du', 248000, 'mMljgrcqdB4', 145000),
      albTrk('mvn', 8, 'Chợt Nhìn Nhau', 'Vũ.', 240000, 'kL-emzUxA4I', 125000),
      albTrk('mvn', 9, 'Sau Chia Tay Ta Còn Gì?', 'Vũ.', 250000, 'yTj9Owe40do', 150000)
    ]
  },

  // 13. Vũ. - Bảo Tàng Của Nuối Tiếc
  {
    release_id: 'album_bao_tang_cua_nuoi_tiec',
    release_title: 'Bảo Tàng Của Nuối Tiếc',
    artist_name: 'Vũ.',
    release_type: 'album',
    release_date: '2024-09-27',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/21/2d/f4/212df4ab-0f11-2233-5c0e-721de3cc8f1b/5021732505477.jpg/600x600bb.jpg',
    dominant_color_hex: '#475569',
    category: 'indie',
    total_tracks: 10,
    swmusic_tracks_count: 10,
    total_duration_ms: 2439000,
    total_album_plays: 310000,
    max_track_plays: 210000,
    top_track_title: 'Những Lời Hứa Bỏ Quên',
    hit_concentration_ratio_pct: 67.7,
    concentration_tier: 'Tập trung cao',
    tracks: [
      albTrk('btn', 1, 'Nếu Những Tiếc Nuối', 'Vũ.', 248000, '4NkJYfhRnBI', 160000),
      albTrk('btn', 2, 'Mùa Mưa Ấy', 'Vũ.', 244000, 'QQzt-veR3fY', 130000),
      albTrk('btn', 3, 'Ngồi Chờ Trong Vấn Vương', 'Vũ. ft. Mỹ Anh', 235000, 'iAQRqHy7QOI', 140000),
      albTrk('btn', 4, 'Dành Hết Xuân Thì Để Chờ Nhau', 'Vũ. ft. Hà Anh Tuấn', 256000, 'ngbqjNPSMQk', 185000),
      albTrk('btn', 5, 'Và Em Sẽ Luôn Là Người Tôi Yêu Nhất', 'Vũ. ft. khang', 252000, 'MxjZP9CicCk', 150000),
      albTrk('btn', 6, 'Những Chuyến Bay', 'Vũ.', 230000, 'ybLN3gkhCG8', 125000),
      albTrk('btn', 7, 'Mây Khóc Vì Điều Gì', 'Vũ.', 228000, 'dvpPA8xBP-E', 120000),
      albTrk('btn', 8, 'Những Lời Hứa Bỏ Quên', 'Vũ. x Dear Jane', 242000, 'h6RONxjPBf4', 210000),
      albTrk('btn', 9, 'Không Yêu Em Thì Yêu Ai?', 'Vũ. ft. Low G', 246000, 'AFU551BNCJM', 145000),
      albTrk('btn', 10, 'Bình Yên', 'Vũ. ft. Binz', 240000, 'PkgYe-QMXIo', 170000)
    ]
  },

  // 14. Chillies - Qua Khung Cửa Sổ
  {
    release_id: 'album_qua_khung_cua_so',
    release_title: 'Qua Khung Cửa Sổ',
    artist_name: 'Chillies',
    release_type: 'album',
    release_date: '2021-05-05',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/f1/2b/89/f12b89ae-8b94-b62a-7f5f-675cc4bbd1fb/190296692123.jpg/600x600bb.jpg',
    dominant_color_hex: '#0284c7',
    category: 'indie',
    total_tracks: 10,
    swmusic_tracks_count: 10,
    total_duration_ms: 2389000,
    total_album_plays: 380000,
    max_track_plays: 240000,
    top_track_title: 'Mascara',
    hit_concentration_ratio_pct: 63.2,
    concentration_tier: 'Tập trung cao',
    tracks: [
      albTrk('qkcs', 1, 'Bao Nhiêu', 'Chillies', 230000, 'QZHJi2NKcag', 150000),
      albTrk('qkcs', 2, 'Em Đừng Khóc', 'Chillies', 248000, 'zZWICdCVKXo', 160000),
      albTrk('qkcs', 3, 'Giá Như', 'Chillies', 238000, 'TDLGo7nQmEA', 165000),
      albTrk('qkcs', 4, 'Ms. May', 'Chillies ft. Magazine', 242000, 'mMO4zVXUYBs', 145000),
      albTrk('qkcs', 5, 'Vùng Ký Ức', 'Chillies', 245000, 'T0sHaz4H9MQ', 190000),
      albTrk('qkcs', 6, 'Mộng Du', 'Chillies', 232000, 'zBnZEZtc-Bk', 130000),
      albTrk('qkcs', 7, 'Qua Khung Cửa Sổ', 'Chillies', 252000, 'ajhCoiKn11c', 170000),
      albTrk('qkcs', 8, 'Một Cái Tên', 'Chillies ft. Orange', 226000, 'QQXjaRVh4tQ', 140000),
      albTrk('qkcs', 9, 'Mascara', 'Chillies', 234000, 'ntEoGvhoVac', 240000),
      albTrk('qkcs', 10, 'Đường Chân Trời', 'Chillies', 240000, 'HTSqRkVpL9E', 135000)
    ]
  },

  // 15. GREY D - Dự Báo Thời Tiết Hôm Nay Mưa
  {
    release_id: 'album_du_bao_thoi_tiet',
    release_title: 'Dự Báo Thời Tiết Hôm Nay Mưa',
    artist_name: 'GREY D',
    release_type: 'ep',
    release_date: '2022-11-22',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/b9/cc/ae/b9ccae0b-aa3d-88fc-b928-50c7c3672697/22UM1IM32723.rgb.jpg/600x600bb.jpg',
    dominant_color_hex: '#64748b',
    category: 'vpop',
    total_tracks: 3,
    swmusic_tracks_count: 3,
    total_duration_ms: 706000,
    total_album_plays: 290000,
    max_track_plays: 180000,
    top_track_title: 'vaicaunoicokhiennguoithaydoi',
    hit_concentration_ratio_pct: 62.1,
    concentration_tier: 'Tập trung cao',
    tracks: [
      albTrk('greyd', 1, 'tỉnh thức sau giấc ngủ đông', 'GREY D', 235000, '3Foh5paZVV8', 140000),
      albTrk('greyd', 2, 'dự báo thời tiết hôm nay mưa', 'GREY D', 243000, 'i7ZyZHIY2Jw', 160000),
      albTrk('greyd', 3, 'vaicaunoicokhiennguoithaydoi', 'GREY D ft. tlinh', 228000, '2iidlwQ-NfU', 180000)
    ]
  },

  // 16. Taylor Swift - 1989 (Taylor's Version)
  {
    release_id: 'album_1989_tv',
    release_title: "1989 (Taylor's Version)",
    artist_name: 'Taylor Swift',
    release_type: 'album',
    release_date: '2023-10-27',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/11/a6/80/11a680e6-2e48-08fa-5e87-3f18e838d31f/23UM1IM11868.rgb.jpg/600x600bb.jpg',
    dominant_color_hex: '#38bdf8',
    category: 'international',
    total_tracks: 21,
    swmusic_tracks_count: 21,
    total_duration_ms: 4700000,
    total_album_plays: 1950000,
    max_track_plays: 850000,
    top_track_title: 'Blank Space',
    hit_concentration_ratio_pct: 43.6,
    concentration_tier: 'Tập trung trung bình',
    tracks: [
      albTrk('1989', 1, 'Welcome to New York (TV)', 'Taylor Swift', 212000, 'FsGdznlfE2U', 420000),
      albTrk('1989', 2, 'Blank Space (TV)', 'Taylor Swift', 231000, 'gir8BEqAutk', 850000),
      albTrk('1989', 3, 'Style (TV)', 'Taylor Swift', 231000, '2JgvVfOfoWI', 620000),
      albTrk('1989', 4, 'Out of the Woods (TV)', 'Taylor Swift', 235000, 'gp1MR2WAAXY', 480000),
      albTrk('1989', 5, 'All You Had to Do Was Stay (TV)', 'Taylor Swift', 193000, '_Usd5X5XJXM', 390000),
      albTrk('1989', 6, 'Shake It Off (TV)', 'Taylor Swift', 242000, 'mvVBuG4IOW4', 790000),
      albTrk('1989', 7, 'I Wish You Would (TV)', 'Taylor Swift', 207000, '89aQIli8aVU', 360000),
      albTrk('1989', 8, 'Bad Blood (TV)', 'Taylor Swift', 211000, 'lUvBk4owRNU', 520000),
      albTrk('1989', 9, 'Wildest Dreams (TV)', 'Taylor Swift', 220000, 'CUr_UwUUXzU', 610000),
      albTrk('1989', 10, 'How You Get the Girl (TV)', 'Taylor Swift', 247000, 'rnwD7veCoFQ', 370000),
      albTrk('1989', 11, 'This Love (TV)', 'Taylor Swift', 250000, 'mvxQYPR4lmU', 430000),
      albTrk('1989', 12, 'I Know Places (TV)', 'Taylor Swift', 195000, '0jTGzm-6cYE', 380000),
      albTrk('1989', 13, 'Clean (TV)', 'Taylor Swift', 270000, 'GL-HyvAjbFw', 450000),
      albTrk('1989', 14, 'Wonderland (TV)', 'Taylor Swift', 245000, 'JhICcmiIE80', 360000),
      albTrk('1989', 15, 'You Are in Love (TV)', 'Taylor Swift', 267000, 'M7ySK0keirY', 350000),
      albTrk('1989', 16, 'New Romantics (TV)', 'Taylor Swift', 230000, '3-BcH7KowGE', 480000),
      albTrk('1989', 17, '"Slut!" (TV)', 'Taylor Swift', 180000, 'qrxsceexTBw', 540000),
      albTrk('1989', 18, "Say Don't Go (TV)", 'Taylor Swift', 279000, 'C-z-IckrQK8', 510000),
      albTrk('1989', 19, "Now That We Don't Talk (TV)", 'Taylor Swift', 146000, 'yF4ulRTCn44', 490000),
      albTrk('1989', 20, 'Suburban Legends (TV)', 'Taylor Swift', 171000, 'ZGBPKYbzSXs', 410000),
      albTrk('1989', 21, 'Is It Over Now? (TV)', 'Taylor Swift', 229000, 'tNxUxm3-658', 680000)
    ]
  },

  // 17. Sabrina Carpenter - Short n' Sweet
  {
    release_id: 'album_short_n_sweet',
    release_title: "Short n' Sweet",
    artist_name: 'Sabrina Carpenter',
    release_type: 'album',
    release_date: '2024-08-23',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/a1/1c/ca/a11ccab6-7d4c-e041-d028-998bcebeb709/24UMGIM61704.rgb.jpg/600x600bb.jpg',
    dominant_color_hex: '#0284c7',
    category: 'international',
    total_tracks: 12,
    swmusic_tracks_count: 12,
    total_duration_ms: 2185000,
    total_album_plays: 1420000,
    max_track_plays: 750000,
    top_track_title: 'Espresso',
    hit_concentration_ratio_pct: 52.8,
    concentration_tier: 'Tập trung trung bình',
    tracks: [
      albTrk('shortsweet', 1, 'Taste', 'Sabrina Carpenter', 157000, 'z9Q9OzL_wI8', 620000),
      albTrk('shortsweet', 2, 'Please Please Please', 'Sabrina Carpenter', 186000, 'cF1Na4AIecM', 580000),
      albTrk('shortsweet', 3, 'Good Graces', 'Sabrina Carpenter', 185000, 'alYCYZvB3yo', 390000),
      albTrk('shortsweet', 4, 'Sharpest Tool', 'Sabrina Carpenter', 218000, 'TuOwCuECUvM', 340000),
      albTrk('shortsweet', 5, 'Coincidence', 'Sabrina Carpenter', 164000, 'jbJhdc2zLz0', 370000),
      albTrk('shortsweet', 6, 'Bed Chem', 'Sabrina Carpenter', 171000, 'x8VkB8ap_FQ', 460000),
      albTrk('shortsweet', 7, 'Espresso', 'Sabrina Carpenter', 175000, 'eVli-tstM5E', 750000),
      albTrk('shortsweet', 8, 'Dumb & Poetic', 'Sabrina Carpenter', 133000, 'moMdJBDCblE', 290000),
      albTrk('shortsweet', 9, 'Slim Pickins', 'Sabrina Carpenter', 152000, 'TmP-d1KQqQo', 310000),
      albTrk('shortsweet', 10, 'Juno', 'Sabrina Carpenter', 223000, '1aMCVgRKcP4', 380000),
      albTrk('shortsweet', 11, 'Lie to Girls', 'Sabrina Carpenter', 202000, 'xYQT5qx1ROE', 280000),
      albTrk('shortsweet', 12, "Don't Smile", 'Sabrina Carpenter', 206000, 'Ju9X2HMMid4', 320000)
    ]
  },

  // 18. Billie Eilish - HIT ME HARD AND SOFT
  {
    release_id: 'album_hit_me_hard_and_soft',
    release_title: 'HIT ME HARD AND SOFT',
    artist_name: 'Billie Eilish',
    release_type: 'album',
    release_date: '2024-05-17',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/92/9f/69/929f69f1-9977-3a44-d674-11f70c852d1b/24UMGIM36186.rgb.jpg/600x600bb.jpg',
    dominant_color_hex: '#1e3a8a',
    category: 'international',
    total_tracks: 10,
    swmusic_tracks_count: 10,
    total_duration_ms: 2605000,
    total_album_plays: 1380000,
    max_track_plays: 680000,
    top_track_title: 'BIRDS OF A FEATHER',
    hit_concentration_ratio_pct: 49.3,
    concentration_tier: 'Tập trung trung bình',
    tracks: [
      albTrk('billie', 1, 'SKINNY', 'Billie Eilish', 219000, 'g6YSdMnCOCU', 380000),
      albTrk('billie', 2, 'LUNCH', 'Billie Eilish', 179000, 'MB3VkzPdgLA', 540000),
      albTrk('billie', 3, 'CHIHIRO', 'Billie Eilish', 303000, 'e_AZJzYe7CU', 490000),
      albTrk('billie', 4, 'BIRDS OF A FEATHER', 'Billie Eilish', 196000, 'V9PVRfjEBTI', 680000),
      albTrk('billie', 5, 'WILDFLOWER', 'Billie Eilish', 261000, 'l08Zw-RY__Q', 460000),
      albTrk('billie', 6, 'THE GREATEST', 'Billie Eilish', 293000, 'WkdQhfDRBKs', 390000),
      albTrk('billie', 7, 'L’AMOUR DE MA VIE', 'Billie Eilish', 333000, 'am5FI9DkO80', 420000),
      albTrk('billie', 8, 'THE DINER', 'Billie Eilish', 186000, 'gDVw1l6QDOg', 330000),
      albTrk('billie', 9, 'BITTERSUITE', 'Billie Eilish', 298000, 'LmVw3u3SxoA', 310000),
      albTrk('billie', 10, 'BLUE', 'Billie Eilish', 343000, '_IjWFq1c5M4', 410000)
    ]
  },

  // 19. Bruno Mars - 24K Magic
  {
    release_id: 'album_24k_magic',
    release_title: '24K Magic',
    artist_name: 'Bruno Mars',
    release_type: 'album',
    release_date: '2016-11-18',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/e3/47/a0/e347a0cc-87ce-5d05-d560-176c7d48f66e/075679904119.jpg/600x600bb.jpg',
    dominant_color_hex: '#ca8a04',
    category: 'international',
    total_tracks: 9,
    swmusic_tracks_count: 9,
    total_duration_ms: 2013000,
    total_album_plays: 1100000,
    max_track_plays: 680000,
    top_track_title: "That's What I Like",
    hit_concentration_ratio_pct: 61.8,
    concentration_tier: 'Tập trung cao',
    tracks: [
      albTrk('24kmagic', 1, '24K Magic', 'Bruno Mars', 226000, 'UqyT8IEBkvY', 540000),
      albTrk('24kmagic', 2, 'Chunky', 'Bruno Mars', 186000, 'oacaq_1TkMU', 360000),
      albTrk('24kmagic', 3, 'Perm', 'Bruno Mars', 210000, 'ftXmvnL0ZOc', 320000),
      albTrk('24kmagic', 4, "That's What I Like", 'Bruno Mars', 206000, 'PMivT7MJ41M', 680000),
      albTrk('24kmagic', 5, 'Versace on the Floor', 'Bruno Mars', 261000, '3JbmE3jjCSk', 490000),
      albTrk('24kmagic', 6, 'Straight Up & Down', 'Bruno Mars', 198000, 'oDx-65i78BE', 290000),
      albTrk('24kmagic', 7, 'Calling All My Lovelies', 'Bruno Mars', 250000, 'QV5fwAiStzo', 270000),
      albTrk('24kmagic', 8, 'Finesse', 'Bruno Mars', 190000, 'MRSaiAREnwI', 450000),
      albTrk('24kmagic', 9, 'Too Good to Say Goodbye', 'Bruno Mars', 281000, 'SviE5fHCV0c', 310000)
    ]
  },

  // 20. Dua Lipa - Future Nostalgia
  {
    release_id: 'album_future_nostalgia',
    release_title: 'Future Nostalgia',
    artist_name: 'Dua Lipa',
    release_type: 'album',
    release_date: '2020-03-27',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/6c/11/d6/6c11d681-aa3a-d59e-4c2e-f77e181026ab/190295092665.jpg/600x600bb.jpg',
    dominant_color_hex: '#ec4899',
    category: 'international',
    total_tracks: 11,
    swmusic_tracks_count: 11,
    total_duration_ms: 2244000,
    total_album_plays: 1280000,
    max_track_plays: 640000,
    top_track_title: 'Levitating',
    hit_concentration_ratio_pct: 50.0,
    concentration_tier: 'Tập trung trung bình',
    tracks: [
      albTrk('futurenostalgia', 1, 'Future Nostalgia', 'Dua Lipa', 184000, '8EJ-vZyBzOQ', 390000),
      albTrk('futurenostalgia', 2, "Don't Start Now", 'Dua Lipa', 183000, 'oygrmJFKYZY', 520000),
      albTrk('futurenostalgia', 3, 'Cool', 'Dua Lipa', 209000, 'uY8tAKDVxK8', 310000),
      albTrk('futurenostalgia', 4, 'Physical', 'Dua Lipa', 193000, 'SRdlnO9gMIY', 480000),
      albTrk('futurenostalgia', 5, 'Levitating', 'Dua Lipa', 203000, 'TUVcZfQe-Kw', 640000),
      albTrk('futurenostalgia', 6, 'Pretty Please', 'Dua Lipa', 194000, 'ylzhMn6MlVc', 330000),
      albTrk('futurenostalgia', 7, 'Hallucinate', 'Dua Lipa', 208000, 'qcZ7e9EOQTY', 370000),
      albTrk('futurenostalgia', 8, 'Love Again', 'Dua Lipa', 258000, 'BC19kwABFwc', 450000),
      albTrk('futurenostalgia', 9, 'Break My Heart', 'Dua Lipa', 221000, 'jgh8owCuX78', 490000),
      albTrk('futurenostalgia', 10, 'Good in Bed', 'Dua Lipa', 218000, 'bJKr_XQIALk', 290000),
      albTrk('futurenostalgia', 11, 'Boys Will Be Boys', 'Dua Lipa', 166000, 'k0QWX2M7W7M', 280000)
    ]
  },

  // 21. ROSÉ - rosie
  {
    release_id: 'album_rosie',
    release_title: 'rosie',
    artist_name: 'ROSÉ',
    release_type: 'album',
    release_date: '2024-12-06',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/2d/14/66/2d14661b-345b-d0f3-4e86-56ef626e68aa/075679629203.jpg/600x600bb.jpg',
    dominant_color_hex: '#f43f5e',
    category: 'kpop',
    total_tracks: 8,
    swmusic_tracks_count: 8,
    total_duration_ms: 1489000,
    total_album_plays: 980000,
    max_track_plays: 980000,
    top_track_title: 'APT.',
    hit_concentration_ratio_pct: 100.0,
    concentration_tier: 'Tập trung rất cao',
    tracks: [
      albTrk('rosie', 1, 'number one girl', 'ROSÉ', 219000, 'pZ1NdE69VTs', 420000),
      albTrk('rosie', 2, '3am', 'ROSÉ', 185000, 'zrU3vvTuhRo', 310000),
      albTrk('rosie', 3, 'two years', 'ROSÉ', 192000, 'lktucPDH5IY', 290000),
      albTrk('rosie', 4, 'toxic till the end', 'ROSÉ', 159000, 'eA0lHNZ1KCA', 350000),
      albTrk('rosie', 5, 'drinks or coffee', 'ROSÉ', 188000, 'PFDO5OZO61Y', 280000),
      albTrk('rosie', 6, 'APT.', 'ROSÉ & Bruno Mars', 169000, 'ekr2nIex040', 980000),
      albTrk('rosie', 7, 'gameboy', 'ROSÉ', 166000, 'JwKOLJl5oRM', 260000),
      albTrk('rosie', 8, 'stay a little longer', 'ROSÉ', 247000, 'vHvOYQ0hbBA', 320000),
      albTrk('rosie', 9, 'not the same', 'ROSÉ', 196000, 'IKqVcaVrMGs', 270000),
      albTrk('rosie', 10, 'call it the end', 'ROSÉ', 141000, 'nOo3a2tT1LQ', 250000),
      albTrk('rosie', 11, 'too bad for us', 'ROSÉ', 236000, 'FQmgNCStzQM', 285000),
      albTrk('rosie', 12, 'dance all night', 'ROSÉ', 181000, 'h7HP9aiIFfc', 290000)
    ]
  },

  // 22. NewJeans - Get Up
  {
    release_id: 'album_get_up_newjeans',
    release_title: 'Get Up',
    artist_name: 'NewJeans',
    release_type: 'ep',
    release_date: '2023-07-21',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/d3/4b/7e/d34b7e1e-af3b-43b6-2949-7a8c652a1bc9/196922462726_Cover.jpg/600x600bb.jpg',
    dominant_color_hex: '#60a5fa',
    category: 'kpop',
    total_tracks: 6,
    swmusic_tracks_count: 6,
    total_duration_ms: 730000,
    total_album_plays: 1450000,
    max_track_plays: 520000,
    top_track_title: 'Super Shy',
    hit_concentration_ratio_pct: 35.9,
    concentration_tier: 'Phân bổ đều',
    tracks: [
      albTrk('newjeans', 1, 'New Jeans', 'NewJeans', 108000, 'Dg_sagtPGSE', 410000),
      albTrk('newjeans', 2, 'Super Shy', 'NewJeans', 154000, 'ArmDp-zijuc', 520000),
      albTrk('newjeans', 3, 'ETA', 'NewJeans', 151000, 'jOTfBlKSQYY', 480000),
      albTrk('newjeans', 4, 'Cool With You', 'NewJeans', 147000, 'kKsivrgoyDw', 460000),
      albTrk('newjeans', 5, 'Get Up', 'NewJeans', 36000, '6CDELCElBtE', 350000),
      albTrk('newjeans', 6, 'ASAP', 'NewJeans', 134000, 'dJdqn5v4Dkw', 390000)
    ]
  },

  // 23. BLACKPINK - BORN PINK
  {
    release_id: 'album_born_pink',
    release_title: 'BORN PINK',
    artist_name: 'BLACKPINK',
    release_type: 'album',
    release_date: '2022-09-16',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music122/v4/3b/ae/06/3bae0630-b358-1675-45bf-404087ac2624/BLACKPINK_BORN_PINK.jpg/600x600bb.jpg',
    dominant_color_hex: '#f472b6',
    category: 'kpop',
    total_tracks: 8,
    swmusic_tracks_count: 8,
    total_duration_ms: 1470000,
    total_album_plays: 1680000,
    max_track_plays: 680000,
    top_track_title: 'Pink Venom',
    hit_concentration_ratio_pct: 40.5,
    concentration_tier: 'Tập trung trung bình',
    tracks: [
      albTrk('blackpink', 1, 'Pink Venom', 'BLACKPINK', 186000, 'gQlMMD8auMs', 680000),
      albTrk('blackpink', 2, 'Shut Down', 'BLACKPINK', 175000, 'POe9SOEKotk', 590000),
      albTrk('blackpink', 3, 'Typa Girl', 'BLACKPINK', 179000, 'UhxW9Njqqu0', 420000),
      albTrk('blackpink', 4, 'Yeah Yeah Yeah', 'BLACKPINK', 178000, 'wQTjv-Xo1gY', 380000),
      albTrk('blackpink', 5, 'Hard to Love', 'BLACKPINK', 162000, '7Hr3p1BHC_E', 360000),
      albTrk('blackpink', 6, 'The Happiest Girl', 'BLACKPINK', 222000, 'kVXazE8wR1Q', 340000),
      albTrk('blackpink', 7, 'Tally', 'BLACKPINK', 184000, 'VQo4hyWfBQ4', 350000),
      albTrk('blackpink', 8, 'Ready For Love', 'BLACKPINK', 184000, '-Wduzor_Y1Q', 410000)
    ]
  },

  // 24. Jung Kook - GOLDEN
  {
    release_id: 'album_golden_jungkook',
    release_title: 'GOLDEN',
    artist_name: 'Jung Kook',
    release_type: 'album',
    release_date: '2023-11-03',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music126/v4/f2/54/08/f254081d-c7e2-6cd6-f7c5-dedb56fd95bd/196922710582_Cover.jpg/600x600bb.jpg',
    dominant_color_hex: '#eab308',
    category: 'kpop',
    total_tracks: 11,
    swmusic_tracks_count: 11,
    total_duration_ms: 1916000,
    total_album_plays: 1180000,
    max_track_plays: 740000,
    top_track_title: 'Seven',
    hit_concentration_ratio_pct: 62.7,
    concentration_tier: 'Tập trung cao',
    tracks: [
      albTrk('jungkook', 1, '3D', 'Jung Kook ft. Jack Harlow', 201000, 'lXqNiVJJ2s8', 490000),
      albTrk('jungkook', 2, 'Closer to You', 'Jung Kook ft. Major Lazer', 171000, 'SZzbWTXSGB8', 320000),
      albTrk('jungkook', 3, 'Seven', 'Jung Kook ft. Latto', 184000, 'QU9c0053UAU', 740000),
      albTrk('jungkook', 4, 'Standing Next to You', 'Jung Kook', 206000, 'UNo0TG9LwwI', 520000),
      albTrk('jungkook', 5, 'Yes or No', 'Jung Kook', 148000, 'uOFIcm-L0po', 380000),
      albTrk('jungkook', 6, "Please Don't Change", 'Jung Kook ft. DJ Snake', 147000, 'Shz9iLeE6i4', 350000),
      albTrk('jungkook', 7, 'Hate You', 'Jung Kook', 154000, 'tAcKfnf0zv4', 410000),
      albTrk('jungkook', 8, 'Somebody', 'Jung Kook', 168000, 'ONxOGXC_YNk', 330000),
      albTrk('jungkook', 9, 'Too Sad to Dance', 'Jung Kook', 175000, 'uQ9A0xF7lAM', 360000),
      albTrk('jungkook', 10, 'Shot Glass of Tears', 'Jung Kook', 167000, 'vpnQilFlc_4', 340000),
      albTrk('jungkook', 11, 'Seven (Clean Ver.)', 'Jung Kook ft. Latto', 184000, '1QYBiNRu1ok', 450000)
    ]
  },

  // 25. Phùng Khánh Linh - Giữa Một Vạn Người (Mở Rộng)
  {
    release_id: 'album_giua_mot_van_nguoi',
    release_title: 'Giữa Một Vạn Người (Mở Rộng)',
    artist_name: 'Phùng Khánh Linh',
    release_type: 'album',
    release_date: '2026-08-11',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/b9/b6/c8/b9b6c8c8-5456-8040-fde4-d40fa36dae4f/cover.jpg/600x600bb.jpg',
    dominant_color_hex: '#be123c',
    category: 'vpop',
    total_tracks: 17,
    swmusic_tracks_count: 17,
    total_duration_ms: 3910000,
    total_album_plays: 3315000,
    max_track_plays: 420000,
    top_track_title: 'ANH LÀ THẰNG TỒI',
    hit_concentration_ratio_pct: 12.7,
    concentration_tier: 'Phân bổ đều',
    tracks: [
      albTrk('gmvg', 1, 'GRIEF IS THE PRICE YOU PAY FOR LOVE', 'Phùng Khánh Linh', 170000, 'qzZ7abgRmk4', 185000),
      albTrk('gmvg', 2, 'HIỆN THỰC PHŨ PHÀNG', 'Phùng Khánh Linh', 210000, 'nuz3bXKbRXY', 210000),
      albTrk('gmvg', 3, 'CỜ NGƯỜI', 'Phùng Khánh Linh', 234000, 'gZ3oDcF9njE', 240000),
      albTrk('gmvg', 4, 'ANH LÀ THẰNG TỒI', 'Phùng Khánh Linh', 206000, 'sxQCA_k_PcM', 420000),
      albTrk('gmvg', 5, 'LINH CẢM', 'Phùng Khánh Linh', 256000, 'XmOf78r-VO8', 175000),
      albTrk('gmvg', 6, 'ÁM ẢNH VỀ ANH', 'Phùng Khánh Linh', 186000, 'WgYFdIOw2fs', 165000),
      albTrk('gmvg', 7, 'ƯỚC ANH TAN NÁT CON TIM', 'Phùng Khánh Linh', 234000, 'LcAUEaVt5UY', 260000),
      albTrk('gmvg', 8, 'ĐIỀU EM KHÔNG MUỐN', 'Phùng Khánh Linh', 231000, 'AK7zL-6L_Vo', 155000),
      albTrk('gmvg', 9, 'HÃY NÓI ANH SAI RỒI', 'Phùng Khánh Linh', 194000, 'BkF5tAg2lYs', 160000),
      albTrk('gmvg', 10, 'KHÓC BLÓCK', 'Phùng Khánh Linh', 183000, 'O_hXg9JPo7o', 190000),
      albTrk('gmvg', 11, 'TÂM SỰ VỚI ĐÊM MỘT MÌNH', 'Phùng Khánh Linh', 183000, 'mYWpxOYsjeo', 145000),
      albTrk('gmvg', 12, 'EM ĐAU', 'Phùng Khánh Linh ft. Thành Luke', 307000, 'tCFjvCKe13s', 235000),
      albTrk('gmvg', 13, 'GIẢ VỜ', 'Phùng Khánh Linh', 254000, 'w1kNjd9aW5s', 215000),
      albTrk('gmvg', 14, 'PHẢI LÒNG CÔ ĐƠN', 'Phùng Khánh Linh', 212000, 'utPLvI1u9BI', 195000),
      albTrk('gmvg', 15, 'HẸN GẶP LẠI ANH Ở MỘT KHUNG TRỜI KHÁC', 'Phùng Khánh Linh', 257000, 'A9dkA3rikeA', 205000),
      albTrk('gmvg', 16, 'HOÀNG HÔN LẶNG THINH (BEFORE SUNRISE INTERLUDE)', 'Phùng Khánh Linh', 141000, '3i88Q6FrTnU', 140000),
      albTrk('gmvg', 17, 'CÓ LẼ ANH KHÔNG YÊU TÔI', 'Phùng Khánh Linh', 452000, 'GnhsEPgyOZs', 220000)
    ]
  },

  // 26. Trúc Nhân - Tân Mùi
  {
    release_id: 'album_tan_mui',
    release_title: 'Tân Mùi',
    artist_name: 'Trúc Nhân',
    release_type: 'album',
    release_date: '2026-10-31',
    cover_url: 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/4b/82/30/4b82303f-4c45-c9d2-6c33-24d44b22f016/26UM1IM39251.rgb.jpg/600x600bb.jpg',
    dominant_color_hex: '#d97706',
    category: 'vpop',
    total_tracks: 15,
    swmusic_tracks_count: 15,
    total_duration_ms: 2543000,
    total_album_plays: 2890000,
    max_track_plays: 390000,
    top_track_title: 'Vì Anh Quá Đẹp Trai',
    hit_concentration_ratio_pct: 13.5,
    concentration_tier: 'Phân bổ đều',
    tracks: [
      albTrk('tanmui', 1, 'Tâm Sự 1: Vết Thương Nào Cũng Lành', 'Trúc Nhân', 10000, 'RtQOfJ9OBgo', 95000),
      albTrk('tanmui', 2, 'Ngày Lành Tháng Tốt', 'Trúc Nhân', 284000, 'yQhwD-DbxyU', 240000),
      albTrk('tanmui', 3, 'Vì Anh Quá Đẹp Trai', 'Trúc Nhân ft. Wren Evans', 199000, 'cnMX-Z3UkZ4', 390000),
      albTrk('tanmui', 4, 'Cao Bồi Và Con Mồi', 'Trúc Nhân', 261000, 'gz51FqIN7GU', 210000),
      albTrk('tanmui', 5, 'Tâm Sự 2: Sàn Đấu Võ', 'Trúc Nhân', 17000, 'fQvjafI2WYE', 88000),
      albTrk('tanmui', 6, 'Đi Đêm Có Ngày Gặp Em', 'Trúc Nhân', 239000, 'W1WhjBokOrs', 270000),
      albTrk('tanmui', 7, 'Tâm Sự 3: Tình Chênh Phô', 'Trúc Nhân', 44000, 'fyxiWGTQfHo', 92000),
      albTrk('tanmui', 8, 'Đồng Tình Luyến Tiếc', 'Trúc Nhân', 194000, 'ZrqUglenHzw', 260000),
      albTrk('tanmui', 9, 'Chia Tay Quá Đã', 'Trúc Nhân', 211000, 'naywCWRQQXE', 225000),
      albTrk('tanmui', 10, 'Tâm Sự 4: "Anh Đã Cỡ Nào"', 'Trúc Nhân ft. Hồng Đào', 53000, 'uAi2bkSo7t0', 145000),
      albTrk('tanmui', 11, 'Về Đi Em', 'Trúc Nhân ft. Rhymastic', 282000, '-Ww_TxYfeLA', 310000),
      albTrk('tanmui', 12, 'Còn Đếm Là Còn Thương', 'Trúc Nhân', 219000, '0ZqaAjNG-pc', 230000),
      albTrk('tanmui', 13, 'Tâm Sự 5: Đôi Bờ', 'Trúc Nhân', 42000, '127YYo-akq4', 90000),
      albTrk('tanmui', 14, 'Chuyện Tình Tứ Cứ Từ Từ Tính', 'Trúc Nhân ft. MIN', 215000, 'FCvLCGkkhnk', 340000),
      albTrk('tanmui', 15, 'Bí Kíp Sinh Tồn Cho Trái Tim Tan Vỡ', 'Trúc Nhân', 272000, 'BDMUE1nftJc', 255000)
    ]
  }
];

export const CURATED_ALBUMS: AlbumDetailData[] = RAW_CURATED_ALBUMS.map(normalizeCuratedAlbum);

export function getCuratedAlbumById(id: string): AlbumDetailData | null {
  return CURATED_ALBUMS.find((a) => a.release_id === id) ?? null;
}

export function getDailyFeaturedAlbums(allAlbums: AlbumDetailData[], count = 4): AlbumDetailData[] {
  if (allAlbums.length <= count) return allAlbums;

  const vnDateStr = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

  let hash = 0;
  for (let i = 0; i < vnDateStr.length; i++) {
    hash = ((hash << 5) - hash) + vnDateStr.charCodeAt(i);
    hash |= 0;
  }
  const seed = Math.abs(hash);

  const offset = seed % allAlbums.length;
  const rotated = [...allAlbums.slice(offset), ...allAlbums.slice(0, offset)];
  return rotated.slice(0, count);
}

export function albumYouTubeQueue(tracks: AlbumTrackItem[]): YouTubeVideo[] {
  return tracks.flatMap((track) => {
    const id = track.provider_track_id;
    if (track.provider !== 'youtube' || !id || !youtubeWatchUrl(id)) return [];
    return [{id, title: track.title, artist: track.artist}];
  });
}

export function albumTracksToPlayable(tracks: AlbumTrackItem[], fallbackCoverUrl?: string): Track[] {
  const result: Track[] = [];
  for (const item of tracks) {
    if (!item.provider || !item.provider_track_id) continue;
    if (item.provider === 'youtube') continue;
    if (!item.source_page_url || !item.stream_url || !item.license_type || !item.license_url) continue;

    result.push({
      id: item.provider === 'jamendo' ? `jamendo:${item.provider_track_id}` : item.provider_track_id,
      provider: item.provider,
      title: item.title,
      artist: item.artist,
      duration_ms: item.duration_ms,
      source_url: item.source_page_url,
      stream_url: item.stream_url,
      license_type: item.license_type ?? undefined,
      license_url: item.license_url ?? undefined,
      attribution_text: item.attribution_text ?? undefined,
      analytics_allowed: item.analytics_allowed === true,
      artwork_url: fallbackCoverUrl ?? null,
      streamable: true
    });
  }
  return result;
}

export function albumTracksToAllPlayable(tracks: AlbumTrackItem[], fallbackCoverUrl?: string): Track[] {
  const result: Track[] = [];
  for (const item of tracks) {
    if (!item.provider || !item.provider_track_id) continue;
    if (item.provider === 'youtube') {
      if (!youtubeWatchUrl(item.provider_track_id)) continue;
      result.push({
        id: `yt-${item.provider_track_id}`,
        provider: 'youtube',
        youtube_id: item.provider_track_id,
        title: item.title,
        artist: item.artist,
        duration_ms: item.duration_ms,
        source_url: `https://www.youtube.com/watch?v=${item.provider_track_id}`,
        streamable: false,
        artwork_url: fallbackCoverUrl ?? null,
        license_type: 'Standard YouTube License',
        attribution_text: item.attribution_text ?? `${item.artist} Official`,
        analytics_allowed: false
      });
      continue;
    }
    if (!item.source_page_url || !item.stream_url || !item.license_type || !item.license_url) continue;
    result.push({
      id: item.provider === 'jamendo' ? `jamendo:${item.provider_track_id}` : item.provider_track_id,
      provider: item.provider,
      title: item.title,
      artist: item.artist,
      duration_ms: item.duration_ms,
      source_url: item.source_page_url,
      stream_url: item.stream_url,
      license_type: item.license_type ?? undefined,
      license_url: item.license_url ?? undefined,
      attribution_text: item.attribution_text ?? undefined,
      analytics_allowed: item.analytics_allowed === true,
      artwork_url: fallbackCoverUrl ?? null,
      streamable: true
    });
  }
  return result;
}
