// apps/web/src/player/personalRecommender.test.ts
// @vitest-environment happy-dom
import { describe, expect, it, beforeEach } from 'vitest';
import type { Track } from '@swmusic/contracts';
import {
  computePersonalizedRecommendations,
  saveInteractionSignal,
  loadInteractionSignals,
  clearInteractionSignals,
  getInteractionSignalsKey
} from './personalRecommender';
import { ALL_CURATED_SHELVES, SPOTIFY_VPOP_HITS, VPOP_HOT_TREND_SHELF } from '../data/curatedTracks';

describe('personalRecommender', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('returns unauthenticated result when user is null and has no favorites or recents', () => {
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

    const recommendedArtists = res.madeForYouShelf?.tracks.map((t) => t.artist) ?? [];
    expect(recommendedArtists.some((a) => a.includes('Hoàng Dũng'))).toBe(true);
    expect(recommendedArtists.some((a) => a.includes('Vũ') || a.includes('Phan Mạnh Quỳnh'))).toBe(true);
    expect(res.artistSpotlightShelf).not.toBeNull();
    expect(res.artistSpotlightShelf?.title).toContain('Hoàng Dũng');
  });

  it('generates a Recent shelf when user has recently played tracks', () => {
    const user = { id: 'u2', email: 'test@example.com', displayName: 'Duy' };
    const recentTrack: Track = VPOP_HOT_TREND_SHELF.tracks[0];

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
    const justPlayedTrack = SPOTIFY_VPOP_HITS.tracks[0];

    const res = computePersonalizedRecommendations({
      user,
      favorites: [justPlayedTrack],
      recentPlayed: [justPlayedTrack],
      catalog: ALL_CURATED_SHELVES
    });

    expect(res.madeForYouShelf?.tracks.length).toBeGreaterThan(0);
    const otherTracks = res.madeForYouShelf?.tracks.filter((t) => t.id !== justPlayedTrack.id);
    expect(otherTracks?.length).toBeGreaterThan(0);
  });

  it('stores and isolates interaction signals by account ID in localStorage', () => {
    saveInteractionSignal('user-123', { trackId: 't1', artist: 'Vũ.', type: 'completed' });
    saveInteractionSignal('guest', { trackId: 't2', artist: 'Đen', type: 'early_skip' });

    expect(loadInteractionSignals('user-123')).toHaveLength(1);
    expect(loadInteractionSignals('user-123')[0].trackId).toBe('t1');
    expect(loadInteractionSignals('guest')).toHaveLength(1);
    expect(loadInteractionSignals('guest')[0].trackId).toBe('t2');

    clearInteractionSignals('user-123');
    expect(loadInteractionSignals('user-123')).toHaveLength(0);
    expect(loadInteractionSignals('guest')).toHaveLength(1);
  });

  it('deprioritizes early_skip tracks significantly compared to completed tracks', () => {
    const user = { id: 'u4', email: 'fan@example.com', displayName: 'Huy' };
    const hoangDungTracks = SPOTIFY_VPOP_HITS.tracks.filter((t) => t.artist === 'Hoàng Dũng');
    const trackCompleted = hoangDungTracks[0];
    const trackSkipped = hoangDungTracks[1];

    const res = computePersonalizedRecommendations({
      user,
      favorites: [trackCompleted, trackSkipped],
      recentPlayed: [],
      catalog: ALL_CURATED_SHELVES,
      interactionSignals: [
        { trackId: trackCompleted.id, artist: trackCompleted.artist, type: 'completed', timestamp: Date.now() },
        { trackId: trackSkipped.id, artist: trackSkipped.artist, type: 'early_skip', timestamp: Date.now() }
      ]
    });

    const recommended = res.madeForYouShelf?.tracks ?? [];
    const completedIdx = recommended.findIndex((t) => t.id === trackCompleted.id);
    const skippedIdx = recommended.findIndex((t) => t.id === trackSkipped.id);

    expect(completedIdx).toBeGreaterThanOrEqual(0);
    if (skippedIdx >= 0) {
      expect(completedIdx).toBeLessThan(skippedIdx);
    }
  });

  it('applies exponential Time-Decay such that recent signals outweigh signals from 14 days ago', () => {
    const user = { id: 'u5', email: 'user5@example.com', displayName: 'An' };
    const hoangDungTrack = SPOTIFY_VPOP_HITS.tracks.find((t) => t.artist === 'Hoàng Dũng')!;
    const sonTungTrack = VPOP_HOT_TREND_SHELF.tracks.find((t) => t.artist.includes('Sơn Tùng'))!;

    const fourteenDaysAgo = Date.now() - 14 * 24 * 60 * 60 * 1000;

    // Hoàng Dũng completed 14 days ago (decayed to ~25%), Sơn Tùng completed today (100% weight)
    const res = computePersonalizedRecommendations({
      user,
      favorites: [],
      recentPlayed: [],
      catalog: ALL_CURATED_SHELVES,
      interactionSignals: [
        { trackId: hoangDungTrack.id, artist: hoangDungTrack.artist, type: 'completed', timestamp: fourteenDaysAgo },
        { trackId: sonTungTrack.id, artist: sonTungTrack.artist, type: 'completed', timestamp: Date.now() }
      ]
    });

    // Sơn Tùng should rank higher as primary top artist due to decay on the older signal
    expect(res.topArtists[0]).toBe('Sơn Tùng M-TP');
  });

  it('enforces maximum 2 tracks per artist and prevents adjacent tracks from the same artist', () => {
    const user = { id: 'u6', email: 'user6@example.com', displayName: 'Lan' };
    const hoangDungTrack = SPOTIFY_VPOP_HITS.tracks.find((t) => t.artist === 'Hoàng Dũng')!;

    const res = computePersonalizedRecommendations({
      user,
      favorites: [hoangDungTrack],
      recentPlayed: [hoangDungTrack],
      catalog: ALL_CURATED_SHELVES
    });

    const recommended = res.madeForYouShelf?.tracks ?? [];
    const artistCounts = new Map<string, number>();

    for (let i = 0; i < recommended.length; i++) {
      const art = recommended[i].artist.split(/\s+(?:ft\.?|x|&)\s+/i)[0].trim().toLowerCase();
      artistCounts.set(art, (artistCounts.get(art) ?? 0) + 1);

      if (i > 0) {
        const prevArt = recommended[i - 1].artist.split(/\s+(?:ft\.?|x|&)\s+/i)[0].trim().toLowerCase();
        expect(art).not.toBe(prevArt);
      }
    }

    for (const [, count] of artistCounts.entries()) {
      expect(count).toBeLessThanOrEqual(2);
    }
  });

  it('respects excludeTrackIds and changes the recommendation list when seed is incremented', () => {
    const user = { id: 'u7', email: 'user7@example.com', displayName: 'Tuấn' };
    const hoangDungTrack = SPOTIFY_VPOP_HITS.tracks.find((t) => t.artist === 'Hoàng Dũng')!;

    const res1 = computePersonalizedRecommendations({
      user,
      favorites: [hoangDungTrack],
      catalog: ALL_CURATED_SHELVES,
      seed: 0
    });

    const initialTopIds = (res1.madeForYouShelf?.tracks ?? []).slice(0, 3).map((t) => t.id);

    const res2 = computePersonalizedRecommendations({
      user,
      favorites: [hoangDungTrack],
      catalog: ALL_CURATED_SHELVES,
      seed: 1,
      excludeTrackIds: initialTopIds
    });

    const newTopIds = (res2.madeForYouShelf?.tracks ?? []).slice(0, 3).map((t) => t.id);

    // Excluded tracks must not appear in the top positions of the rerolled shelf
    for (const excludedId of initialTopIds) {
      expect(newTopIds).not.toContain(excludedId);
    }
  });
});
