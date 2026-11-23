import {bundledIncompetechStream, type Track} from '@swmusic/contracts';
import {getOpenCatalogTrack} from '../data/openCatalog';
import {isInAppTrack} from './trackSources';

export async function checkTrackAvailability(track: Track, signal?: AbortSignal, apiBaseUrl = ''): Promise<Track | null> {
  if (track.provider === 'youtube') return null;
  const bundledStream = track.provider === 'incompetech' && bundledIncompetechStream(track.id.replace(/^incompetech:/, ''));
  if (track.provider === 'incompetech' && !bundledStream) return getOpenCatalogTrack(track.id) ?? null;
  const params = new URLSearchParams({provider: track.provider ?? 'audius', id: track.id});
  const timeout = AbortSignal.timeout(7000);
  const response = await fetch(`${apiBaseUrl}/api/tracks/availability?${params}`, {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    cache: 'no-store'
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Track availability is unavailable');
  const result = await response.json() as {track: Track};
  if (!result.track || !isInAppTrack(result.track) || !result.track.stream_url || !result.track.license_url) return null;
  if (bundledStream && (result.track.provider !== 'incompetech' || result.track.id !== track.id ||
      result.track.stream_url !== bundledStream)) return null;
  return result.track;
}
