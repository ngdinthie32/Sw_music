const youtubeHosts = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be']);
export const maxYouTubeInputLength = 2048;
export const youtubeVideoIdPattern = /^[A-Za-z0-9_-]{11}$/;

export const OFFICIAL_YOUTUBE_ID_MAP: Readonly<Record<string, string>> = {
  // Non-music / wrong / embed-blocked legacy YouTube IDs mapped to 100% verified official music IDs
  'FM7Z-Xq8Drc': 'FM7MFYoylVs', // Something Just Like This (Chainsmokers & Coldplay) - fixes MrBeast video!
  '8BAdhoeabUM': 'iwGuiSnr2Qc', // Em Không Sai Chúng Ta Sai (ERIK) - fixes 401 embed disabled
  'UbhxtQybTFo': 'M8U7PR6fQNA', // Nhạt (Phan Mạnh Quỳnh) - was wrong song
  'A6_qaXmFzT8': 'TTwlhJzXHo4', // Vệ Tinh (HIEUTHUHAI) - was slowed fan reupload
  'HVxVVfPRlf0': '3Vf-0XCGJdo', // cô gái nhân ái
  'Vqj3uN9rEUs': 'X5KvHXWPYm4', // Người Bình Thường
  's1X3u7-6ZzA': 'OK7cYGAwJ8c', // Yêu Em Rất Nhiều
  'F6vF8lVd0_0': 'lGutm8BT84Q', // căn gác mùa hè
  'Y8h7Q-jZ5zU': 'kPa7bsKwL-c', // Die With A Smile
  'x3bfa3DZ8JM': 'zepHPnUDROE', // Từng Quen
  'YT1PnluF_qQ': 'hoiJK8s8OXU', // Yếu Đuối (Hoàng Dũng) - mapped to official embed-enabled Musique de Salon performance
  'rSqOhVonfiY': 'hoiJK8s8OXU', // Yếu Đuối (Hoàng Dũng) - mapped from Hội Đồng Hội (embed disabled 150) to Musique de Salon (embed enabled)
  'd44UTUSTYKU': 'sG9JhIRuTkA', // Tháng Năm (Soobin Hoàng Sơn) - was THE PLAYAH medley
  'hMwJggT9WSY': 'fyMgBQioTLo', // Nếu Lúc Đó (tlinh ft. 2pillz) - official MV
  'cgCA-jP5QSY': 'Yw9Ra2UiVLw', // Chìm Sâu (RPT MCK ft. Trung Trần) - official lyrics video
  'gyBVKtowcXA': 'DcCISK3sCYg', // Có Em (Madihu ft. Low G) - official MV
  'e7kL01wE4oI': 'QZHJi2NKcag', // Bao Nhiêu (Chillies) - official lyric video (fixes 101/150 embed blocked)
  '__kGJZ-kPno': 'YeiaMdi4uiw', // Hơn Cả Yêu (Đức Phúc) - official lyrics video (fixes 101/150 embed blocked)
  'B3kL09wE8iU': '4vmq4HpozPA', // Ném Câu Yêu Vào Không Trung (Hoàng Dũng) - official audio (fixes 404)
  '3xM1kL0C3xY': 'hO4X_mJSqPI', // Cơn Mưa Ngang Qua (Sơn Tùng M-TP) - official MV (replaces 404 & unofficial reupload)
  '8WVtg-89uc8': 'hO4X_mJSqPI', // Cơn Mưa Ngang Qua (Sơn Tùng M-TP) - official MV (replaces CVmedia reupload)
  'NmWpWPPnSJM': 'KLZgIuTQDA4', // L.I.E (MONO) - official Album 22 Track No.11 video
  'e6kL01wE3oI': '8EJ-vZyBzOQ', // Future Nostalgia (Dua Lipa) - official lyric video
  'b8kL01wE3oU': '3Foh5paZVV8', // tỉnh thức sau giấc ngủ đông (GREY D) - official performance
  'h8kL01wE9jU': 'UoXllQoqEBY', // Chúng Ta Của Tương Lai (Official Topic Audio - replaces karaoke lldGddG7H8I)
  'lldGddG7H8I': 'UoXllQoqEBY', // Replace karaoke video with official Topic audio
};

export function resolveOfficialYouTubeId(id: string): string {
  return OFFICIAL_YOUTUBE_ID_MAP[id] ?? id;
}

export function parseYouTubeUrl(value: string): URL | null {
  if (value.length > maxYouTubeInputLength) return null;
  const input = value.trim();
  const authority = /^https?:\/\/([^/?#]+)/i.exec(input)?.[1];
  if (!authority || authority.includes('@') || /[\u0000-\u0020\u007f\\]/.test(input)) return null;
  try {
    const url = new URL(input);
    return youtubeHosts.has(url.hostname) && !url.port ? url : null;
  } catch {
    return null;
  }
}

export function youtubeVideoIdFromUrl(url: URL): string | null {
  let id: string | undefined;
  if (url.hostname === 'youtu.be') {
    id = url.pathname.match(/^\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
  } else if (url.pathname === '/watch') {
    const ids = url.searchParams.getAll('v');
    if (ids.length === 1) id = ids[0];
  } else {
    id = url.pathname.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})\/?$/)?.[1];
  }
  return id && youtubeVideoIdPattern.test(id) ? id : null;
}

export const NON_MUSIC_TITLE_PATTERNS: readonly RegExp[] = [
  // Audiobooks, Stories, Novels
  /\[?\s*(truyện\s*audio|audio\s*truyện|sách\s*nói|audiobook|nghe\s*đọc\s*truyện)\s*\]?/i,
  /truyện\s*(?:audio|ma|ngắn|dài|đêm|kiếm\s*hiệp|ngôn\s*tình|trinh\s*thám|tiên\s*hiệp|kinh\s*dị|truyền\s*thanh|cổ\s*tích|đọc\s*đêm)/i,
  /đọc\s*truyện/i,
  /tiểu\s*thuyết/i,
  /sách\s*nói/i,
  /audio\s*book/i,
  /audiobook/i,
  /ngôn\s*tình/i,
  /radio\s*tâm\s*sự|tâm\s*sự\s*(?:đêm\s*khuya|bạn\s*đọc|thầm\s*kín|cùng\s*thính\s*giả|cuộc\s*sống)/i,
  /kể\s*chuyện/i,
  /nghe\s*truyện/i,
  /diễn\s*đọc/i,
  /giọng\s*đọc/i,
  /audio\s*số\s*\d+/i,
  /\b(?:tập|hồi|chương|phần)\s*\d+\b/i,
  /\b(tổng\s*tài|hào\s*môn|nữ\s*phụ|nam\s*chính|xuyên\s*không|trọng\s*sinh|tu\s*tiên|đam\s*mỹ|bách\s*hợp|điền\s*văn|mạt\s*thế|ngược\s*tâm|ngược\s*luyến|hôn\s*nhân|ly\s*hôn|mẹ\s*chồng|nàng\s*dâu|ngoại\s*tình|tiểu\s*tam|đánh\s*ghen)\b/i,
  /cô\s*tưởng|anh\s*tưởng|bà\s*tưởng|ông\s*tưởng/i,

  // Chess, Games, Sports
  /\bcờ\s*(tướng|vua|úp|thế)\b/i,
  /\b(cao\s*thủ|kỳ\s*thủ|bàn\s*cờ|thế\s*cờ|nước\s*cờ)\b/i,
  /\b(gameplay|gaming|chơi\s*game|streamer|stream|highlight\s*game|liên\s*quân|tốc\s*chiến|fifa|pes|bóng\s*đá)\b/i,
  /lễ\s*hội\s*(?:truyền\s*thống|văn\s*hóa|khai\s*mạc|lớn|ẩm\s*thực)/i,
  /trò\s*chơi\s*(dân\s*gian)?/i,

  // Film, Drama, TV, News, Documentaries
  /phim\s+(?:ngắn|bộ|truyền\s*hình|chiếu\s*rạp|tài\s*liệu|hành\s*động|tình\s*cảm|hoạt\s*hình|kinh\s*dị)/i,
  /trọn\s*bộ/i,
  /trailer/i,
  /teaser(?!\s*track)/i,
  /tóm\s*tắt/i,
  /review\s*(?:phim|sản\s*phẩm|công\s*nghệ|sách|truyện|ẩm\s*thực|đồ\s*ăn)/i,
  /spoil\s*phim/i,
  /bình\s*luận\s*(?:bóng\s*đá|trận\s*đấu|thời\s*sự|chính\s*trị|phim)/i,
  /thời\s*sự/i,
  /tin\s*tức/i,
  /bản\s*tin/i,
  /phóng\s*sự/i,
  /chuyển\s*động\s*24h/i,
  /khám\s*phá\s*(?:thế\s*giới|bí\s*ẩn|ẩm\s*thực|du\s*lịch|thiên\s*nhiên)/i,
  /bạn\s*có\s*biết/i,
  /phỏng\s*vấn/i,
  /talkshow/i,
  /podcast/i,

  // Comedy, Gaming, Vlogs, Parody
  /hài\s*kịch/i,
  /tiểu\s*phẩm/i,
  /táo\s*quân/i,
  /parody/i,
  /reaction/i,
  /vlog/i,
  /livestream/i,
  /mukbang/i,
  /(?:hướng\s*dẫn|công\s*thức|cách|mẹo|bí\s*quyết|vlog)\s*nấu\s*ăn/i,
  /hướng\s*dẫn\s*(?:nấu\s*ăn|làm|chơi|sử\s*dụng|cài\s*đặt|tải|giải|vẽ|học)/i,
  /tutorial/i,
  /cách\s*làm\s*(?:bánh|món|đồ|tại\s*nhà)/i,
  /mẹo\s*(?:vặt|hay|nhỏ|nấu\s*ăn|chơi|làm\s*đẹp)/i
];

export const NON_MUSIC_CHANNEL_PATTERNS: readonly RegExp[] = [
  /truyện\s*(?:audio|ma|ngắn|dài|đêm|ngôn\s*tình)|đọc\s*truyện/i,
  /sách\s*nói/i,
  /audiobook/i,
  /ngôn\s*tình/i,
  /tin\s*tức/i,
  /thời\s*sự/i,
  /vtv\d*$/i,
  /htv\d*$/i,
  /thvl\d*$/i,
  /truyền\s*hình/i,
  /\b(?:báo\s*(?:thanh\s*niên|tuổi\s*trẻ|vnexpress|lao\s*động|dân\s*trí|nhân\s*dân|tiền\s*phong|pháp\s*luật|công\s*an|người\s*lao\s*động|mới)|vnexpress|dân\s*trí)\b/i,
  /kèn\s*audio/i,
  /ngân\s*audio/i,
  /audio\s*quán/i,
  /mê\s*truyện/i,
  /hẻm\s*truyện/i,
  /góc\s*truyện/i,
  /thiên\s*tỏa/i,
  /u\s*nguyệt/i,
  /diệu\s*dương/i,
  /cờ\s*tướng/i,
  /cờ\s*vua/i,
  /podcast/i,
  /gaming/i,
  /gameplay/i
];

export function parseDurationSec(lenStr: string | null | undefined): number {
  if (!lenStr) return 0;
  const parts = lenStr.trim().split(':').map(Number);
  if (parts.some(isNaN)) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return 0;
}

export function isMusicTrackCandidate(params: {
  title?: string;
  channel?: string;
  durationSec?: number;
}): boolean {
  const title = params.title || '';
  const channel = params.channel || '';
  const durationSec = params.durationSec ?? 0;

  // Single songs are almost never longer than 12 minutes (720s) or shorter than 45s
  if (durationSec > 0 && (durationSec < 45 || durationSec > 720)) {
    return false;
  }

  const isOst = /nhạc\s*phim|ost|soundtrack/i.test(title);
  for (const pat of NON_MUSIC_TITLE_PATTERNS) {
    if (isOst && pat.source.includes('phim')) continue;
    if (pat.test(title)) return false;
  }

  const isMusicChannel = /music|records|entertainment|vevo|topic|sound/i.test(channel);
  if (!isMusicChannel) {
    for (const pat of NON_MUSIC_CHANNEL_PATTERNS) {
      if (pat.test(channel)) return false;
    }
  }

  return true;
}

export function cleanTrackTitle(rawTitle: string, _artistName?: string): string {
  return rawTitle
    .replace(/\s*(\(|\[)(?:official\s+(?:music\s+)?video|official\s+audio|official\s+visualizer|lyric\s+video|lyrics\s+video|audio\s+lyrics|audio\s+visualizer|visualizer|audio|mv|mv\s+hd|m\/v)(\)|\])/gi, '')
    .replace(/\s*\|\s*Official\s+Music\s+Video/gi, '')
    .replace(/\s*\|\s*Official\s+Audio/gi, '')
    .replace(/\s*\|\s*Official\s+Visualizer/gi, '')
    .replace(/\s*\|\s*Lyrics\s+Video/gi, '')
    .replace(/\s*\|\s*Lyric\s+Video/gi, '')
    .replace(/\s*\|\s*Official/gi, '')
    .trim();
}
