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
}

export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .replace(/['’`]/g, '')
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
  'ft', 'feat', 'featuring', 'x', 'the', 'a', 'an', 'and', 'of', 'in', 'to', 'Topic'
]);

function significantTokens(str: string): string[] {
  return normalizeText(str)
    .split(' ')
    .filter((t) => t.length >= 2 || /^\d+$/.test(t))
    .filter((t) => !STOPWORDS.has(t));
}

function primaryArtistVariants(artist: string): string[] {
  const parts = artist.split(/\s*(?:ft\.?|feat\.?|x|&|,)\s*/i).map((p) => normalizeText(p)).filter(Boolean);
  return parts;
}

// Known official labels / movie / channel aliases or exact matches where channel != artist name
const ARTIST_ALIASES: Record<string, string[]> = {
  'son tung m tp': ['son tung', 'mtp', 'm tp'],
  'vũ.': ['vu', 'thai vu', 'vuofficial'],
  'vu': ['vu', 'thai vu'],
  'tlinh': ['tlinh'],
  'rpt mck': ['mck', 'nghin', 'rpt mck'],
  'hieuthuhai': ['hieuthuhai', 'gerdnang'],
  'grey d': ['grey d', 'st319'],
  'erik': ['erik', 'st319', 'st 319'],
  'duc phuc': ['duc phuc'],
  'hoang dung': ['hoang dung'],
  'phung khanh linh': ['phung khanh linh', 'times records', 'hang dia thoi dai', 'tizh'],
  'phan manh quynh': ['phan manh quynh', 'mat biec', 'galaxy', 'gala'],
  'soobin hoang son': ['soobin', 'spaceboiz', 'spacespeakers', '1989s'],
  'chillies': ['chillies', 'warner music vietnam'],
  'da lab': ['da lab'],
  'den': ['den', 'den vau'],
  'thinh suy': ['thinh suy'],
  'jung kook': ['jungkook', 'jung kook', 'bangtantv', 'hybe'],
  'bts': ['bts', 'bangtantv', 'hybe', 'bighit'],
  'blackpink': ['blackpink', 'yg'],
  'newjeans': ['newjeans', 'hybe', 'ador'],
  'rose': ['rose', 'roses_are_rosie', 'rosie'],
  'le sserafim': ['le sserafim', 'hybe'],
  'aespa': ['aespa', 'smtown'],
  'iu': ['iu', 'dlwlrma', '1thek', 'edam'],
  'lady gaga': ['lady gaga'],
  'the weeknd': ['the weeknd', 'theweeknd'],
  'taylor swift': ['taylor swift', 'taylorswift'],
  'sabrina carpenter': ['sabrina carpenter', 'sabrinacarpenter'],
  'billie eilish': ['billie eilish', 'billieeilish'],
  'doja cat': ['doja cat', 'dojacat'],
  'dua lipa': ['dua lipa', 'dualipa'],
  'bruno mars': ['bruno mars', 'brunomars'],
  'charlie puth': ['charlie puth', 'charlieputh'],
  'the chainsmokers': ['chainsmokers', 'the chainsmokers'],
  'alan walker': ['alan walker', 'alanwalker'],
  'avicii': ['avicii'],
  'calvin harris': ['calvin harris', 'calvinharris'],
  'ed sheeran': ['ed sheeran', 'edsheeran'],
  'madihu': ['madihu'],
  'mono': ['mono', 'mmusic'],
  'jaykii': ['jaykii'],
  'lyly': ['lyly'],
  'vu cat tuong': ['vu cat tuong'],
  'hoang ton': ['hoang ton'],
};

const COVER_JUNK_REGEX = /\b(cover|karaoke|beat\s*chu[aâ]n|instrumental\s*cover|guitar\s*cover|piano\s*cover|speed\s*up|sped\s*up|slowed|reverb|nightcore|remix\s*\d+|1\s*hour|tuy[eể]n\s*t[aậ]p|li[eê]n\s*kh[uú]c|mashup|choreography|dance\s*by|dance\s*cover|lofi\s*ver|8[-\s]?bit|emulation|arcade)\b/i;

function containsWholePhrase(haystack: string, phrase: string): boolean {
  if (!phrase) return false;
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`).test(haystack);
}

export function matchesDeclaredMetadata(
  declaredTitle: string,
  declaredArtist: string,
  actualTitle: string,
  actualAuthor: string
): { match: boolean; reason: string } {
  const actualCombined = normalizeText(`${actualTitle} ${actualAuthor}`);
  const normActualTitle = normalizeText(actualTitle);
  const normActualAuthor = normalizeText(actualAuthor);

  if (COVER_JUNK_REGEX.test(actualTitle) && !COVER_JUNK_REGEX.test(declaredTitle)) {
    return { match: false, reason: `cover/junk detected in actual title "${actualTitle}"` };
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
    if (normActualTitle.includes(candidate)) {
      titleMatched = true;
      break;
    }
    const tokens = significantTokens(candidate);
    if (tokens.length > 0) {
      const matchedCount = tokens.filter((tok) => normActualTitle.includes(tok)).length;
      if (matchedCount / tokens.length >= 0.75 || (tokens.length <= 2 && matchedCount === tokens.length)) {
        titleMatched = true;
        break;
      }
    }
  }

  // Edge case for album titles with exact single-word symbols like "ΔĐĐ", "3D", "24H"
  if (!titleMatched) {
    const normDeclFull = normalizeText(declaredTitle);
    if (normDeclFull && normActualTitle.includes(normDeclFull)) {
      titleMatched = true;
    }
  }

  if (!titleMatched) {
    return { match: false, reason: `title mismatch: expected "${declaredTitle}", got "${actualTitle}"` };
  }

  // Check artist match in either actualAuthor or actualTitle using whole-word phrase matching
  // Also guard against false author matches like "Rose Noir", "Jennie", "Planet Mono", "Loulou*di"
  const artists = primaryArtistVariants(declaredArtist);
  let artistMatched = artists.length === 0;
  for (const art of artists) {
    const aliases = ARTIST_ALIASES[art] ?? [art];
    for (const alias of aliases) {
      if (alias === 'rose' && (normActualAuthor.includes('rose noir') || normActualAuthor.includes('jennie'))) continue;
      if (alias === 'mono' && (actualCombined.includes('planet mono') || normActualAuthor.includes('suite 610') || actualCombined.includes('loulou'))) continue;
      if (containsWholePhrase(actualCombined, alias) || (alias.length >= 5 && actualCombined.replace(/\s+/g, '').includes(alias.replace(/\s+/g, '')))) {
        artistMatched = true;
        break;
      }
    }
    if (artistMatched) break;
  }

  if (!artistMatched) {
    return { match: false, reason: `artist mismatch: expected "${declaredArtist}", got title="${actualTitle}" author="${actualAuthor}"` };
  }

  return { match: true, reason: 'ok' };
}

async function checkVideo(item: VideoCheckItem) {
  const oembedUrl = `https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${item.resolvedId}&format=json`;
  try {
    const res = await fetch(oembedUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
      signal: AbortSignal.timeout(7000)
    });
    if (!res.ok) {
      return {
        item,
        ok: false,
        category: res.status === 401 || res.status === 403 ? 'embed_disabled' : 'dead',
        status: res.status,
        error: `oEmbed HTTP ${res.status}`
      };
    }
    const data = await res.json() as { title?: string; author_name?: string };
    const actualTitle = data.title ?? '';
    const actualAuthor = data.author_name ?? '';

    // Secondary check on watch page for explicit playableInEmbed === false
    let playableInEmbed = true;
    try {
      const watchRes = await fetch(`https://www.youtube.com/watch?v=${item.resolvedId}`, {
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Accept-Language': 'en-US,en;q=0.9' },
        signal: AbortSignal.timeout(7000)
      });
      if (watchRes.ok) {
        const html = await watchRes.text();
        if (/"playableInEmbed"\s*:\s*false/.test(html) || /"status"\s*:\s*"UNPLAYABLE"/.test(html) || /"status"\s*:\s*"ERROR"/.test(html)) {
          playableInEmbed = false;
        }
      }
    } catch {
      // ignore timeout on watch page check, rely on oembed
    }

    if (!playableInEmbed) {
      return {
        item,
        ok: false,
        category: 'embed_disabled' as const,
        status: 150,
        actualTitle,
        actualAuthor,
        error: 'Watch page indicates playableInEmbed=false or UNPLAYABLE (101/150)'
      };
    }

    if (item.source.startsWith('OFFICIAL_YOUTUBE_ID_MAP')) {
      return { item, ok: true, category: 'matched' as const, status: 200, actualTitle, actualAuthor };
    }

    const metaCheck = matchesDeclaredMetadata(item.declaredTitle, item.declaredArtist, actualTitle, actualAuthor);
    if (!metaCheck.match) {
      return {
        item,
        ok: false,
        category: 'mismatch' as const,
        status: 200,
        actualTitle,
        actualAuthor,
        error: metaCheck.reason
      };
    }

    return { item, ok: true, category: 'matched' as const, status: 200, actualTitle, actualAuthor };
  } catch (err) {
    return {
      item,
      ok: false,
      category: 'error' as const,
      status: 0,
      error: (err as Error).message
    };
  }
}

async function run() {
  const items: VideoCheckItem[] = [];

  for (const shelf of ALL_CURATED_SHELVES) {
    for (const track of shelf.tracks) {
      if (track.youtube_id) {
        items.push({
          source: `curatedTrack (${shelf.id})`,
          originalId: track.youtube_id,
          resolvedId: resolveOfficialYouTubeId(track.youtube_id),
          declaredTitle: track.title,
          declaredArtist: track.artist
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
          declaredArtist: track.artist
        });
      }
    }
  }

  for (const [key, mappedId] of Object.entries(OFFICIAL_YOUTUBE_ID_MAP)) {
    items.push({
      source: `OFFICIAL_YOUTUBE_ID_MAP [${key}]`,
      originalId: key,
      resolvedId: mappedId,
      declaredTitle: `[Mapped: ${key}]`,
      declaredArtist: ''
    });
  }

  console.log(`Checking ${items.length} YouTube catalog entries (oEmbed + title/artist match + embeddable)...\n`);

  const cache = new Map<string, Awaited<ReturnType<typeof checkVideo>>>();
  const results: Awaited<ReturnType<typeof checkVideo>>[] = [];

  const batchSize = 8;
  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    const batchRes = await Promise.all(
      batch.map(async (item) => {
        // Deduplicate network check per (resolvedId + declaredTitle + declaredArtist)
        const key = `${item.resolvedId}::${item.declaredTitle}::${item.declaredArtist}`;
        const existing = cache.get(key);
        if (existing) {
          return { ...existing, item };
        }
        const r = await checkVideo(item);
        cache.set(key, r);
        return r;
      })
    );
    results.push(...batchRes);
  }

  const matched = results.filter((r) => r.ok);
  const dead = results.filter((r) => !r.ok && r.category === 'dead');
  const embedDisabled = results.filter((r) => !r.ok && r.category === 'embed_disabled');
  const mismatch = results.filter((r) => !r.ok && r.category === 'mismatch');
  const errors = results.filter((r) => !r.ok && r.category === 'error');

  for (const r of [...dead, ...embedDisabled, ...mismatch, ...errors]) {
    console.log(`❌ [${r.category.toUpperCase()} / ${r.status}] ${r.item.resolvedId} | ${r.item.source} | "${r.item.declaredTitle}" - ${r.item.declaredArtist} -> ${r.error}`);
  }

  console.log(`\n==================== SUMMARY ====================`);
  console.log(`Total Checked       : ${results.length}`);
  console.log(`Matched (Clean OK)  : ${matched.length}`);
  console.log(`Mismatch (Wrong Song): ${mismatch.length}`);
  console.log(`Dead (404/Removed)  : ${dead.length}`);
  console.log(`Embed Blocked (101/150): ${embedDisabled.length}`);
  console.log(`Network/Other Errors: ${errors.length}`);
  console.log(`=================================================\n`);

  if (dead.length + embedDisabled.length + mismatch.length + errors.length > 0) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run();
}
