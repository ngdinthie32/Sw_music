import type { Track } from '@swmusic/contracts';

export interface OptionalOnlineAlbumItem {
  id: string;
  playlistId?: string;
  title: string;
  artist: string;
  artwork_url: string | null;
  track_count?: number;
  source_url: string;
  provider?: 'youtube';
}

export interface OptionalSearchResult {
  items: Track[];
  albums: OptionalOnlineAlbumItem[];
}

export interface OptionalSearchContext {
  query: string;
  fallbackRequested: boolean;
  fetcher: typeof fetch;
  signal?: AbortSignal;
}

export interface OptionalArtistRadarContext {
  artist: string;
  variantBucket: number;
  fetcher: typeof fetch;
  signal?: AbortSignal;
}

/**
 * Neutral extension contract for optional online catalog & artist-radar providers.
 * On the public compliant profile (`develop` / `main`), the default adapter is a no-op
 * returning `null` and makes zero outbound requests.
 */
export interface OptionalSearchAdapter {
  readonly enabled?: boolean;
  searchYouTubeFallback(ctx: OptionalSearchContext): Promise<OptionalSearchResult | null>;
  fetchArtistRadarTracks(ctx: OptionalArtistRadarContext): Promise<Track[] | null>;
}

export const defaultOptionalSearchAdapter: OptionalSearchAdapter = {
  enabled: false,
  async searchYouTubeFallback() {
    return null;
  },
  async fetchArtistRadarTracks() {
    return null;
  },
};
