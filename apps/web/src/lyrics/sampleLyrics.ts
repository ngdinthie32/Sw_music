export interface LyricLine {
  time: number; // time in seconds
  text: string;
}

export const SAMPLE_LYRICS: Record<string, LyricLine[]> = {
  // Luna Horizon (Fictional Artist) — Stale Cookies Still Taste Pretty Good (186s)
  rbJ25aY: [
    { time: 0, text: "♪ Tiếng piano Lo-Fi dịu êm mở đầu..." },
    { time: 12, text: "Một tách trà ấm giữa chiều muộn mùa thu" },
    { time: 25, text: "Bánh quy cũ để lâu vẫn còn ngọt ngào" },
    { time: 38, text: "Từng hạt mưa tí tách rơi bên khung cửa sổ" },
    { time: 52, text: "Gác lại những bộn bề sau cánh cửa khép" },
    { time: 68, text: "♪ Tiếng nhịp trống vinyl crackle êm ái..." },
    { time: 82, text: "Thời gian như chậm lại trong căn phòng nhỏ" },
    { time: 96, text: "Kỷ niệm ngày xưa bất chợt ùa về êm đềm" },
    { time: 112, text: "Chẳng cần vội vã giữa dòng đời hối hả" },
    { time: 128, text: "Chỉ cần một góc bình yên cho tâm hồn" },
    { time: 145, text: "♪ Giai điệu synthesizer ấm áp dẫn lối..." },
    { time: 162, text: "Thưởng thức từng nốt nhạc chậm rãi trôi qua" },
    { time: 175, text: "Giai điệu khép lại trong ánh hoàng hôn dịu dàng." }
  ],

  // Neon Mirage (Fictional Artist) — Elastic Illusions (231s)
  '87GrbyW': [
    { time: 0, text: "♪ Tiếng bass Synthwave dồn dập mở đầu..." },
    { time: 14, text: "Ánh đèn neon phản chiếu trên mặt đường ướt" },
    { time: 28, text: "Lướt nhanh qua thành phố không ngủ về đêm" },
    { time: 42, text: "Những ảo ảnh co giãn theo từng nhịp đập" },
    { time: 58, text: "Thế giới thực và ảo hòa vào một dòng chảy" },
    { time: 74, text: "♪ Đoạn drop Synthwave bùng nổ năng lượng..." },
    { time: 92, text: "Tăng tốc vượt qua ranh giới thời gian" },
    { time: 108, text: "Tiếng synthesizer vang vọng qua các tòa cao ốc" },
    { time: 124, text: "Chìm đắm trong không gian cyberpunk huyền ảo" },
    { time: 140, text: "Không có điểm dừng cho những chuyến phiêu lưu" },
    { time: 160, text: "♪ Cao trào giai điệu retro-futuristic..." },
    { time: 180, text: "Vũ trụ kỹ thuật số đang vẫy gọi phía trước" },
    { time: 200, text: "Để âm nhạc dẫn đường qua màn đêm vô tận" },
    { time: 218, text: "Tiếng synth ngân dài tan vào thinh không." }
  ],

  // Ljazz — 01 Midnight Thoughts (196s)
  M08w4zm: [
    { time: 0, text: "♪ Tiếng saxophone Jazz cổ điển nhẹ nhàng..." },
    { time: 15, text: "Đêm đã về khuya, thành phố dần tĩnh lặng" },
    { time: 30, text: "Những suy tư không tên lướt qua tâm trí" },
    { time: 48, text: "Ngọn đèn đường soi bóng một mình lặng lẽ" },
    { time: 65, text: "♪ Tiếng đàn Rhodes hòa quyện cùng tiếng bass..." },
    { time: 85, text: "Tìm lại chính mình trong những khoảng lặng sâu" },
    { time: 105, text: "Mỗi nốt nhạc là một lời tự sự chân thành" },
    { time: 125, text: "Thả trôi ưu tư theo làn khói đêm sương" },
    { time: 150, text: "Bình yên là khi tâm hồn tìm được sự tự do" },
    { time: 175, text: "Khép lại những suy tư giữa màn đêm dịu dàng." }
  ],

  // senazo — Dark Undertones (74s)
  K95PmjB: [
    { time: 0, text: "♪ Âm hưởng trầm tối huyền bí mở màn..." },
    { time: 10, text: "Bóng tối bao trùm từng ngóc ngách không gian" },
    { time: 22, text: "Những dải tần số thấp rung chuyển không gian" },
    { time: 36, text: "Âm thanh bí ẩn của thế giới ngầm indie" },
    { time: 50, text: "Cảm nhận sự mãnh liệt trong từng nhịp thở" },
    { time: 64, text: "Đoạn outro đột ngột khép lại trong bóng tối." }
  ],

  tr_curated_1: [
    { time: 0, text: "♪ Giai điệu mở đầu dịu êm..." },
    { time: 10, text: "Bước qua những đêm dài không lối" },
    { time: 18, text: "Nghe tiếng mưa rơi bên thềm cũ rêu phong" },
    { time: 28, text: "Ánh đèn xa khuất dần sau màn sương đêm" },
    { time: 36, text: "Chỉ còn âm thanh vọng lại giữa thinh không" },
    { time: 48, text: "Tìm lại chút bình yên trong từng giai điệu ngân vang" },
    { time: 60, text: "Gió cuốn theo tháng ngày tuổi trẻ rong chơi" },
    { time: 72, text: "Ta hát cho những giấc mơ chưa trọn vẹn" },
    { time: 84, text: "Và ánh bình minh sẽ lại rạng ngời nơi chân trời" },
    { time: 104, text: "♪ Cao trào giai điệu synthesizer..." },
    { time: 124, text: "Dẫu ngoài kia muôn trùng sóng gió cuốn xô" },
    { time: 138, text: "Vẫn giữ trọn vẹn ngọn lửa đam mê trong tim" },
    { time: 154, text: "Âm nhạc này sẽ mãi thuộc về riêng bạn." }
  ],

  default: [
    { time: 0, text: "♪ Giai điệu mở đầu..." },
    { time: 12, text: "Những thanh âm indie lan tỏa trong không gian" },
    { time: 24, text: "Từng nốt nhạc kết nối những tâm hồn đồng điệu" },
    { time: 38, text: "Lắng nghe khoảnh khắc tĩnh lặng của riêng bạn" },
    { time: 52, text: "Âm nhạc tự do không biên giới trên SW Music." }
  ]
};

export function getTrackLyrics(trackId?: string): LyricLine[] {
  if (!trackId) return SAMPLE_LYRICS.default;
  return SAMPLE_LYRICS[trackId] ?? SAMPLE_LYRICS.default;
}
