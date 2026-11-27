// apps/web/src/data/curatedTracks.ts
import type { Track } from '@swmusic/contracts';

export type ShelfCategory = 'vpop' | 'chill' | 'energy' | 'international' | 'kpop';

export interface CuratedShelfData {
  id: string;
  title: string;
  subtitle?: string;
  category?: ShelfCategory;
  moodTags?: string[];
  tracks: Track[];
}

function ytTrack(
  id: string,
  youtube_id: string,
  title: string,
  artist: string,
  album: string,
  duration_ms: number,
  attribution_text?: string
): Track {
  return {
    id,
    provider: 'youtube',
    youtube_id,
    title,
    artist,
    album,
    duration_ms,
    source_url: `https://www.youtube.com/watch?v=${youtube_id}`,
    artwork_url: `https://i.ytimg.com/vi/${youtube_id}/hqdefault.jpg`,
    streamable: false,
    analytics_allowed: false,
    attribution_text: attribution_text ?? `${artist} Official`
  };
}

// 1. V-Pop Yêu Thích & Ballad Cảm Xúc
export const SPOTIFY_VPOP_HITS: CuratedShelfData = {
  id: 'vpop_ballad_favorites',
  title: 'V-Pop Yêu Thích',
  subtitle: 'Những bản ballad ngọt ngào và giai điệu cảm xúc nhất',
  category: 'vpop',
  moodTags: ['ballad', 'chill', 'vietnam'],
  tracks: [
    ytTrack('vpop_nang_tho', 'Zzn9-ATB9aU', 'Nàng Thơ', 'Hoàng Dũng', '25', 254000),
    ytTrack('vpop_doan_ket_moi', 'I-Y4kN5LXy8', 'Đoạn Kết Mới', 'Hoàng Dũng', 'Yên', 260000),
    ytTrack('vpop_yeu_duoi', 'hoiJK8s8OXU', 'Yếu Đuối', 'Hoàng Dũng', 'Musique de Salon', 312000),
    ytTrack('vpop_yeu_em_rat_nhieu', 'OK7cYGAwJ8c', 'Yêu Em Rất Nhiều', 'Hoàng Tôn', 'Yêu Em Rất Nhiều', 227000),
    ytTrack('vpop_chieu_hom_ay', '9z4ssapfYOA', 'Chiều Hôm Ấy', 'JayKii', 'Chiều Hôm Ấy', 278000),
    ytTrack('vpop_24h', 'IpniN1Wq68Y', '24H', 'LyLy ft. Magazine', '24H', 242000),
    ytTrack('vpop_loi_duong_mat', 'ql0e9SdngD8', 'Lời Đường Mật', 'LyLy ft. HIEUTHUHAI', 'Lời Đường Mật', 215000),
    ytTrack('vpop_nguoi_binh_thuong', 'X5KvHXWPYm4', 'Người Bình Thường', 'Vũ Cát Tường', 'Người Bình Thường', 218000),
    ytTrack('vpop_vet_mua', 'jAKQSm9PiSQ', 'Vết Mưa', 'Vũ Cát Tường', 'Giải Mã', 219000),
    ytTrack('vpop_ngay_dau_tien', 'AfNbehFKJ7o', 'Ngày Đầu Tiên', 'Đức Phúc', 'Ngày Đầu Tiên', 210000),
    ytTrack('vpop_hon_ca_yeu', 'YeiaMdi4uiw', 'Hơn Cả Yêu', 'Đức Phúc', 'Hơn Cả Yêu', 245000),
    ytTrack('vpop_em_khong_sai_chung_ta_sai', 'iwGuiSnr2Qc', 'Em Không Sai Chúng Ta Sai', 'ERIK', 'Em Không Sai Chúng Ta Sai', 290000),
    ytTrack('vpop_phia_sau_mot_co_gai', 'vCIc1g_4JWM', 'Phía Sau Một Cô Gái', 'Soobin Hoàng Sơn', 'Phía Sau Một Cô Gái', 270000),
    ytTrack('vpop_thang_nam', 'sG9JhIRuTkA', 'Tháng Năm', 'Soobin Hoàng Sơn', 'Tháng Năm', 210000),
    ytTrack('vpop_co_chang_trai_viet_len_cay', 'yxoOuDy8aUk', 'Có Chàng Trai Viết Lên Cây', 'Phan Mạnh Quỳnh', 'Mắt Biếc OST', 290000),
    ytTrack('vpop_nhat', 'M8U7PR6fQNA', 'Nhạt', 'Phan Mạnh Quỳnh', 'Nhạt', 255000)
  ]
};

// 2. Phùng Khánh Linh & City Pop
export const PHUNG_KHANH_LINH_SHELF: CuratedShelfData = {
  id: 'phung_khanh_linh_vpop',
  title: 'Phùng Khánh Linh & City Pop',
  subtitle: 'Những bản Pop, City Pop và Indie Việt cuốn hút',
  category: 'vpop',
  moodTags: ['citypop', 'chill', 'vietnam'],
  tracks: [
    ytTrack('pkl_anh_la_thang_toi', 'sxQCA_k_PcM', 'Anh Là Thằng Tồi', 'Phùng Khánh Linh', 'Giữa Một Vạn Người', 214000),
    ytTrack('pkl_hom_nay_toi_buon', 'HsMFcQlxwKs', 'Hôm Nay Tôi Buồn', 'Phùng Khánh Linh', 'Hôm Nay Tôi Buồn', 236000),
    ytTrack('pkl_quy_co_say_xin', '9RqYTF5M72c', 'quý cô say xỉn', 'Phùng Khánh Linh', 'CITOPIA', 228000),
    ytTrack('pkl_chi_buon_hom_nay', 'f8ch9CR3JWA', 'chỉ buồn hôm nay', 'Phùng Khánh Linh', 'Yesteryear', 231000),
    ytTrack('pkl_co_gai_nhan_ai', '3Vf-0XCGJdo', 'cô gái nhân ái', 'Phùng Khánh Linh', 'Yesteryear', 212000),
    ytTrack('pkl_can_gac_mua_he', 'lGutm8BT84Q', 'căn gác mùa hè', 'Phùng Khánh Linh', 'CITOPIA', 215000)
  ]
};

// 3. V-Pop Hot Trend & Gen Z
export const VPOP_HOT_TREND_SHELF: CuratedShelfData = {
  id: 'vpop_hot_trend',
  title: 'V-Pop Hot Hits & Gen Z',
  subtitle: 'Những bản hit thịnh hành và bùng nổ nhất tại Việt Nam',
  category: 'vpop',
  moodTags: ['energy', 'genz', 'trend', 'vietnam'],
  tracks: [
    ytTrack('vpop_anh_la_thang_toi', 'sxQCA_k_PcM', 'Anh Là Thằng Tồi', 'Phùng Khánh Linh', 'Giữa Một Vạn Người', 214000),
    ytTrack('vpop_neu_luc_do', 'fyMgBQioTLo', 'Nếu Lúc Đó', 'tlinh ft. 2pillz', 'Ái', 260000),
    ytTrack('vpop_chim_sau', 'Yw9Ra2UiVLw', 'Chìm Sâu', 'RPT MCK ft. Trung Trần', '99%', 165000),
    ytTrack('vpop_co_em', 'DcCISK3sCYg', 'Có Em', 'Madihu ft. Low G', 'Có Em', 220000),
    ytTrack('vpop_chung_ta_cua_tuong_lai', 'zoEtcR5EW08', 'Chúng Ta Của Tương Lai', 'Sơn Tùng M-TP', 'Chúng Ta Của Tương Lai', 250000),
    ytTrack('vpop_tung_quen', 'zepHPnUDROE', 'Từng Quen', 'Wren Evans', 'LoiChoi: The Cassette', 176000),
    ytTrack('vpop_noi_nay_co_anh', 'FN7ALfpGxiI', 'Nơi Này Có Anh', 'Sơn Tùng M-TP', 'm-tp M-TP', 260000),
    ytTrack('vpop_lac_troi', 'Llw9Q6akRo4', 'Lạc Trôi', 'Sơn Tùng M-TP', 'Lạc Trôi', 240000),
    ytTrack('vpop_muon_roi_ma_sao_con', 'xypzmu5mMPY', 'Muộn Rồi Mà Sao Còn', 'Sơn Tùng M-TP', 'Muộn Rồi Mà Sao Còn', 275000),
    ytTrack('vpop_co_chac_yeu_la_day', '6t-MjBazs3o', 'Có Chắc Yêu Là Đây', 'Sơn Tùng M-TP', 'Có Chắc Yêu Là Đây', 202000),
    ytTrack('vpop_hay_trao_cho_anh', 'knW7-x7Y7RE', 'Hãy Trao Cho Anh', 'Sơn Tùng M-TP ft. Snoop Dogg', 'Hãy Trao Cho Anh', 245000),
    ytTrack('vpop_am_tham_ben_em', '30KI5SuECuc', 'Âm Thầm Bên Em', 'Sơn Tùng M-TP', 'm-tp M-TP', 290000),
    ytTrack('vpop_chay_ngay_di', '32sYGCOYJUM', 'Chạy Ngay Đi', 'Sơn Tùng M-TP', 'Chạy Ngay Đi', 247000),
    ytTrack('vpop_thich_em_hoi_nhieu', 'faSVTByG0LQ', 'Thích Em Hơi Nhiều', 'Wren Evans', 'LoiChoi: The Cassette', 185000),
    ytTrack('vpop_call_me', 'WRCoRYtiDDQ', 'Call Me', 'Wren Evans', 'LoiChoi: The Cassette', 200000),
    ytTrack('vpop_khong_the_say', 'i0nd3NPJ4MI', 'Không Thể Say', 'HIEUTHUHAI', 'Ai Cũng Phải Bắt Đầu Từ Đâu Đó', 214000),
    ytTrack('vpop_ngu_mot_minh', '1OJQdxT6WHE', 'Ngủ Một Mình', 'HIEUTHUHAI ft. Negav', 'Ngủ Một Mình', 205000),
    ytTrack('vpop_ve_tinh', 'TTwlhJzXHo4', 'Vệ Tinh', 'HIEUTHUHAI ft. Hoàng Tôn', 'Vệ Tinh', 205000),
    ytTrack('vpop_waiting_for_you', 'okz5RIZRT0U', 'Waiting For You', 'MONO', '22', 265000),
    ytTrack('vpop_em_la', 'bpOwZ68fcQE', 'Em Là', 'MONO', '22', 195000),
    ytTrack('vpop_cat_doi_noi_sau', 'GpmOn4RyzZI', 'Cắt Đôi Nỗi Sầu', 'Tăng Duy Tân', 'Cắt Đôi Nỗi Sầu', 191000),
    ytTrack('vpop_ben_tren_tang_lau', 'LaxkmhiECfM', 'Bên Trên Tầng Lầu', 'Tăng Duy Tân', 'Bên Trên Tầng Lầu', 185000),
    ytTrack('vpop_vaicaunoicokhiennguoithaydoi', '2iidlwQ-NfU', 'vaicaunoicokhiennguoithaydoi', 'GREY D ft. tlinh', 'Dự Báo Thời Tiết Hôm Nay Mưa', 228000),
    ytTrack('vpop_dua_em_ve_nhaa', 'wvcSGGdnnII', 'đưa em về nhàa', 'GREY D ft. Chillies', 'Dự Báo Thời Tiết Hôm Nay Mưa', 243000)
  ]
};

// 4. Indie Việt & Chill Acoustic
export const INDIE_VIET_SHELF: CuratedShelfData = {
  id: 'indie_viet_chill',
  title: 'Indie Việt & Chill Acoustic',
  subtitle: 'Giai điệu mộc mạc, sâu lắng từ những nghệ sĩ độc lập',
  category: 'chill',
  moodTags: ['indie', 'acoustic', 'chill', 'vietnam'],
  tracks: [
    ytTrack('indie_mang_tien_ve_cho_me', 'UVbv-PJXm14', 'Mang Tiền Về Cho Mẹ', 'Đen ft. Nguyên Thảo', 'Mang Tiền Về Cho Mẹ', 245000),
    ytTrack('indie_tron_tim', 'Ws-QlpSltr8', 'Trốn Tìm', 'Đen ft. MTV', 'Trốn Tìm', 250000),
    ytTrack('indie_di_ve_nha', 'vTJdVE_gjI0', 'Đi Về Nhà', 'Đen x JustaTee', 'Đi Về Nhà', 210000),
    ytTrack('indie_bai_nay_chill_phet', 'ddaEtFOsFeM', 'Bài Này Chill Phết', 'Đen ft. MIN', 'Bài Này Chill Phết', 275000),
    ytTrack('indie_loi_nho', 'KKc_RMln5UY', 'Lối Nhỏ', 'Đen ft. Phương Anh Đào', 'Lối Nhỏ', 250000),
    ytTrack('indie_hai_trieu_nam', 'JtBHfg4zZxw', 'Hai Triệu Năm', 'Đen ft. Biên', 'Hai Triệu Năm', 215000),
    ytTrack('indie_nau_an_cho_em', 'ukHK1GVyr0I', 'Nấu Ăn Cho Em', 'Đen ft. PiaLinh', 'Nấu Ăn Cho Em', 270000),
    ytTrack('indie_la_lung', 'F5tS5m86bOI', 'Lạ Lùng', 'Vũ.', 'Lạ Lùng', 260000),
    ytTrack('indie_buoc_qua_nhau', 'ixdSsW5n2rI', 'Bước Qua Nhau', 'Vũ.', 'Một Vạn Năm', 257000),
    ytTrack('indie_buoc_qua_mua_co_don', 'n6Pnzi6r9NU', 'Bước Qua Mùa Cô Đơn', 'Vũ.', 'Một Vạn Năm', 278000),
    ytTrack('indie_dong_kiem_em', 'NLBTbCfR-Fg', 'Đông Kiếm Em', 'Vũ.', 'Đông Kiếm Em', 232000),
    ytTrack('indie_nhung_loi_hua_bo_quen', 'h6RONxjPBf4', 'Những Lời Hứa Bỏ Quên', 'Vũ. x Dear Jane', 'Bảo Tàng Của Nuối Tiếc', 242000),
    ytTrack('indie_mascara', 'ntEoGvhoVac', 'Mascara', 'Chillies', 'Qua Khung Cửa Sổ', 234000),
    ytTrack('indie_vung_ky_uc', 'T0sHaz4H9MQ', 'Vùng Ký Ức', 'Chillies', 'Qua Khung Cửa Sổ', 245000),
    ytTrack('indie_cu_chill_thoi', 'LZN4I3K8SC0', 'Cứ Chill Thôi', 'Chillies ft. Suni Hạ Linh', 'Cứ Chill Thôi', 220000),
    ytTrack('indie_mot_dem_say', 'Csuk1Wm5W0E', 'Một Đêm Say', 'Thịnh Suy', 'Một Đêm Say', 200000),
    ytTrack('indie_thac_mac', 'YTQ-n0SgdiY', 'Thắc Mắc', 'Thịnh Suy', 'Thắc Mắc', 205000),
    ytTrack('indie_thanh_xuan', 'GgQFO8dL5XQ', 'Thanh Xuân', 'Da LAB', 'Thanh Xuân', 225000),
    ytTrack('indie_gac_lai_au_lo', 'ECxVfrwwTp0', 'Gác Lại Âu Lo', 'Da LAB ft. Miu Lê', 'Gác Lại Âu Lo', 240000),
    ytTrack('indie_nuoc_mat_em_lau_bang_tinh_yeu_moi', 'GQ4F9k4USfA', 'Nước Mắt Em Lau Bằng Tình Yêu Mới', 'Da LAB ft. Tóc Tiên', 'Nước Mắt Em Lau Bằng Tình Yêu Mới', 260000)
  ]
};

// 5. Global Hot Hits & US-UK
export const GLOBAL_HOT_TREND_SHELF: CuratedShelfData = {
  id: 'global_hot_trend',
  title: 'Top Hits Quốc Tế',
  subtitle: 'Những ca khúc tỷ view làm mưa làm gió bảng xếp hạng toàn cầu',
  category: 'international',
  moodTags: ['global', 'hits', 'pop', 'trending'],
  tracks: [
    ytTrack('trend_die_with_a_smile', 'kPa7bsKwL-c', 'Die With A Smile', 'Lady Gaga & Bruno Mars', 'Die With A Smile', 251000),
    ytTrack('trend_espresso', 'eVli-tstM5E', 'Espresso', 'Sabrina Carpenter', 'Short n\' Sweet', 175000),
    ytTrack('trend_please_please_please', 'cF1Na4AIecM', 'Please Please Please', 'Sabrina Carpenter', 'Short n\' Sweet', 186000),
    ytTrack('trend_feather', 'kLbn61Z4LDI', 'Feather', 'Sabrina Carpenter', 'emails i can\'t send fwd:', 185000),
    ytTrack('trend_birds_of_a_feather', 'V9PVRfjEBTI', 'BIRDS OF A FEATHER', 'Billie Eilish', 'HIT ME HARD AND SOFT', 196000),
    ytTrack('trend_bad_guy', 'DyDfgMOUjCI', 'bad guy', 'Billie Eilish', 'WHEN WE ALL FALL ASLEEP', 194000),
    ytTrack('trend_lovely', 'V1Pl8CzNzCw', 'lovely', 'Billie Eilish & Khalid', '13 Reasons Why', 200000),
    ytTrack('trend_cruel_summer', 'ic8j13piAhQ', 'Cruel Summer', 'Taylor Swift', 'Lover', 178000),
    ytTrack('trend_anti_hero', 'b1kbLwvqugk', 'Anti-Hero', 'Taylor Swift', 'Midnights', 201000),
    ytTrack('trend_blank_space', 'e-ORhEE9VVg', 'Blank Space', 'Taylor Swift', '1989', 231000),
    ytTrack('trend_style', '-CmadmM5cOk', 'Style', 'Taylor Swift', '1989', 231000),
    ytTrack('trend_shake_it_off', 'nfWlot6h_JM', 'Shake It Off', 'Taylor Swift', '1989', 242000),
    ytTrack('trend_thats_what_i_like', 'PMivT7MJ41M', 'That\'s What I Like', 'Bruno Mars', '24K Magic', 206000),
    ytTrack('trend_24k_magic', 'UqyT8IEBkvY', '24K Magic', 'Bruno Mars', '24K Magic', 226000),
    ytTrack('trend_attention', 'nfs8NYg7yQM', 'Attention', 'Charlie Puth', 'Voicenotes', 208000),
    ytTrack('trend_we_dont_talk_anymore', '3AtDnEC4zak', 'We Don\'t Talk Anymore', 'Charlie Puth ft. Selena Gomez', 'Nine Track Mind', 217000)
  ]
};

// 6. The Weeknd
export const THE_WEEKND_SHELF: CuratedShelfData = {
  id: 'the_weeknd_hits',
  title: 'The Weeknd',
  subtitle: 'Đỉnh cao R&B và Synth-Pop đương đại',
  category: 'international',
  moodTags: ['rnb', 'synthpop', 'night'],
  tracks: [
    ytTrack('tw_blinding_lights', '4NRXx6U8ABQ', 'Blinding Lights', 'The Weeknd', 'After Hours', 200000),
    ytTrack('tw_starboy', '34Na4j8AVgA', 'Starboy', 'The Weeknd ft. Daft Punk', 'Starboy', 230000),
    ytTrack('tw_save_your_tears', 'XXYlFuWEuKI', 'Save Your Tears', 'The Weeknd', 'After Hours', 215000),
    ytTrack('tw_die_for_you', 'QLCpqdqeoII', 'Die For You', 'The Weeknd', 'Starboy', 260000)
  ]
};

// 7. Doja Cat
export const DOJA_CAT_SHELF: CuratedShelfData = {
  id: 'doja_cat_hits',
  title: 'Doja Cat',
  subtitle: 'Những bản Rap/Pop cuốn hút bậc nhất thế giới',
  category: 'international',
  moodTags: ['rap', 'pop', 'energy'],
  tracks: [
    ytTrack('dc_paint_the_town_red', 'm4_9TFeMfJE', 'Paint The Town Red', 'Doja Cat', 'Scarlet', 231000),
    ytTrack('dc_woman', 'yxW5yuzVi8w', 'Woman', 'Doja Cat', 'Planet Her', 172000),
    ytTrack('dc_kiss_me_more', '0EVVKs6DQLo', 'Kiss Me More', 'Doja Cat ft. SZA', 'Planet Her', 208000),
    ytTrack('dc_need_to_know', 'dI3xkL7qUAc', 'Need to Know', 'Doja Cat', 'Planet Her', 210000),
    ytTrack('dc_say_so', 'pok8H_KF1FA', 'Say So', 'Doja Cat', 'Hot Pink', 237000)
  ]
};

// 8. K-Pop & Asian Wave
export const KPOP_HITS_SHELF: CuratedShelfData = {
  id: 'kpop_asian_hits',
  title: 'K-Pop & Asian Wave',
  subtitle: 'Cơn bão âm nhạc Châu Á càn quét toàn cầu',
  category: 'kpop',
  moodTags: ['kpop', 'asian', 'dance', 'energy'],
  tracks: [
    ytTrack('kpop_apt', 'ekr2nIex040', 'APT.', 'ROSÉ & Bruno Mars', 'rosie', 169000),
    ytTrack('kpop_ditto', 'pSUydWEqKwE', 'Ditto', 'NewJeans', 'NewJeans \'OMG\'', 186000),
    ytTrack('kpop_hype_boy', '11cta61wi0g', 'Hype Boy', 'NewJeans', 'New Jeans 1st EP', 179000),
    ytTrack('kpop_super_shy', 'ArmDp-zijuc', 'Super Shy', 'NewJeans', 'Get Up', 154000),
    ytTrack('kpop_omg', '_ZAgIHmHLdc', 'OMG', 'NewJeans', 'NewJeans \'OMG\'', 212000),
    ytTrack('kpop_how_you_like_that', 'ioNng23DkIM', 'How You Like That', 'BLACKPINK', 'THE ALBUM', 181000),
    ytTrack('kpop_pink_venom', 'gQlMMD8auMs', 'Pink Venom', 'BLACKPINK', 'BORN PINK', 186000),
    ytTrack('kpop_kill_this_love', '2S24-y0Ij3Y', 'Kill This Love', 'BLACKPINK', 'KILL THIS LOVE', 189000),
    ytTrack('kpop_ddu_du_ddu_du', 'IHNzOHi8sJs', 'DDU-DU DDU-DU', 'BLACKPINK', 'SQUARE UP', 209000),
    ytTrack('kpop_dynamite', 'gdZLi9oWNZg', 'Dynamite', 'BTS', 'BE', 199000),
    ytTrack('kpop_butter', 'WMweEpGlu_U', 'Butter', 'BTS', 'Butter', 164000),
    ytTrack('kpop_boy_with_luv', 'XsX3ATc3FbA', 'Boy With Luv', 'BTS ft. Halsey', 'MAP OF THE SOUL', 229000),
    ytTrack('kpop_seven', 'QU9c0053UAU', 'Seven', 'Jung Kook ft. Latto', 'GOLDEN', 184000),
    ytTrack('kpop_standing_next_to_you', 'UNo0TG9LwwI', 'Standing Next to You', 'Jung Kook', 'GOLDEN', 206000),
    ytTrack('kpop_perfect_night', 'hLvWy2b857I', 'Perfect Night', 'LE SSERAFIM', 'Perfect Night', 159000),
    ytTrack('kpop_antifragile', 'pyf8cbqyfPs', 'ANTIFRAGILE', 'LE SSERAFIM', 'ANTIFRAGILE', 184000),
    ytTrack('kpop_supernova', 'phuiiNCxRMg', 'Supernova', 'aespa', 'Armageddon', 179000),
    ytTrack('kpop_blueming', 'D1PvIWdJ8xo', 'Blueming', 'IU', 'Love poem', 217000)
  ]
};

// 9. Pop Dance & Party Energy
export const POP_DANCE_ENERGY_SHELF: CuratedShelfData = {
  id: 'pop_dance_energy',
  title: 'Pop Dance & Party Energy',
  subtitle: 'Những giai điệu sôi động, tràn đầy năng lượng tích cực',
  category: 'energy',
  moodTags: ['dance', 'party', 'electronic', 'workout'],
  tracks: [
    ytTrack('dance_levitating', 'TUVcZfQe-Kw', 'Levitating', 'Dua Lipa', 'Future Nostalgia', 203000),
    ytTrack('dance_dont_start_now', 'oygrmJFKYZY', 'Don\'t Start Now', 'Dua Lipa', 'Future Nostalgia', 183000),
    ytTrack('dance_dance_the_night', 'OiC1rgCPmUQ', 'Dance The Night', 'Dua Lipa', 'Barbie The Album', 176000),
    ytTrack('dance_faded', '60ItHLz5WEA', 'Faded', 'Alan Walker', 'Different World', 212000),
    ytTrack('dance_the_spectre', 'wJnBTPUQS5A', 'The Spectre', 'Alan Walker', 'The Spectre', 193000),
    ytTrack('dance_wake_me_up', 'IcrbM1l_BoI', 'Wake Me Up', 'Avicii', 'True', 247000),
    ytTrack('dance_the_nights', 'UtF6Jej8yb4', 'The Nights', 'Avicii', 'The Days / The Nights', 176000),
    ytTrack('dance_closer', 'PT2_F-1esPk', 'Closer', 'The Chainsmokers ft. Halsey', 'Collage', 244000),
    ytTrack('dance_something_just_like_this', 'FM7MFYoylVs', 'Something Just Like This', 'The Chainsmokers & Coldplay', 'Memories...Do Not Open', 247000),
    ytTrack('dance_summer', 'ebXbLfLACGM', 'Summer', 'Calvin Harris', 'Motion', 222000),
    ytTrack('dance_shape_of_you', 'JGwWNGJdvx8', 'Shape of You', 'Ed Sheeran', '÷ (Divide)', 233000)
  ]
};

// Backward compatibility alias
export const THE_WEEKND_DOJA_SHELF = THE_WEEKND_SHELF;

export const ALL_CURATED_SHELVES: CuratedShelfData[] = [
  SPOTIFY_VPOP_HITS,
  VPOP_HOT_TREND_SHELF,
  INDIE_VIET_SHELF,
  GLOBAL_HOT_TREND_SHELF,
  KPOP_HITS_SHELF,
  POP_DANCE_ENERGY_SHELF,
  PHUNG_KHANH_LINH_SHELF,
  THE_WEEKND_SHELF,
  DOJA_CAT_SHELF
];

export const ALL_HOT_TRACKS: Track[] = ALL_CURATED_SHELVES.flatMap((s) => s.tracks);
