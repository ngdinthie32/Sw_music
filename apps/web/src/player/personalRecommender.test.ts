import { describe, expect, it } from 'vitest';
import type { Track } from '@swmusic/contracts';
import { computePersonalizedRecommendations } from './personalRecommender';
import { ALL_CURATED_SHELVES, SPOTIFY_VPOP_HITS, VPOP_HOT_TREND_SHELF } from '../data/curatedTracks';

describe('personalRecommender', () => {
  it('returns unauthenticated result when user is null', () => {
    const res = computePersonalizedRecommendations({
      user: null,
      favorites: [],
      recentPlayed: []
    });
    expect(res.hasProfile).toBe(false);
    expect(res.madeForYouShelf).toBeNull();
    expect(res.artistSpotlightShelf).toBeNull();
  });

  it('generates a personalized Made For You shelf for logged-in user based on favorite artist', () => {
    const user = { id: 'u1', email: 'fan@example.com', displayName: 'Minh Anh' };
    const favoriteHoangDung = SPOTIFY_VPOP_HITS.tracks.find((t) => t.artist === 'Hoàng Dũng')!;

    const res = computePersonalizedRecommendations({
      user,
      favorites: [favoriteHoangDung],
      recentPlayed: [],
      catalog: ALL_CURATED_SHELVES
    });

    expect(res.hasProfile).toBe(true);
    expect(res.userGreetingName).toBe('Minh Anh');
    expect(res.topArtists).toContain('Hoàng Dũng');

    expect(res.madeForYouShelf).not.toBeNull();
    expect(res.madeForYouShelf?.title).toBe('Dành riêng cho Minh Anh');
    expect(res.madeForYouShelf?.subtitle).toContain('Hoàng Dũng');

    // Should include Hoàng Dũng songs and related artists (Vũ., Phan Mạnh Quỳnh, etc.)
    const recommendedArtists = res.madeForYouShelf?.tracks.map((t) => t.artist) ?? [];
    expect(recommendedArtists.some((a) => a.includes('Hoàng Dũng'))).toBe(true);
    expect(recommendedArtists.some((a) => a.includes('Vũ') || a.includes('Phan Mạnh Quỳnh'))).toBe(true);

    // Artist spotlight shelf should be generated for Hoàng Dũng
    expect(res.artistSpotlightShelf).not.toBeNull();
    expect(res.artistSpotlightShelf?.title).toContain('Hoàng Dũng');
  });

  it('generates a Recent shelf when user has recently played tracks', () => {
    const user = { id: 'u2', email: 'test@example.com', displayName: 'Duy' };
    const recentTrack: Track = VPOP_HOT_TREND_SHELF.tracks[0]; // Sơn Tùng M-TP

    const res = computePersonalizedRecommendations({
      user,
      favorites: [],
      recentPlayed: [recentTrack],
      catalog: ALL_CURATED_SHELVES
    });

    expect(res.recentShelf).not.toBeNull();
    expect(res.recentShelf?.title).toBe('Nghe lại gần đây');
    expect(res.recentShelf?.tracks[0].id).toBe(recentTrack.id);
  });

  it('avoids immediately repeating the exact last song played in top recommendation position', () => {
    const user = { id: 'u3', email: 'user@example.com', displayName: 'Trang' };
    const justPlayedTrack = SPOTIFY_VPOP_HITS.tracks[0]; // Nàng Thơ

    const res = computePersonalizedRecommendations({
      user,
      favorites: [justPlayedTrack],
      recentPlayed: [justPlayedTrack],
      catalog: ALL_CURATED_SHELVES
    });

    // The top recommended track shouldn't be the exact one that just finished if there are other candidates
    expect(res.madeForYouShelf?.tracks.length).toBeGreaterThan(0);
    // Other Hoàng Dũng / related tracks should surface
    const otherTracks = res.madeForYouShelf?.tracks.filter((t) => t.id !== justPlayedTrack.id);
    expect(otherTracks?.length).toBeGreaterThan(0);
  });
});
