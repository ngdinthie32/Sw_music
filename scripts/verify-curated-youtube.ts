import { pathToFileURL } from 'node:url';
import { OFFICIAL_YOUTUBE_ID_MAP, resolveOfficialYouTubeId } from '../packages/contracts/src/youtube';
import { ALL_CURATED_SHELVES } from '../apps/web/src/data/curatedTracks';
import { CURATED_ALBUMS } from '../apps/web/src/data/curatedAlbums';

export interface VideoCheckItem {
  source: string;
  originalId: string;
  resolvedId: string;
  declaredTitle: string;
  declaredArtist: string;
  declaredDurationMs?: number;
}

export type VerificationCategory =
  | 'matched'
  | 'mismatch_artist'
  | 'mismatch_title'
  | 'dead'
  | 'embed_disabled'
  | 'error';

export interface VideoMetadataCheckResult {
  match: boolean;
  category?: 'mismatch_artist' | 'mismatch_title';
  reason: string;
}

export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/['’`"“”]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripNoiseSuffixes(title: string): string {
  return title
    .replace(/\([^)]*(?:official|lyric|lyrics|audio|video|visualizer|mv|hd|4k|1080p|taylor'?s\s*version|tv|clean\s*ver\.?)[^)]*\)/gi, ' ')
    .replace(/\[[^\]]*(?:official|lyric|lyrics|audio|video|visualizer|mv|hd|4k|1080p)[^\]]*\]/gi, ' ')
    .replace(/\(\s*(?:tv|ft\.?[^)]*|feat\.?[^)]*)\s*\)/gi, ' ')
    .trim();
}

const STOPWORDS = new Set([
  'official', 'music', 'video', 'audio', 'lyric', 'lyrics', 'mv', 'visualizer',
  'ft', 'feat', 'featuring', 'x', 'the', 'a', 'an', 'and', 'of', 'in', 'to', 'topic'
]);

function significantTokens(str: string): string[] {
  return normalizeText(str)
    .split(' ')
    .filter((t) => t.length >= 2 || /^\d+$/.test(t))
    .filter((t) => !STOPWORDS.has(t));
}

function primaryArtistVariants(artist: string): string[] {
  return artist
    .split(/\s*(?:ft\.?|feat\.?|x|&|,)\s*/i)
    .map((p) => normalizeText(p))
    .filter(Boolean);
}

// Known official labels, showcase channels, and artist aliases accepted as authoritative channels
const ARTIST_ALIASES: Record<string, string[]> = {
  'son tung m tp': ['son tung m tp', 'son tung mtp', 'son tung', 'mtp', 'm tp', 'm tp entertainment', 'mtp entertainment'],
  'vũ.': ['vu', 'vu official', 'thai vu', 'vuofficial'],
  'vu': ['vu', 'vu official', 'thai vu'],
  'tlinh': ['tlinh'],
  'rpt mck': ['mck', 'nger', 'rpt mck'],
  'hieuthuhai': ['hieuthuhai', 'gerdnang'],
  'grey d': ['grey d', 'st319', 'st 319', 'st 319 entertainment'],
  'erik': ['erik', 'erik official', 'st319', 'st 319', 'st 319 entertainment'],
  'duc phuc': ['duc phuc', 'duc phuc official'],
  'hoang dung': ['hoang dung', 'hoang dung official'],
  'phung khanh linh': ['phung khanh linh', 'phung khanh linh official', 'times records', 'hang dia thoi dai', 'tizh', 'black swan label'],
  'truc nhan': ['truc nhan', 'truc nhan official', 'trucnhanchannel', 'kim entertainment', 'umusic vietnam'],
  'phan manh quynh': ['phan manh quynh', 'phan manh quynh official', 'mat biec', 'galaxy', 'gala'],
  'soobin hoang son': ['soobin', 'soobin official', 'spaceboiz', 'spacespeakers', '1989s'],
  'chillies': ['chillies', 'warner music vietnam'],
  'da lab': ['da lab', 'da lab official', 'dalabvevo'],
  'den': ['den', 'den vau', 'den vau official'],
  'thinh suy': ['thinh suy'],
  'jung kook': ['jungkook', 'jung kook', 'bangtantv', 'hybe', 'hybe labels', 'bighit'],
  'bts': ['bts', 'bangtantv', 'hybe', 'hybe labels', 'bighit'],
  'blackpink': ['blackpink', 'yg', 'yg entertainment'],
  'newjeans': ['newjeans', 'newjeansvevo', 'hybe', 'hybe labels', 'ador'],
  'rose': ['rose', 'roses_are_rosie', 'rosie', 'the black label'],
  'le sserafim': ['le sserafim', 'hybe', 'hybe labels', 'source music'],
  'aespa': ['aespa', 'smtown'],
  'iu': ['iu', 'dlwlrma', '1thek', 'edam'],
  'lady gaga': ['lady gaga', 'ladygagavevo'],
  'the weeknd': ['the weeknd', 'theweeknd', 'theweekndvevo'],
  'taylor swift': ['taylor swift', 'taylorswift', 'taylorswiftvevo'],
  'sabrina carpenter': ['sabrina carpenter', 'sabrinacarpenter', 'sabrinacarpentervevo'],
  'billie eilish': ['billie eilish', 'billieeilish', 'billieeilishvevo'],
  'doja cat': ['doja cat', 'dojacat', 'dojacatvevo'],
  'dua lipa': ['dua lipa', 'dualipa'],
  'bruno mars': ['bruno mars', 'brunomars'],
  'charlie puth': ['charlie puth', 'charlieputh'],
  'the chainsmokers': ['chainsmokers', 'the chainsmokers', 'chainsmokersvevo'],
  'alan walker': ['alan walker', 'alanwalker'],
  'avicii': ['avicii', 'aviciiofficialvevo'],
  'calvin harris': ['calvin harris', 'calvinharris', 'calvinharrisvevo'],
  'ed sheeran': ['ed sheeran', 'edsheeran'],
  'madihu': ['madihu'],
  'mono': ['mono', 'mono official', 'mmusic'],
  'jaykii': ['jaykii', 'jaykii official'],
  'lyly': ['lyly', 'lyly official'],
  'vu cat tuong': ['vu cat tuong', 'vu cat tuong official'],
  'hoang ton': ['hoang ton'],
  'min': ['min', 'min official'],
  'wren evans': ['wren evans', 'wren evans official', 'itsnk'],
  'rhymastic': ['rhymastic', 'spacespeakers'],
  'thanh luke': ['thanh luke'],
  'hong dao': ['hong dao'],
};

const SHORT_AMBIGUOUS_ARTISTS = new Set(['mono', 'vu', 'iu', 'den', 'rose', 'min']);

const KNOWN_COLLAB_SHOWCASE_CHANNELS = new Set([
  'musique de salon',
  'may saigon official',
  'genfest',
  '1thek',
  '1thek 원더케이',
  'smtown',
  'hybe labels',
  'st 319 entertainment',
  'bangtantv',
]);

// Known metadata for legacy redirect targets in OFFICIAL_YOUTUBE_ID_MAP
const LEGACY_MAP_METADATA: Record<string, { title: string; artist: string }> = {
  'FM7Z-Xq8Drc': { title: 'Something Just Like This', artist: 'The Chainsmokers & Coldplay' },
  '8BAdhoeabUM': { title: 'Em Không Sai Chúng Ta Sai', artist: 'ERIK' },
  'UbhxtQybTFo': { title: 'Nhạt', artist: 'Phan Mạnh Quỳnh' },
  'A6_qaXmFzT8': { title: 'Vệ Tinh', artist: 'HIEUTHUHAI' },
  'HVxVVfPRlf0': { title: 'cô gái nhân ái', artist: 'Phùng Khánh Linh' },
  'Vqj3uN9rEUs': { title: 'Người Bình Thường', artist: 'Vũ Cát Tường' },
  's1X3u7-6ZzA': { title: 'Yêu Em Rất Nhiều', artist: 'Hoàng Tôn' },
  'F6vF8lVd0_0': { title: 'căn gác mùa hè', artist: 'Phùng Khánh Linh' },
  'Y8h7Q-jZ5zU': { title: 'Die With A Smile', artist: 'Lady Gaga & Bruno Mars' },
  'x3bfa3DZ8JM': { title: 'Từng Quen', artist: 'Wren Evans' },
  'YT1PnluF_qQ': { title: 'Yếu Đuối', artist: 'Hoàng Dũng' },
  'rSqOhVonfiY': { title: 'Yếu Đuối', artist: 'Hoàng Dũng' },
  'd44UTUSTYKU': { title: 'Tháng Năm', artist: 'Soobin Hoàng Sơn' },
  'hMwJggT9WSY': { title: 'Nếu Lúc Đó', artist: 'tlinh ft. 2pillz' },
  'cgCA-jP5QSY': { title: 'Chìm Sâu', artist: 'RPT MCK ft. Trung Trần' },
  'gyBVKtowcXA': { title: 'Có Em', artist: 'Madihu ft. Low G' },
  'e7kL01wE4oI': { title: 'Bao Nhiêu', artist: 'Chillies' },
  '__kGJZ-kPno': { title: 'Hơn Cả Yêu', artist: 'Đức Phúc' },
  'B3kL09wE8iU': { title: 'Ném Câu Yêu Vào Không Trung', artist: 'Hoàng Dũng' },
  '3xM1kL0C3xY': { title: 'Cơn Mưa Ngang Qua', artist: 'Sơn Tùng M-TP' },
  '8WVtg-89uc8': { title: 'Cơn Mưa Ngang Qua', artist: 'Sơn Tùng M-TP' },
  'NmWpWPPnSJM': { title: 'L.I.E', artist: 'MONO' },
  'e6kL01wE3oI': { title: 'Future Nostalgia', artist: 'Dua Lipa' },
  'b8kL01wE3oU': { title: 'tỉnh thức sau giấc ngủ đông', artist: 'GREY D' },
  'h8kL01wE9jU': { title: 'Chúng Ta Của Tương Lai', artist: 'Sơn Tùng M-TP' },
  'lldGddG7H8I': { title: 'Chúng Ta Của Tương Lai', artist: 'Sơn Tùng M-TP' },
};

const COVER_JUNK_REGEX = /\b(cover|karaoke|beat\s*chu[aâ]n|instrumental\s*cover|guitar\s*cover|piano\s*cover|speed\s*up|sped\s*up|slowed|reverb|nightcore|remix\s*\d+|1\s*hour|tuy[eể]n\s*t[aậ]p|li[eê]n\s*kh[uú]c|mashup|choreography|dance\s*by|dance\s*cover|lofi\s*ver|8[-\s]?bit|emulation|arcade)\b/i;

const DURATION_WARNING_THRESHOLD_SEC = 35;

export function containsWholePhrase(haystack: string, phrase: string): boolean {
  if (!phrase) return false;
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`).test(haystack);
}

function isArtistAliasMatch(
  alias: string,
  normActualTitle: string,
  normActualAuthor: string
): boolean {
  const actualCombined = `${normActualTitle} ${normActualAuthor}`.trim();
  const compactAuthor = normActualAuthor.replace(/\s+/g, '');
  const compactAlias = alias.replace(/\s+/g, '');

  // Explicit false-positive guards for overloaded names
  if (alias === 'rose' && (normActualAuthor.includes('rose noir') || normActualAuthor.includes('jennie'))) {
    return false;
  }
  if (
    alias === 'mono' &&
    (actualCombined.includes('planet mono') ||
      actualCombined.includes('monochrome') ||
      actualCombined.includes('mono audio') ||
      normActualAuthor.includes('suite 610') ||
      actualCombined.includes('loulou'))
  ) {
    return false;
  }

  // 1. Direct match in channel author_name (artist channel, - Topic, VEVO, label alias)
  if (
    containsWholePhrase(normActualAuthor, alias) ||
    (compactAlias.length >= 4 && compactAuthor.includes(compactAlias))
  ) {
    return true;
  }

  // 2. Match in video title (e.g. "Artist - Title" or showcase channel)
  const titleHasAlias =
    containsWholePhrase(normActualTitle, alias) ||
    (compactAlias.length >= 5 && normActualTitle.replace(/\s+/g, '').includes(compactAlias));

  if (!titleHasAlias) return false;

  // For short/ambiguous artist names (mono, vu, iu, den, rose, min), require either
  // a known showcase/label channel OR explicit "artist - title" / "ft. artist" framing
  if (SHORT_AMBIGUOUS_ARTISTS.has(alias)) {
    const isKnownShowcase = [...KNOWN_COLLAB_SHOWCASE_CHANNELS].some((ch) =>
      normActualAuthor.includes(ch)
    );
    if (isKnownShowcase) return true;
    // Allow if the channel name itself isn't an unrelated artist (at least shares a token or title explicitly prefixes/features)
    return (
      new RegExp(`(?:^|\\s)(?:${alias}|feat\\s+${alias}|ft\\s+${alias}|trinh bay\\s+${alias})(?:$|\\s)`).test(
        normActualTitle
      ) && !/\b(?:cover|remix|karaoke)\b/.test(normActualTitle)
    );
  }

  return true;
}

export function matchesDeclaredMetadata(
  declaredTitle: string,
  declaredArtist: string,
  actualTitle: string,
  actualAuthor: string
): VideoMetadataCheckResult {
  const normActualTitle = normalizeText(actualTitle);
  const normActualAuthor = normalizeText(actualAuthor);

  if (COVER_JUNK_REGEX.test(actualTitle) && !COVER_JUNK_REGEX.test(declaredTitle)) {
    return {
      match: false,
      category: 'mismatch_title',
      reason: `cover/junk detected in actual title "${actualTitle}"`
    };
  }

  // Extract main title and alternative parenthetical parts (e.g. "căn gác mùa hè (sweet summer)")
  const parenParts: string[] = [];
  const strippedMain = declaredTitle.replace(/\(([^)]+)\)/g, (_m, inner) => {
    const cleanInner = normalizeText(stripNoiseSuffixes(`(${inner})`));
    if (cleanInner && !/^(tv|taylors version|clean ver|intro|interlude|remix|slimv remix)$/i.test(cleanInner)) {
      parenParts.push(cleanInner);
    }
    return ' ';
  });

  const cleanDeclTitle = normalizeText(stripNoiseSuffixes(strippedMain));
  const titleCandidates = [cleanDeclTitle, ...parenParts].filter(Boolean);
  if (titleCandidates.length === 0) titleCandidates.push(normalizeText(declaredTitle));

  let titleMatched = false;
  for (const candidate of titleCandidates) {
    // Use whole-phrase matching so short titles like "L.I.E", "Style", "24H", "Intro", "Buông", "Naked"
    // cannot accidentally match substrings inside unrelated words (e.g. "believe", "lifestyle", "introvert")
    if (containsWholePhrase(normActualTitle, candidate)) {
      titleMatched = true;
      break;
    }
    const tokens = significantTokens(candidate);
    if (tokens.length > 0) {
      const matchedCount = tokens.filter((tok) => containsWholePhrase(normActualTitle, tok)).length;
      if (
        (tokens.length > 2 && matchedCount / tokens.length >= 0.75) ||
        (tokens.length <= 2 && matchedCount === tokens.length)
      ) {
        titleMatched = true;
        break;
      }
    }
  }

  if (!titleMatched) {
    const normDeclFull = normalizeText(declaredTitle);
    if (normDeclFull && containsWholePhrase(normActualTitle, normDeclFull)) {
      titleMatched = true;
    }
  }

  if (!titleMatched) {
    return {
      match: false,
      category: 'mismatch_title',
      reason: `title mismatch: expected "${declaredTitle}", got "${actualTitle}" (author="${actualAuthor}")`
    };
  }

  // Strict artist/channel match: primary artist or featured artist must appear in author_name or title
  const artists = primaryArtistVariants(declaredArtist);
  let artistMatched = false;
  for (const art of artists) {
    const aliases = ARTIST_ALIASES[art] ?? [art];
    for (const alias of aliases) {
      if (isArtistAliasMatch(alias, normActualTitle, normActualAuthor)) {
        artistMatched = true;
        break;
      }
    }
    if (artistMatched) break;
  }

  if (!artistMatched) {
    return {
      match: false,
      category: 'mismatch_artist',
      reason: `artist mismatch: expected "${declaredArtist}", got title="${actualTitle}" author="${actualAuthor}"`
    };
  }

  return { match: true, reason: 'ok' };
}

interface RawYouTubeFetch {
  ok: boolean;
  category?: 'dead' | 'embed_disabled' | 'error';
  status: number;
  actualTitle: string;
  actualAuthor: string;
  actualDurationSec: number | null;
  error?: string;
}

async function fetchYouTubeVideoFacts(videoId: string): Promise<RawYouTubeFetch> {
  const oembedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`;
  try {
    const res = await fetch(oembedUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(7000)
    });
    if (!res.ok) {
      return {
        ok: false,
        category: res.status === 401 || res.status === 403 ? 'embed_disabled' : 'dead',
        status: res.status,
        actualTitle: '',
        actualAuthor: '',
        actualDurationSec: null,
        error: `oEmbed HTTP ${res.status}`
      };
    }
    const data = (await res.json()) as { title?: string; author_name?: string };
    const actualTitle = data.title ?? '';
    const actualAuthor = data.author_name ?? '';

    let actualDurationSec: number | null = null;
    try {
      const playerRes = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          context: { client: { clientName: 'WEB', clientVersion: '2.20240101.00.00' } },
          videoId
        }),
        signal: AbortSignal.timeout(7000)
      });
      if (playerRes.ok) {
        const playerJson = (await playerRes.json()) as {
          playabilityStatus?: { playableInEmbed?: boolean; status?: string };
          videoDetails?: { lengthSeconds?: string };
        };
        if (playerJson.videoDetails?.lengthSeconds) {
          const parsed = Number(playerJson.videoDetails.lengthSeconds);
          if (Number.isFinite(parsed) && parsed > 0) actualDurationSec = parsed;
        }
        if (
          playerJson.playabilityStatus?.playableInEmbed === false ||
          playerJson.playabilityStatus?.status === 'ERROR'
        ) {
          return {
            ok: false,
            category: 'embed_disabled',
            status: 150,
            actualTitle,
            actualAuthor,
            actualDurationSec,
            error: 'Player API indicates playableInEmbed=false or ERROR (101/150)'
          };
        }
      }
    } catch {
      // Fallback gracefully if player API times out
    }

    return {
      ok: true,
      status: 200,
      actualTitle,
      actualAuthor,
      actualDurationSec
    };
  } catch (err) {
    return {
      ok: false,
      category: 'error',
      status: 0,
      actualTitle: '',
      actualAuthor: '',
      actualDurationSec: null,
      error: (err as Error).message
    };
  }
}

export interface VideoCheckResult {
  item: VideoCheckItem;
  ok: boolean;
  category: VerificationCategory;
  status: number;
  actualTitle?: string;
  actualAuthor?: string;
  actualDurationSec?: number | null;
  durationWarning?: string;
  error?: string;
}

export async function checkVideo(
  item: VideoCheckItem,
  factsCache?: Map<string, RawYouTubeFetch>
): Promise<VideoCheckResult> {
  let facts = factsCache?.get(item.resolvedId);
  if (!facts) {
    facts = await fetchYouTubeVideoFacts(item.resolvedId);
    factsCache?.set(item.resolvedId, facts);
  }

  if (!facts.ok) {
    return {
      item,
      ok: false,
      category: facts.category ?? 'error',
      status: facts.status,
      actualTitle: facts.actualTitle,
      actualAuthor: facts.actualAuthor,
      actualDurationSec: facts.actualDurationSec,
      error: facts.error
    };
  }

  const metaCheck = matchesDeclaredMetadata(
    item.declaredTitle,
    item.declaredArtist,
    facts.actualTitle,
    facts.actualAuthor
  );

  if (!metaCheck.match) {
    return {
      item,
      ok: false,
      category: metaCheck.category ?? 'mismatch_title',
      status: 200,
      actualTitle: facts.actualTitle,
      actualAuthor: facts.actualAuthor,
      actualDurationSec: facts.actualDurationSec,
      error: metaCheck.reason
    };
  }

  let durationWarning: string | undefined;
  if (
    item.declaredDurationMs &&
    item.declaredDurationMs > 0 &&
    facts.actualDurationSec !== null
  ) {
    const expectedSec = Math.round(item.declaredDurationMs / 1000);
    const diffSec = Math.abs(facts.actualDurationSec - expectedSec);
    if (diffSec > DURATION_WARNING_THRESHOLD_SEC) {
      durationWarning = `duration diff ${diffSec}s (> ${DURATION_WARNING_THRESHOLD_SEC}s): metadata=${expectedSec}s vs youtube=${facts.actualDurationSec}s`;
    }
  }

  return {
    item,
    ok: true,
    category: 'matched',
    status: 200,
    actualTitle: facts.actualTitle,
    actualAuthor: facts.actualAuthor,
    actualDurationSec: facts.actualDurationSec,
    durationWarning
  };
}

async function run() {
  const items: VideoCheckItem[] = [];
  let unplayableCount = 0;

  for (const shelf of ALL_CURATED_SHELVES) {
    for (const track of shelf.tracks) {
      if (track.youtube_id) {
        items.push({
          source: `curatedTrack (${shelf.id})`,
          originalId: track.youtube_id,
          resolvedId: resolveOfficialYouTubeId(track.youtube_id),
          declaredTitle: track.title,
          declaredArtist: track.artist,
          declaredDurationMs: track.duration_ms
        });
      }
    }
  }

  for (const album of CURATED_ALBUMS) {
    for (const track of album.tracks) {
      if (track.provider === 'youtube' && track.provider_track_id) {
        items.push({
          source: `curatedAlbum (${album.release_id} / #${track.track_number})`,
          originalId: track.provider_track_id,
          resolvedId: resolveOfficialYouTubeId(track.provider_track_id),
          declaredTitle: track.title,
          declaredArtist: track.artist,
          declaredDurationMs: track.duration_ms
        });
      } else if (!track.provider_track_id) {
        unplayableCount++;
      }
    }
  }

  for (const [key, mappedId] of Object.entries(OFFICIAL_YOUTUBE_ID_MAP)) {
    const meta = LEGACY_MAP_METADATA[key];
    items.push({
      source: `OFFICIAL_YOUTUBE_ID_MAP [${key}]`,
      originalId: key,
      resolvedId: mappedId,
      declaredTitle: meta?.title ?? `[Mapped: ${key}]`,
      declaredArtist: meta?.artist ?? ''
    });
  }

  console.log(
    `Checking ${items.length} YouTube catalog entries (strict title + artist/channel + embeddable + duration >${DURATION_WARNING_THRESHOLD_SEC}s)...\n`
  );

  const factsCache = new Map<string, RawYouTubeFetch>();
  const results: VideoCheckResult[] = [];

  const batchSize = 8;
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const batchRes = await Promise.all(batch.map((item) => checkVideo(item, factsCache)));
    results.push(...batchRes);
  }

  const matched = results.filter((r) => r.ok);
  const dead = results.filter((r) => !r.ok && r.category === 'dead');
  const embedDisabled = results.filter((r) => !r.ok && r.category === 'embed_disabled');
  const mismatchArtist = results.filter((r) => !r.ok && r.category === 'mismatch_artist');
  const mismatchTitle = results.filter((r) => !r.ok && r.category === 'mismatch_title');
  const errors = results.filter((r) => !r.ok && r.category === 'error');
  const durationWarnings = results.filter((r) => r.ok && Boolean(r.durationWarning));

  for (const r of [...dead, ...embedDisabled, ...mismatchArtist, ...mismatchTitle, ...errors]) {
    console.log(
      `❌ [${r.category.toUpperCase()} / ${r.status}] ${r.item.resolvedId} | ${r.item.source} | "${r.item.declaredTitle}" - ${r.item.declaredArtist} -> ${r.error}`
    );
  }

  if (durationWarnings.length > 0) {
    console.log(`\n--- DURATION ANOMALY WARNINGS (> ${DURATION_WARNING_THRESHOLD_SEC}s) ---`);
    for (const r of durationWarnings) {
      console.log(
        `⚠️ [DURATION_WARN] ${r.item.resolvedId} | ${r.item.source} | "${r.item.declaredTitle}" (${r.item.declaredArtist}) -> ${r.durationWarning}`
      );
    }
  }

  console.log(`\n==================== SUMMARY ====================`);
  console.log(`Total Checked            : ${results.length}`);
  console.log(`Unplayable (No YT ID)    : ${unplayableCount}`);
  console.log(`Matched (Clean OK)       : ${matched.length}`);
  console.log(`MISMATCH_ARTIST          : ${mismatchArtist.length}`);
  console.log(`MISMATCH_TITLE           : ${mismatchTitle.length}`);
  console.log(`Dead (404/Removed)       : ${dead.length}`);
  console.log(`Embed Blocked (101/150)  : ${embedDisabled.length}`);
  console.log(`Network/Other Errors     : ${errors.length}`);
  console.log(`Duration Warnings (>35s) : ${durationWarnings.length}`);
  console.log(`=================================================\n`);

  if (
    dead.length +
      embedDisabled.length +
      mismatchArtist.length +
      mismatchTitle.length +
      errors.length >
    0
  ) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run();
}
