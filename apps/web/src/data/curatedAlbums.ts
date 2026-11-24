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

export const CURATED_ALBUMS: AlbumDetailData[] = [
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
      albTrk('citopia', 10, 'em tạm di vắng khi anh thức giấc (day dreamer)', 'Phùng Khánh Linh', 273000, 'iaWH4eDtRxU', 19200)
    ]
  },

  // 2. The Weeknd - After Hours
  {
    release_id: 'album_after_hours',
    release_title: 'After Hours',
    artist_name: 'The Weeknd',
    release_type: 'album',
    release_date: '2020-03-20',
    cover_url: 'https://upload.wikimedia.org/wikipedia/en/c/c1/The_Weeknd_-_After_Hours.png',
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
      albTrk('after_hours', 1, 'Alone Again', 'The Weeknd', 250000, 'd2b7Lq8v7iU', 180000),
      albTrk('after_hours', 2, 'Too Late', 'The Weeknd', 239000, '1_hP-vK6p94', 210000),
      albTrk('after_hours', 3, 'Hardest to Love', 'The Weeknd', 211000, 'qFmJ12B5-1M', 190000),
      albTrk('after_hours', 4, 'Scared to Live', 'The Weeknd', 191000, 'X6Q2m8-J9G0', 175000),
      albTrk('after_hours', 5, 'Snowchild', 'The Weeknd', 247000, 'N38p5y6sD98', 160000),
      albTrk('after_hours', 6, 'Escape from LA', 'The Weeknd', 355000, 'r32uM6O5nFk', 150000),
      albTrk('after_hours', 7, 'Heartless', 'The Weeknd', 200000, '1DpH-icPPl0', 380000),
      albTrk('after_hours', 8, 'Faith', 'The Weeknd', 283000, 'YpT_xWp6R68', 220000),
      albTrk('after_hours', 9, 'Blinding Lights', 'The Weeknd', 200000, '4NRXx6U8ABQ', 890000),
      albTrk('after_hours', 10, 'In Your Eyes', 'The Weeknd', 237000, 'dqRZDebPIGs', 340000),
      albTrk('after_hours', 11, 'Save Your Tears', 'The Weeknd', 215000, 'XXYlFuWEuKI', 420000),
      albTrk('after_hours', 12, 'Repeat After Me (Interlude)', 'The Weeknd', 195000, 'u3YJcO8_tqU', 110000),
      albTrk('after_hours', 13, 'After Hours', 'The Weeknd', 361000, 'ygTZZpVHNys', 310000),
      albTrk('after_hours', 14, 'Until I Bleed Out', 'The Weeknd', 190000, 'L17LgC3q4kI', 95000)
    ]
  },

  // 3. Doja Cat - Planet Her
  {
    release_id: 'album_planet_her',
    release_title: 'Planet Her',
    artist_name: 'Doja Cat',
    release_type: 'album',
    release_date: '2021-06-25',
    cover_url: 'https://i.ytimg.com/vi/yxW5yuzVi8w/hqdefault.jpg',
    dominant_color_hex: '#a855f7',
    category: 'international',
    total_tracks: 14,
    swmusic_tracks_count: 14,
    total_duration_ms: 2686000,
    total_album_plays: 820000,
    max_track_plays: 490000,
    top_track_title: 'Woman',
    hit_concentration_ratio_pct: 59.8,
    concentration_tier: 'Tập trung cao',
    tracks: [
      albTrk('planet_her', 1, 'Woman', 'Doja Cat', 172000, 'yxW5yuzVi8w', 490000),
      albTrk('planet_her', 2, 'Naked', 'Doja Cat', 223000, '5s6kO8d0-0Q', 280000),
      albTrk('planet_her', 3, 'Payday', 'Doja Cat ft. Young Thug', 212000, 'o3z8j6S35yU', 250000),
      albTrk('planet_her', 4, 'Get Into It (Yuh)', 'Doja Cat', 138000, '9Ko-nEYJcn8', 390000),
      albTrk('planet_her', 5, 'Need to Know', 'Doja Cat', 210000, 'dI3xkL7qUAc', 580000),
      albTrk('planet_her', 6, "I Don't Do Drugs", 'Doja Cat ft. Ariana Grande', 188000, 'aL9jT2E7FEE', 360000),
      albTrk('planet_her', 7, 'Love to Dream', 'Doja Cat', 216000, 'G9J_w7W0Wnk', 240000),
      albTrk('planet_her', 8, 'You Right', 'Doja Cat & The Weeknd', 186000, 'dnWswQxY07A', 470000),
      albTrk('planet_her', 9, 'Been Like This', 'Doja Cat', 177000, 'vC0V48bT97A', 210000),
      albTrk('planet_her', 10, 'Options', 'Doja Cat ft. JID', 159000, '0tO8tMvE9yU', 230000),
      albTrk('planet_her', 11, "Ain't Shit", 'Doja Cat', 174000, 'nI3zYy_i5yE', 350000),
      albTrk('planet_her', 12, 'Imagine', 'Doja Cat', 148000, 'p9aG65K9j1c', 190000),
      albTrk('planet_her', 13, 'Alone', 'Doja Cat', 228000, 'W6t_aL18tEE', 180000),
      albTrk('planet_her', 14, 'Kiss Me More', 'Doja Cat ft. SZA', 208000, '0EVVKs6DQLo', 430000)
    ]
  },

  // 4. Wren Evans - LoiChoi: The Cassette
  {
    release_id: 'album_loichoi',
    release_title: 'LoiChoi: The Cassette',
    artist_name: 'Wren Evans',
    release_type: 'album',
    release_date: '2023-12-15',
    cover_url: 'https://i.ytimg.com/vi/zepHPnUDROE/hqdefault.jpg',
    dominant_color_hex: '#f59e0b',
    category: 'vpop',
    total_tracks: 11,
    swmusic_tracks_count: 11,
    total_duration_ms: 1943000,
    total_album_plays: 340000,
    max_track_plays: 280000,
    top_track_title: 'Từng Quen',
    hit_concentration_ratio_pct: 82.3,
    concentration_tier: 'Tập trung rất cao',
    tracks: [
      albTrk('loichoi', 1, 'Phóng Đổ Tim Em', 'Wren Evans', 165000, '2qL78b0xX0E', 180000),
      albTrk('loichoi', 2, 'Call Me', 'Wren Evans', 200000, 'WRCoRYtiDDQ', 150000),
      albTrk('loichoi', 3, 'Cầu Vĩnh Tuy', 'Wren Evans', 198000, 'B7k8d_uC31o', 140000),
      albTrk('loichoi', 4, 'Tò Te Tí', 'Wren Evans', 164000, 'Y3H14vB3lP4', 210000),
      albTrk('loichoi', 5, 'Bé Ơi Từ Từ', 'Wren Evans', 182000, 'Tz0a7v6x_90', 160000),
      albTrk('loichoi', 6, 'Lối Chơi (Interlude)', 'Wren Evans', 95000, 'aL8J1k0s9eY', 90000),
      albTrk('loichoi', 7, 'Quyền Anh', 'Wren Evans', 180000, 'd1U8p6wK4kU', 130000),
      albTrk('loichoi', 8, 'Đò Khôn', 'Wren Evans', 178000, 'm7K9e_wL2uI', 125000),
      albTrk('loichoi', 9, 'Việt Kiều', 'Wren Evans', 192000, 'W3_Q0t1yK_w', 170000),
      albTrk('loichoi', 10, 'ĐĐĐ', 'Wren Evans', 170000, 's9L1k0eU4k8', 135000),
      albTrk('loichoi', 11, 'Từng Quen', 'Wren Evans', 176000, 'zepHPnUDROE', 280000)
    ]
  },

  // 5. Hoàng Dũng - Yên
  {
    release_id: 'album_yen',
    release_title: 'Yên',
    artist_name: 'Hoàng Dũng',
    release_type: 'ep',
    release_date: '2022-08-24',
    cover_url: 'https://i.ytimg.com/vi/I-Y4kN5LXy8/hqdefault.jpg',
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
      albTrk('yen', 1, 'Yên (Intro)', 'Hoàng Dũng', 86000, 'hM6K9L0t8o4', 90000),
      albTrk('yen', 2, 'Ném Câu Yêu Vào Không Trung', 'Hoàng Dũng', 254000, 'B3kL09wE8iU', 130000),
      albTrk('yen', 3, 'Đôi Mươi', 'Hoàng Dũng', 245000, 'sJ4K18tE9jU', 170000),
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
    cover_url: 'https://i.ytimg.com/vi/Zzn9-ATB9aU/hqdefault.jpg',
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
      albTrk('album25', 2, 'Thói Quen', 'Hoàng Dũng', 235000, 'u7kL90wE5jU', 135000),
      albTrk('album25', 3, 'Chia Tay', 'Hoàng Dũng', 228000, 'cK98vL0tE1o', 140000),
      albTrk('album25', 4, 'Vì Một Câu Nói', 'Hoàng Dũng', 240000, 's8kL10wE7iY', 175000),
      albTrk('album25', 5, 'Ngủ Đi Để Thấy Nhau Còn Hồn Nhiên', 'Hoàng Dũng', 250000, 'b3kL8w0T1eY', 150000),
      albTrk('album25', 6, 'Bụi', 'Hoàng Dũng', 215000, 'm7kL8p9wE0I', 120000),
      albTrk('album25', 7, 'Nửa Thập Kỷ', 'Hoàng Dũng', 248000, 'r4kL9w0T2iU', 190000),
      albTrk('album25', 8, 'Bữa Tiệc Của Những Giác Quan', 'Hoàng Dũng', 238000, 'w9kL01eT4iU', 130000),
      albTrk('album25', 9, 'Về Nhà', 'Hoàng Dũng', 265000, 'eL81p9wT0oU', 160000)
    ]
  },

  // 7. Phùng Khánh Linh - Yesteryear
  {
    release_id: 'album_yesteryear',
    release_title: 'Yesteryear',
    artist_name: 'Phùng Khánh Linh',
    release_type: 'album',
    release_date: '2020-11-13',
    cover_url: 'https://upload.wikimedia.org/wikipedia/vi/a/a6/Ph%C3%B9ng_Kh%C3%A1nh_Linh_-_Yesteryear.png',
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
      albTrk('yesteryear', 1, 'yêu hết tấm thân này (in the mood for love)', 'Phùng Khánh Linh ft. Josh Frigo', 215000, 'sLjtE_aDkA8', 65000),
      albTrk('yesteryear', 2, 'chỉ còn lại hai ta (dance in the city)', 'Phùng Khánh Linh', 220000, 'm6kL9p0wE1I', 58000),
      albTrk('yesteryear', 3, 'chỉ buồn hôm nay (one blue day)', 'Phùng Khánh Linh', 231000, 'f8ch9CR3JWA', 95000),
      albTrk('yesteryear', 4, 'lá thư #100 (letter #100)', 'Phùng Khánh Linh', 240000, 'e7kL09wE2oY', 62000),
      albTrk('yesteryear', 5, 'mpg', 'Phùng Khánh Linh', 210000, 'w8kL19eT3iU', 71000),
      albTrk('yesteryear', 6, 'đừng thả thính (don\'t flirt)', 'Phùng Khánh Linh', 208000, 'b4kL89wT0eY', 54000),
      albTrk('yesteryear', 7, 'anh đã không rõ ràng với em (love confusion)', 'Phùng Khánh Linh ft. MYRNE', 225000, 'u9kL02eT1jU', 69000),
      albTrk('yesteryear', 8, 'sao anh không hiểu? (why can\'t you?)', 'Phùng Khánh Linh', 215000, 'r3kL91wT5iU', 57000),
      albTrk('yesteryear', 9, 'thế giới không anh (world without you)', 'Phùng Khánh Linh', 225000, 'c8kL03wE6oI', 63000),
      albTrk('yesteryear', 10, 'cô gái nhân ái (he said she said)', 'Phùng Khánh Linh', 212000, '3Vf-0XCGJdo', 75000),
      albTrk('yesteryear', 11, 'hoa tiêu dao (fading flower)', 'Phùng Khánh Linh', 228000, 'k5kL90eT4iY', 51000),
      albTrk('yesteryear', 12, 'gói tình em rồi về (packed my things and leave)', 'Phùng Khánh Linh', 238000, 'y6kL01wT9eU', 82000),
      albTrk('yesteryear', 13, 'em của ngày hôm qua (yesterme)', 'Phùng Khánh Linh', 195000, 't7kL12wE8jU', 88000)
    ]
  },

  // 8. Sơn Tùng M-TP - m-tp M-TP
  {
    release_id: 'album_mtp_m_tp',
    release_title: 'm-tp M-TP',
    artist_name: 'Sơn Tùng M-TP',
    release_type: 'album',
    release_date: '2017-04-01',
    cover_url: 'https://upload.wikimedia.org/wikipedia/en/6/6d/Son_Tung_M-TP_%E2%80%93_M-tp_M-TP_album_cover.png',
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
      albTrk('mtp', 1, 'Cơn Mưa Ngang Qua', 'Sơn Tùng M-TP', 230000, '3xM1kL0C3xY', 410000),
      albTrk('mtp', 2, 'Anh Sai Rồi', 'Sơn Tùng M-TP', 255000, '47kL0wT19eY', 280000),
      albTrk('mtp', 3, 'Nắng Ấm Xa Dần', 'Sơn Tùng M-TP', 235000, 'x8g8Z-dF8e0', 360000),
      albTrk('mtp', 4, 'Em Của Ngày Hôm Qua', 'Sơn Tùng M-TP', 232000, 'wX_8q_sM06c', 520000),
      albTrk('mtp', 5, 'Chắc Ai Đó Sẽ Về', 'Sơn Tùng M-TP', 262000, '8H_d3Uu6M5E', 490000),
      albTrk('mtp', 6, 'Không Phải Dạng Vừa Đâu', 'Sơn Tùng M-TP', 247000, 'zW46f9J9Gis', 390000),
      albTrk('mtp', 7, 'Thái Bình Mồ Hôi Rơi', 'Sơn Tùng M-TP', 294000, 'b6kL80wE3jU', 320000),
      albTrk('mtp', 8, 'Khuôn Mặt Đáng Thương', 'Sơn Tùng M-TP', 248000, 'u8kL19wT5eY', 270000),
      albTrk('mtp', 9, 'Tiến Lên Việt Nam Ơi', 'Sơn Tùng M-TP', 215000, 'r2kL90eT7iU', 210000),
      albTrk('mtp', 10, 'Ấn Nút Nhớ... Thả Giấc Mơ', 'Sơn Tùng M-TP', 220000, 'y7kL01wE2oI', 250000),
      albTrk('mtp', 11, 'Âm Thầm Bên Em', 'Sơn Tùng M-TP', 290000, '30KI5SuECuc', 480000),
      albTrk('mtp', 12, 'Buông Đôi Tay Nhau Ra', 'Sơn Tùng M-TP', 228000, 'LCyo565N_54', 430000),
      albTrk('mtp', 13, 'Như Ngày Hôm Qua', 'Sơn Tùng M-TP', 222000, 'c9kL01wE8oI', 260000),
      albTrk('mtp', 14, 'Remember Me (SlimV Remix)', 'Sơn Tùng M-TP ft. SlimV', 202000, 'k4kL89wE1iY', 230000),
      albTrk('mtp', 15, 'Một Năm Mới Bình An', 'Sơn Tùng M-TP', 240000, 't6kL13wT0jU', 240000),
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
    cover_url: 'https://i.ytimg.com/vi/zoEtcR5EW08/hqdefault.jpg',
    dominant_color_hex: '#14b8a6',
    category: 'vpop',
    total_tracks: 2,
    swmusic_tracks_count: 2,
    total_duration_ms: 500000,
    total_album_plays: 890000,
    max_track_plays: 620000,
    top_track_title: 'Chúng Ta Của Tương Lai',
    hit_concentration_ratio_pct: 69.7,
    concentration_tier: 'Tập trung cao',
    tracks: [
      albTrk('ctctl', 1, 'Chúng Ta Của Tương Lai', 'Sơn Tùng M-TP', 250000, 'zoEtcR5EW08', 620000),
      albTrk('ctctl', 2, 'Chúng Ta Của Tương Lai (Instrumental)', 'Sơn Tùng M-TP', 250000, 'h8kL01wE9jU', 180000)
    ]
  },

  // 10. HIEUTHUHAI - Ai Cũng Phải Bắt Đầu Từ Đâu Đó
  {
    release_id: 'album_ai_cung_phai_bat_dau_tu_dau_do',
    release_title: 'Ai Cũng Phải Bắt Đầu Từ Đâu Đó',
    artist_name: 'HIEUTHUHAI',
    release_type: 'album',
    release_date: '2023-10-16',
    cover_url: 'https://i.ytimg.com/vi/i0nd3NPJ4MI/hqdefault.jpg',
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
      albTrk('hieuthuhai', 1, 'Ai Cũng Phải Bắt Đầu Từ Đâu Đó', 'HIEUTHUHAI', 195000, 'e9kL01wE2oU', 180000),
      albTrk('hieuthuhai', 2, 'Giờ Thì Ai Cười', 'HIEUTHUHAI', 188000, 'b3kL89wT1jY', 190000),
      albTrk('hieuthuhai', 3, 'Không Phải Gu', 'HIEUTHUHAI ft. B Ray, Tage', 190000, 'k6kL81eT2iU', 195000),
      albTrk('hieuthuhai', 4, 'Siêu Sao', 'HIEUTHUHAI', 176000, 'c4kL03wE8jU', 170000),
      albTrk('hieuthuhai', 5, 'Đi Họp Lớp', 'HIEUTHUHAI', 185000, 't9kL14wT0oY', 140000),
      albTrk('hieuthuhai', 6, 'Không Thể Say', 'HIEUTHUHAI', 214000, 'i0nd3NPJ4MI', 350000),
      albTrk('hieuthuhai', 7, 'Exit Sign', 'HIEUTHUHAI ft. marzuz', 205000, '1OJQdxT6WHE', 310000),
      albTrk('hieuthuhai', 8, 'Visa Interlude', 'HIEUTHUHAI', 105000, 'u7kL10wE4iU', 160000),
      albTrk('hieuthuhai', 9, 'Sắp Nổi Tiếng', 'HIEUTHUHAI', 174000, 'y5kL02wE9eU', 135000),
      albTrk('hieuthuhai', 10, 'KPI', 'HIEUTHUHAI', 182000, 'm8kL93wT1jI', 165000),
      albTrk('hieuthuhai', 11, 'Everything Will Be Okay', 'HIEUTHUHAI', 195000, 'TTwlhJzXHo4', 260000),
      albTrk('hieuthuhai', 12, 'Cho Em An Toàn', 'HIEUTHUHAI', 192000, 'r8kL92wT6eI', 150000),
      albTrk('hieuthuhai', 13, 'NOLOVENOLIFE', 'HIEUTHUHAI', 198000, 'h7kL04wE3oU', 175000)
    ]
  },

  // 11. MONO - 22
  {
    release_id: 'album_22_mono',
    release_title: '22',
    artist_name: 'MONO',
    release_type: 'album',
    release_date: '2022-08-18',
    cover_url: 'https://i.ytimg.com/vi/okz5RIZRT0U/hqdefault.jpg',
    dominant_color_hex: '#8b5cf6',
    category: 'vpop',
    total_tracks: 11,
    swmusic_tracks_count: 11,
    total_duration_ms: 2269000,
    total_album_plays: 680000,
    max_track_plays: 490000,
    top_track_title: 'Waiting For You',
    hit_concentration_ratio_pct: 72.1,
    concentration_tier: 'Tập trung cao',
    tracks: [
      albTrk('mono22', 1, 'Intro', 'MONO', 85000, 'b9kL01wE2oI', 95000),
      albTrk('mono22', 2, 'Buông', 'MONO', 215000, 'r7kL10eT6iY', 170000),
      albTrk('mono22', 3, 'Em Là', 'MONO', 195000, 'bpOwZ68fcQE', 280000),
      albTrk('mono22', 4, 'Kill Me', 'MONO', 202000, 'c8kL92wE8eU', 145000),
      albTrk('mono22', 5, 'Quên Anh Đi', 'MONO', 218000, '1uNfV3n1234', 210000),
      albTrk('mono22', 6, 'MONOlogue', 'MONO', 70000, 'u3kL89wT4jU', 85000),
      albTrk('mono22', 7, 'Anh Không Thể', 'MONO', 212000, 'y6kL81wE3oY', 165000),
      albTrk('mono22', 8, 'Do You', 'MONO', 198000, 't4kL03wT0oI', 150000),
      albTrk('mono22', 9, 'Cô nương Ahhhh~', 'MONO', 196000, 'm5kL02wT5eI', 155000),
      albTrk('mono22', 10, 'Waiting For You', 'MONO', 265000, 'okz5RIZRT0U', 490000),
      albTrk('mono22', 11, 'L.I.E', 'MONO', 205000, 'k9kL14eT1jU', 180000)
    ]
  },

  // 12. Vũ. - Một Vạn Năm
  {
    release_id: 'album_mot_van_nam',
    release_title: 'Một Vạn Năm',
    artist_name: 'Vũ.',
    release_type: 'album',
    release_date: '2022-09-08',
    cover_url: 'https://i.ytimg.com/vi/ixdSsW5n2rI/hqdefault.jpg',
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
      albTrk('mvn', 1, 'Cô Ta', 'Vũ.', 255000, 'b4kL89wT2jY', 170000),
      albTrk('mvn', 2, 'Nhường Lại Em', 'Vũ. ft. Phúc Du', 248000, 'u9kL10eT5iU', 145000),
      albTrk('mvn', 3, 'Chậm Lại', 'Vũ.', 245000, 'e8kL01wE3oU', 140000),
      albTrk('mvn', 4, 'Cuộc Đối Thoại Không Hồi Kết', 'Vũ. ft. Mạc Mai Sương', 260000, 't5kL14eT0jY', 135000),
      albTrk('mvn', 5, 'Chợt Nhìn Nhau', 'Vũ.', 240000, 'r3kL92wE7eI', 125000),
      albTrk('mvn', 6, 'Bước Qua Nhau', 'Vũ.', 257000, 'ixdSsW5n2rI', 260000),
      albTrk('mvn', 7, 'Bước Qua Mùa Cô Đơn', 'Vũ.', 278000, 'n6Pnzi6r9NU', 210000),
      albTrk('mvn', 8, 'Sau Chia Tay Ta Còn Gì?', 'Vũ.', 250000, 'c7kL03wT9oU', 150000),
      albTrk('mvn', 9, 'Anh Nhớ Ra', 'Vũ. ft. Trang', 235000, 'k8kL81wE2oI', 145000)
    ]
  },

  // 13. Vũ. - Bảo Tàng Của Nuối Tiếc
  {
    release_id: 'album_bao_tang_cua_nuoi_tiec',
    release_title: 'Bảo Tàng Của Nuối Tiếc',
    artist_name: 'Vũ.',
    release_type: 'album',
    release_date: '2024-09-27',
    cover_url: 'https://i.ytimg.com/vi/h6RONxjPBf4/hqdefault.jpg',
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
      albTrk('btn', 1, 'Nếu Những Tiếc Nuối', 'Vũ.', 248000, 'b5kL89wE1jU', 160000),
      albTrk('btn', 2, 'Mùa Mưa Ấy', 'Vũ.', 244000, 'c9kL03wE7eU', 130000),
      albTrk('btn', 3, 'Ngồi Chờ Trong Vấn Vương', 'Vũ. ft. Mỹ Anh', 235000, 'r4kL92eT5oI', 140000),
      albTrk('btn', 4, 'Dành Hết Xuân Thì Để Chờ Nhau', 'Vũ. ft. Hà Anh Tuấn', 256000, 'u8kL10wT3iY', 185000),
      albTrk('btn', 5, 'Và Em Sẽ Luôn Là Người Tôi Yêu Nhất', 'Vũ. ft. khang', 252000, 'k7kL81eT0jU', 150000),
      albTrk('btn', 6, 'Những Chuyến Bay', 'Vũ.', 230000, 't6kL14wT9oI', 125000),
      albTrk('btn', 7, 'Mây Khóc Vì Điều Gì', 'Vũ.', 228000, 'm9kL93wT4eI', 120000),
      albTrk('btn', 8, 'Những Lời Hứa Bỏ Quên', 'Vũ. x Dear Jane', 242000, 'h6RONxjPBf4', 210000),
      albTrk('btn', 9, 'Không Yêu Em Thì Yêu Ai?', 'Vũ. ft. Low G', 246000, 'h4kL04eT6oU', 145000),
      albTrk('btn', 10, 'Bình Yên', 'Vũ. ft. Binz', 240000, 'y3kL02wE2oY', 170000)
    ]
  },

  // 14. Chillies - Qua Khung Cửa Sổ
  {
    release_id: 'album_qua_khung_cua_so',
    release_title: 'Qua Khung Cửa Sổ',
    artist_name: 'Chillies',
    release_type: 'album',
    release_date: '2021-05-05',
    cover_url: 'https://i.ytimg.com/vi/ntEoGvhoVac/hqdefault.jpg',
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
      albTrk('qkcs', 1, 'Bao Nhiêu', 'Chillies', 230000, 'e7kL01wE4oI', 150000),
      albTrk('qkcs', 2, 'Em Đừng Khóc', 'Chillies', 248000, 'm4kL93wT8eI', 160000),
      albTrk('qkcs', 3, 'Giá Như', 'Chillies', 238000, 'u4kL10wT6jU', 165000),
      albTrk('qkcs', 4, 'Ms. May', 'Chillies ft. Magazine', 242000, 'y7kL02wE6oY', 145000),
      albTrk('qkcs', 5, 'Vùng Ký Ức', 'Chillies', 245000, 'T0sHaz4H9MQ', 190000),
      albTrk('qkcs', 6, 'Mộng Du', 'Chillies', 232000, 'k3kL81eT4jU', 130000),
      albTrk('qkcs', 7, 'Qua Khung Cửa Sổ', 'Chillies', 252000, 'r9kL92eT8iY', 170000),
      albTrk('qkcs', 8, 'Một Cái Tên', 'Chillies ft. Orange', 226000, 't8kL14wT2oI', 140000),
      albTrk('qkcs', 9, 'Mascara', 'Chillies', 234000, 'ntEoGvhoVac', 240000),
      albTrk('qkcs', 10, 'Đường Chân Trời', 'Chillies', 240000, 'c5kL03wE0eU', 135000)
    ]
  },

  // 15. GREY D - Dự Báo Thời Tiết Hôm Nay Mưa
  {
    release_id: 'album_du_bao_thoi_tiet',
    release_title: 'Dự Báo Thời Tiết Hôm Nay Mưa',
    artist_name: 'GREY D',
    release_type: 'single',
    release_date: '2022-11-22',
    cover_url: 'https://i.ytimg.com/vi/2iidlwQ-NfU/hqdefault.jpg',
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
      albTrk('greyd', 1, 'tỉnh thức sau giấc ngủ đông', 'GREY D', 235000, 'b8kL01wE3oU', 140000),
      albTrk('greyd', 2, 'dự báo thời tiết hôm nay mưa', 'GREY D', 243000, 'wvcSGGdnnII', 160000),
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
    cover_url: 'https://i.ytimg.com/vi/e-ORhEE9VVg/hqdefault.jpg',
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
      albTrk('1989', 1, 'Welcome to New York (TV)', 'Taylor Swift', 212000, 'e6kL01wE2oI', 420000),
      albTrk('1989', 2, 'Blank Space (TV)', 'Taylor Swift', 231000, 'e-ORhEE9VVg', 850000),
      albTrk('1989', 3, 'Style (TV)', 'Taylor Swift', 231000, '-CmadmM5cOk', 620000),
      albTrk('1989', 4, 'Out of the Woods (TV)', 'Taylor Swift', 235000, 'u5kL10wT4jU', 480000),
      albTrk('1989', 5, 'All You Had to Do Was Stay (TV)', 'Taylor Swift', 193000, 'r8kL92eT6iY', 390000),
      albTrk('1989', 6, 'Shake It Off (TV)', 'Taylor Swift', 242000, 'nfWlot6h_JM', 790000),
      albTrk('1989', 7, 'I Wish You Would (TV)', 'Taylor Swift', 207000, 'c4kL03wE8eU', 360000),
      albTrk('1989', 8, 'Bad Blood (TV)', 'Taylor Swift', 211000, 't9kL14wT0oI', 520000),
      albTrk('1989', 9, 'Wildest Dreams (TV)', 'Taylor Swift', 220000, 'k6kL81eT2jU', 610000),
      albTrk('1989', 10, 'How You Get the Girl (TV)', 'Taylor Swift', 247000, 'y5kL02wE4oY', 370000),
      albTrk('1989', 11, 'This Love (TV)', 'Taylor Swift', 250000, 'm8kL93wT6eI', 430000),
      albTrk('1989', 12, 'I Know Places (TV)', 'Taylor Swift', 195000, 'h3kL04eT8oU', 380000),
      albTrk('1989', 13, 'Clean (TV)', 'Taylor Swift', 270000, 'b7kL89wE0jY', 450000),
      albTrk('1989', 14, 'Wonderland (TV)', 'Taylor Swift', 245000, 'u2kL10eT2iU', 360000),
      albTrk('1989', 15, 'You Are in Love (TV)', 'Taylor Swift', 267000, 'r6kL92wE4eI', 350000),
      albTrk('1989', 16, 'New Romantics (TV)', 'Taylor Swift', 230000, 'c1kL03wT6oU', 480000),
      albTrk('1989', 17, '"Slut!" (TV)', 'Taylor Swift', 180000, 't5kL14eT8jY', 540000),
      albTrk('1989', 18, "Say Don't Go (TV)", 'Taylor Swift', 279000, 'k8kL81wE0oI', 510000),
      albTrk('1989', 19, "Now That We Don't Talk (TV)", 'Taylor Swift', 146000, 'y4kL02eT2jU', 490000),
      albTrk('1989', 20, 'Suburban Legends (TV)', 'Taylor Swift', 171000, 'm7kL93wE4oY', 410000),
      albTrk('1989', 21, 'Is It Over Now? (TV)', 'Taylor Swift', 229000, 'h1kL04wT6eI', 680000)
    ]
  },

  // 17. Sabrina Carpenter - Short n' Sweet
  {
    release_id: 'album_short_n_sweet',
    release_title: "Short n' Sweet",
    artist_name: 'Sabrina Carpenter',
    release_type: 'album',
    release_date: '2024-08-23',
    cover_url: 'https://i.ytimg.com/vi/eVli-tstM5E/hqdefault.jpg',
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
      albTrk('shortsweet', 1, 'Taste', 'Sabrina Carpenter', 157000, 'b8kL01wE2oI', 620000),
      albTrk('shortsweet', 2, 'Please Please Please', 'Sabrina Carpenter', 186000, 'cF1Na4AIecM', 580000),
      albTrk('shortsweet', 3, 'Good Graces', 'Sabrina Carpenter', 185000, 'u3kL89wT4jU', 390000),
      albTrk('shortsweet', 4, 'Sharpest Tool', 'Sabrina Carpenter', 218000, 'r7kL10eT6iY', 340000),
      albTrk('shortsweet', 5, 'Coincidence', 'Sabrina Carpenter', 164000, 'c8kL92wE8eU', 370000),
      albTrk('shortsweet', 6, 'Bed Chem', 'Sabrina Carpenter', 171000, 't4kL03wT0oI', 460000),
      albTrk('shortsweet', 7, 'Espresso', 'Sabrina Carpenter', 175000, 'eVli-tstM5E', 750000),
      albTrk('shortsweet', 8, 'Dumb & Poetic', 'Sabrina Carpenter', 133000, 'k9kL14eT1jU', 290000),
      albTrk('shortsweet', 9, 'Slim Pickins', 'Sabrina Carpenter', 152000, 'y6kL81wE3oY', 310000),
      albTrk('shortsweet', 10, 'Juno', 'Sabrina Carpenter', 223000, 'm5kL02wT5eI', 380000),
      albTrk('shortsweet', 11, 'Lie to Girls', 'Sabrina Carpenter', 202000, 'h2kL93wT7oU', 280000),
      albTrk('shortsweet', 12, "Don't Smile", 'Sabrina Carpenter', 206000, 'b6kL04eT9jY', 320000)
    ]
  },

  // 18. Billie Eilish - HIT ME HARD AND SOFT
  {
    release_id: 'album_hit_me_hard_and_soft',
    release_title: 'HIT ME HARD AND SOFT',
    artist_name: 'Billie Eilish',
    release_type: 'album',
    release_date: '2024-05-17',
    cover_url: 'https://i.ytimg.com/vi/V9PVRfjEBTI/hqdefault.jpg',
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
      albTrk('billie', 1, 'SKINNY', 'Billie Eilish', 219000, 'e8kL01wE3oU', 380000),
      albTrk('billie', 2, 'LUNCH', 'Billie Eilish', 179000, 'b4kL89wT2jY', 540000),
      albTrk('billie', 3, 'CHIHIRO', 'Billie Eilish', 303000, 'u9kL10eT5iU', 490000),
      albTrk('billie', 4, 'BIRDS OF A FEATHER', 'Billie Eilish', 196000, 'V9PVRfjEBTI', 680000),
      albTrk('billie', 5, 'WILDFLOWER', 'Billie Eilish', 261000, 'r3kL92wE7eI', 460000),
      albTrk('billie', 6, 'THE GREATEST', 'Billie Eilish', 293000, 'c7kL03wT9oU', 390000),
      albTrk('billie', 7, 'L’AMOUR DE MA VIE', 'Billie Eilish', 333000, 't5kL14eT0jY', 420000),
      albTrk('billie', 8, 'THE DINER', 'Billie Eilish', 186000, 'k8kL81wE2oI', 330000),
      albTrk('billie', 9, 'BITTERSUITE', 'Billie Eilish', 298000, 'y4kL02eT4jU', 310000),
      albTrk('billie', 10, 'BLUE', 'Billie Eilish', 343000, 'm7kL93wE6oY', 410000)
    ]
  },

  // 19. Bruno Mars - 24K Magic
  {
    release_id: 'album_24k_magic',
    release_title: '24K Magic',
    artist_name: 'Bruno Mars',
    release_type: 'album',
    release_date: '2016-11-18',
    cover_url: 'https://i.ytimg.com/vi/UqyT8IEBkvY/hqdefault.jpg',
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
      albTrk('24kmagic', 2, 'Chunky', 'Bruno Mars', 186000, 'b7kL89wE1jU', 360000),
      albTrk('24kmagic', 3, 'Perm', 'Bruno Mars', 210000, 'u4kL10wT3iY', 320000),
      albTrk('24kmagic', 4, "That's What I Like", 'Bruno Mars', 206000, 'PMivT7MJ41M', 680000),
      albTrk('24kmagic', 5, 'Versace on the Floor', 'Bruno Mars', 261000, 'd2kL92eT5oI', 490000),
      albTrk('24kmagic', 6, 'Straight Up & Down', 'Bruno Mars', 198000, 'c8kL03wE7eU', 290000),
      albTrk('24kmagic', 7, 'Calling All My Lovelies', 'Bruno Mars', 250000, 't6kL14wT9oI', 270000),
      albTrk('24kmagic', 8, 'Finesse', 'Bruno Mars', 190000, 'k5kL81eT0jU', 450000),
      albTrk('24kmagic', 9, 'Too Good to Say Goodbye', 'Bruno Mars', 281000, 'y2kL02wE2oY', 310000)
    ]
  },

  // 20. Dua Lipa - Future Nostalgia
  {
    release_id: 'album_future_nostalgia',
    release_title: 'Future Nostalgia',
    artist_name: 'Dua Lipa',
    release_type: 'album',
    release_date: '2020-03-27',
    cover_url: 'https://i.ytimg.com/vi/TUVcZfQe-Kw/hqdefault.jpg',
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
      albTrk('futurenostalgia', 1, 'Future Nostalgia', 'Dua Lipa', 184000, 'e6kL01wE3oI', 390000),
      albTrk('futurenostalgia', 2, "Don't Start Now", 'Dua Lipa', 183000, 'oygrmJFKYZY', 520000),
      albTrk('futurenostalgia', 3, 'Cool', 'Dua Lipa', 209000, 'u5kL10wT5jU', 310000),
      albTrk('futurenostalgia', 4, 'Physical', 'Dua Lipa', 193000, 'r8kL92eT7iY', 480000),
      albTrk('futurenostalgia', 5, 'Levitating', 'Dua Lipa', 203000, 'TUVcZfQe-Kw', 640000),
      albTrk('futurenostalgia', 6, 'Pretty Please', 'Dua Lipa', 194000, 'c4kL03wE9eU', 330000),
      albTrk('futurenostalgia', 7, 'Hallucinate', 'Dua Lipa', 208000, 't9kL14wT1oI', 370000),
      albTrk('futurenostalgia', 8, 'Love Again', 'Dua Lipa', 258000, 'k6kL81eT3jU', 450000),
      albTrk('futurenostalgia', 9, 'Break My Heart', 'Dua Lipa', 221000, 'y5kL02wE5oY', 490000),
      albTrk('futurenostalgia', 10, 'Good in Bed', 'Dua Lipa', 218000, 'm8kL93wT7eI', 290000),
      albTrk('futurenostalgia', 11, 'Boys Will Be Boys', 'Dua Lipa', 166000, 'h3kL04eT9oU', 280000)
    ]
  },

  // 21. ROSÉ - rosie
  {
    release_id: 'album_rosie',
    release_title: 'rosie',
    artist_name: 'ROSÉ',
    release_type: 'album',
    release_date: '2024-12-06',
    cover_url: 'https://i.ytimg.com/vi/ekr2nIex040/hqdefault.jpg',
    dominant_color_hex: '#f43f5e',
    category: 'kpop',
    total_tracks: 12,
    swmusic_tracks_count: 12,
    total_duration_ms: 2289000,
    total_album_plays: 980000,
    max_track_plays: 980000,
    top_track_title: 'APT.',
    hit_concentration_ratio_pct: 100.0,
    concentration_tier: 'Tập trung rất cao',
    tracks: [
      albTrk('rosie', 1, 'number one girl', 'ROSÉ', 219000, 'b8kL01wE2oI', 420000),
      albTrk('rosie', 2, '3am', 'ROSÉ', 185000, 'u3kL89wT4jU', 310000),
      albTrk('rosie', 3, 'two years', 'ROSÉ', 192000, 'r7kL10eT6iY', 290000),
      albTrk('rosie', 4, 'toxic till the end', 'ROSÉ', 159000, 'c8kL92wE8eU', 350000),
      albTrk('rosie', 5, 'drinks or coffee', 'ROSÉ', 188000, 't4kL03wT0oI', 280000),
      albTrk('rosie', 6, 'APT.', 'ROSÉ & Bruno Mars', 169000, 'ekr2nIex040', 980000),
      albTrk('rosie', 7, 'stay a little longer', 'ROSÉ', 204000, 'k9kL14eT1jU', 340000),
      albTrk('rosie', 8, 'not the same', 'ROSÉ', 196000, 'y6kL81wE3oY', 270000),
      albTrk('rosie', 9, 'love hangover', 'ROSÉ ft. Dominic Fike', 173000, 'm5kL02wT5eI', 330000),
      albTrk('rosie', 10, 'dance all night', 'ROSÉ', 181000, 'h2kL93wT7oU', 290000),
      albTrk('rosie', 11, 'too bad for us', 'ROSÉ', 212000, 'b6kL04eT9jY', 310000),
      albTrk('rosie', 12, 'dance till 30', 'ROSÉ', 200000, 'e1kL05wT1oI', 260000)
    ]
  },

  // 22. NewJeans - Get Up
  {
    release_id: 'album_get_up_newjeans',
    release_title: 'Get Up',
    artist_name: 'NewJeans',
    release_type: 'ep',
    release_date: '2023-07-21',
    cover_url: 'https://i.ytimg.com/vi/ArmDp-zijuc/hqdefault.jpg',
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
      albTrk('newjeans', 1, 'New Jeans', 'NewJeans', 108000, 'kceNyJ0sE48', 410000),
      albTrk('newjeans', 2, 'Super Shy', 'NewJeans', 154000, 'ArmDp-zijuc', 520000),
      albTrk('newjeans', 3, 'ETA', 'NewJeans', 151000, 'jOTfBlKSQYY', 480000),
      albTrk('newjeans', 4, 'Cool With You', 'NewJeans', 147000, 'zsYSSUmAW94', 460000),
      albTrk('newjeans', 5, 'Get Up', 'NewJeans', 36000, '9k7P3w1e2oI', 350000),
      albTrk('newjeans', 6, 'ASAP', 'NewJeans', 134000, 'dJld_J2s3iE', 390000)
    ]
  },

  // 23. BLACKPINK - BORN PINK
  {
    release_id: 'album_born_pink',
    release_title: 'BORN PINK',
    artist_name: 'BLACKPINK',
    release_type: 'album',
    release_date: '2022-09-16',
    cover_url: 'https://i.ytimg.com/vi/gQlMMD8auMs/hqdefault.jpg',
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
      albTrk('blackpink', 3, 'Typa Girl', 'BLACKPINK', 179000, 'eL81p9wT0oU', 420000),
      albTrk('blackpink', 4, 'Yeah Yeah Yeah', 'BLACKPINK', 178000, 's8kL10wE7iY', 380000),
      albTrk('blackpink', 5, 'Hard to Love', 'BLACKPINK', 162000, 'u7kL90wE5jU', 360000),
      albTrk('blackpink', 6, 'The Happiest Girl', 'BLACKPINK', 222000, 'b3kL8w0T1eY', 340000),
      albTrk('blackpink', 7, 'Tally', 'BLACKPINK', 184000, 'w9kL01eT4iU', 350000),
      albTrk('blackpink', 8, 'Ready For Love', 'BLACKPINK', 184000, '7WyReNCZu4k', 410000)
    ]
  },

  // 24. Jung Kook - GOLDEN
  {
    release_id: 'album_golden_jungkook',
    release_title: 'GOLDEN',
    artist_name: 'Jung Kook',
    release_type: 'album',
    release_date: '2023-11-03',
    cover_url: 'https://i.ytimg.com/vi/QU9c0053UAU/hqdefault.jpg',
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
      albTrk('jungkook', 1, '3D', 'Jung Kook ft. Jack Harlow', 201000, 'mH0_Xp9wE0I', 490000),
      albTrk('jungkook', 2, 'Closer to You', 'Jung Kook ft. Major Lazer', 171000, 'u4kL10wT3iY', 320000),
      albTrk('jungkook', 3, 'Seven', 'Jung Kook ft. Latto', 184000, 'QU9c0053UAU', 740000),
      albTrk('jungkook', 4, 'Standing Next to You', 'Jung Kook', 206000, 'UNo0TG9LwwI', 520000),
      albTrk('jungkook', 5, 'Yes or No', 'Jung Kook', 148000, 'r3kL92wE7eI', 380000),
      albTrk('jungkook', 6, "Please Don't Change", 'Jung Kook ft. DJ Snake', 147000, 'c7kL03wT9oU', 350000),
      albTrk('jungkook', 7, 'Hate You', 'Jung Kook', 154000, 't5kL14eT0jY', 410000),
      albTrk('jungkook', 8, 'Somebody', 'Jung Kook', 168000, 'k8kL81wE2oI', 330000),
      albTrk('jungkook', 9, 'Too Sad to Dance', 'Jung Kook', 175000, 'y4kL02eT4jU', 360000),
      albTrk('jungkook', 10, 'Shot Glass of Tears', 'Jung Kook', 167000, 'm7kL93wE6oY', 340000),
      albTrk('jungkook', 11, 'Seven (Clean Ver.)', 'Jung Kook ft. Latto', 184000, 'QU9c0053UAU', 450000)
    ]
  }
];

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
