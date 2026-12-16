import { describe, expect, it } from 'vitest';
import type { Track } from '@swmusic/contracts';
import { ALLOWED_ARTWORK_HOSTS, validateArtworkTargetUrl } from '../../../api/src/artworkProxy';
import {
  albumTracksToAllPlayable,
  CURATED_ALBUMS,
  type AlbumDetailData,
} from '../data/curatedAlbums';
import {
  listCuratedArtistProfiles,
  resolveArtistProfile,
  selectArtistAvatarForSlug,
  splitArtistCredits,
  toArtistSlug,
} from './artistDirectory';

function makeAlbumFixture(
  id: string,
  title: string,
  artist: string,
  coverUrl: string,
): AlbumDetailData {
  return {
    release_id: id,
    release_title: title,
    artist_name: artist,
    release_type: 'album',
    release_date: '2024-01-01',
    cover_url: coverUrl,
    dominant_color_hex: '#121216',
    category: 'vpop',
    total_tracks: 1,
    swmusic_tracks_count: 1,
    total_duration_ms: 200000,
    total_album_plays: 100000,
    max_track_plays: 100000,
    top_track_title: 'Track 1',
    hit_concentration_ratio_pct: 100,
    concentration_tier: 'Tập trung rất cao',
    tracks: [],
  };
}

function makeTrackFixture(
  id: string,
  title: string,
  artist: string,
  artworkUrl: string | null,
  youtubeId = 'zepHPnUDROE',
): Track {
  return {
    id,
    provider: 'youtube',
    youtube_id: youtubeId,
    title,
    artist,
    duration_ms: 200000,
    source_url: `https://www.youtube.com/watch?v=${youtubeId}`,
    artwork_url: artworkUrl,
    streamable: false,
    analytics_allowed: false,
  };
}

describe('artistDirectory — 3-Tier Artist Avatar Priority & Curated Square Album Covers', () => {
  it('enforces Tier 1 (Primary Album idx === 0) > Tier 2 (Primary Track idx === 0) > Tier 3 (Collab Fallback idx > 0)', () => {
    const hostAlbumCover = 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/aa/bb/cc/host.jpg/600x600bb.jpg';
    const ownPrimaryAlbumCover = 'https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/11/22/33/own.jpg/600x600bb.jpg';
    const ownPrimaryYtThumb = 'https://i.ytimg.com/vi/faSVTByG0LQ/hqdefault.jpg';
    const ownPrimarySquareTrackCover = 'https://is2-ssl.mzstatic.com/image/thumb/Music126/v4/44/55/66/single.jpg/600x600bb.jpg';
    const collabHighResSingleCover = 'https://is3-ssl.mzstatic.com/image/thumb/Music126/v4/77/88/99/collab.jpg/600x600bb.jpg';

    // 1. Primary Album (idx === 0) beats featured album & high-res collab tracks
    expect(
      selectArtistAvatarForSlug('bruno-mars', {
        albums: [
          makeAlbumFixture('alb_rosie', 'rosie', 'ROSÉ', hostAlbumCover),
          makeAlbumFixture('alb_24k', '24K Magic', 'Bruno Mars', ownPrimaryAlbumCover),
        ],
        tracks: [
          makeTrackFixture('t1', 'APT.', 'ROSÉ & Bruno Mars', collabHighResSingleCover, 'ekr2nIex040'),
        ],
      }),
    ).toBe(ownPrimaryAlbumCover);

    // 2. Primary Track (idx === 0) with YouTube thumb NEVER gets overwritten by a high-res collab track (idx > 0)
    expect(
      selectArtistAvatarForSlug('tlinh', {
        albums: [makeAlbumFixture('alb_greyd', 'Dự Báo Thời Tiết Hôm Nay Mưa', 'GREY D', hostAlbumCover)],
        tracks: [
          makeTrackFixture('t_collab', 'vaicaunoicokhiennguoithaydoi', 'GREY D ft. tlinh', collabHighResSingleCover, '2iidlwQ-NfU'),
          makeTrackFixture('t_primary', 'Nếu Lúc Đó', 'tlinh ft. 2pillz', ownPrimaryYtThumb, 'fyMgBQioTLo'),
        ],
      }),
    ).toBe(ownPrimaryYtThumb);

    // 3. Within Tier 2 (idx === 0), solo & square high-res cover beats YouTube 4:3 thumbnail
    expect(
      selectArtistAvatarForSlug('wren-evans', {
        tracks: [
          makeTrackFixture('t_yt_collab', 'Collab Song', 'Wren Evans ft. Guest', ownPrimaryYtThumb, 'WRCoRYtiDDQ'),
          makeTrackFixture('t_sq_solo', 'Solo Single', 'Wren Evans', ownPrimarySquareTrackCover, 'zepHPnUDROE'),
        ],
      }),
    ).toBe(ownPrimarySquareTrackCover);

    // 4. Tier 3 guest artist on another artist's primary album falls back to track's own YT thumbnail, never stealing the host's album cover
    expect(
      selectArtistAvatarForSlug('rhymastic', {
        albums: [makeAlbumFixture('alb_tan_mui', 'Tân Mùi', 'Trúc Nhân', hostAlbumCover)],
        tracks: [
          makeTrackFixture('t_guest', 'Về Đi Em', 'Trúc Nhân ft. Rhymastic', hostAlbumCover, '-Ww_TxYfeLA'),
        ],
      }),
    ).toBe('https://i.ytimg.com/vi/-Ww_TxYfeLA/hqdefault.jpg');
  });

  it('resolves Wren Evans, Trúc Nhân, Bruno Mars, and ROSÉ to their own primary album covers without cross-artist bleed', () => {
    const wren = resolveArtistProfile('wren-evans');
    const trucNhan = resolveArtistProfile('truc-nhan');
    const bruno = resolveArtistProfile('bruno-mars');
    const rose = resolveArtistProfile('rose');

    expect(wren.isCurated).toBe(true);
    expect(trucNhan.isCurated).toBe(true);
    expect(wren.avatarUrl).toBeTruthy();
    expect(trucNhan.avatarUrl).toBeTruthy();
    expect(wren.avatarUrl).not.toBe(trucNhan.avatarUrl);
    expect(wren.avatarUrl).toBe(CURATED_ALBUMS.find((a) => a.release_id === 'album_loichoi')?.cover_url);
    expect(trucNhan.avatarUrl).toBe(CURATED_ALBUMS.find((a) => a.release_id === 'album_tan_mui')?.cover_url);

    expect(bruno.isCurated).toBe(true);
    expect(rose.isCurated).toBe(true);
    expect(bruno.avatarUrl).toBeTruthy();
    expect(rose.avatarUrl).toBeTruthy();
    expect(bruno.avatarUrl).not.toBe(rose.avatarUrl);
    expect(bruno.avatarUrl).toBe(CURATED_ALBUMS.find((a) => a.release_id === 'album_24k_magic')?.cover_url);
    expect(rose.avatarUrl).toBe(CURATED_ALBUMS.find((a) => a.release_id === 'album_rosie')?.cover_url);
  });

  it('guarantees zero primary-album cover collisions across all curated artist profiles', () => {
    const profiles = listCuratedArtistProfiles();
    expect(profiles.length).toBeGreaterThan(50);

    const albumCoverOwners = new Map<string, string>();
    for (const album of CURATED_ALBUMS) {
      const ownerName = splitArtistCredits(album.artist_name)[0];
      const ownerSlug = ownerName ? toArtistSlug(ownerName) : '';
      if (album.cover_url && ownerSlug) {
        albumCoverOwners.set(album.cover_url, ownerSlug);
      }
    }

    for (const profile of profiles) {
      if (!profile.avatarUrl) continue;
      const albumOwnerSlug = albumCoverOwners.get(profile.avatarUrl);
      if (albumOwnerSlug) {
        expect(
          profile.slug,
          `Artist "${profile.slug}" must not use primary album cover owned by "${albumOwnerSlug}"`,
        ).toBe(albumOwnerSlug);
      }
    }
  });

  it('validates all 26 curated album covers against artworkProxy HTTPS host allowlist, square format, and YouTube telemetry rules', () => {
    expect(CURATED_ALBUMS).toHaveLength(26);

    for (const album of CURATED_ALBUMS) {
      expect(album.cover_url, `${album.release_id} must have a cover_url`).toBeTruthy();
      const validation = validateArtworkTargetUrl(album.cover_url);
      expect(validation.ok, `${album.release_id} cover_url must pass validateArtworkTargetUrl`).toBe(true);
      if (validation.ok) {
        expect(validation.url.protocol).toBe('https:');
        expect(ALLOWED_ARTWORK_HOSTS.has(validation.url.hostname.toLowerCase())).toBe(true);
      }

      // Zero 4:3 YouTube hqdefault thumbnails or low-res 300x300 Wikipedia PNG covers remain
      expect(album.cover_url).not.toContain('i.ytimg.com');

      if (album.release_id === 'album_citopia') {
        expect(album.cover_url).toBe('https://upload.wikimedia.org/wikipedia/vi/5/59/Citopia.webp');
      } else {
        expect(
          /^https:\/\/is[1-5]-ssl\.mzstatic\.com\/.+\/600x600bb\.jpg$/i.test(album.cover_url),
          `${album.release_id} must use 600x600bb.jpg on mzstatic.com (got ${album.cover_url})`,
        ).toBe(true);
      }

      const playable = albumTracksToAllPlayable(album.tracks, album.cover_url);
      for (const track of playable) {
        if (track.provider === 'youtube' || track.youtube_id) {
          expect(track.analytics_allowed).toBe(false);
          expect(track.streamable).toBe(false);
        }
      }
    }
  });
});
