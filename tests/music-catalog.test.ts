import {expect, it, vi} from 'vitest';
import {getJamendoGenre} from '../apps/api/src/musicCatalog';

it('imports only matching Jamendo tracks with a supported license and an attributed stream', async () => {
  const approved = {
    id: '42', name: 'Late Show', artist_name: 'Demo Artist', duration: '153',
    audio: 'https://prod-1.storage.jamendo.com/?trackid=42&format=mp32',
    image: 'https://usercontent.jamendo.com/?type=album&id=1',
    shareurl: 'https://www.jamendo.com/track/42/late-show',
    license_ccurl: 'http://creativecommons.org/licenses/by-sa/3.0/'
  };
  const transport = vi.fn(async (_url: URL, _options: RequestInit) => Response.json({
    headers: {status: 'success'}, results: [
      approved,
      {...approved, license_ccurl: 'https://creativecommons.org/licenses/by-nc/4.0/'},
      {...approved, shareurl: 'https://www.jamendo.com/track/43/another-track'},
      {...approved, audio: 'https://cdn.example.test/track.mp3'},
    ]
  }));
  const tracks = await getJamendoGenre(transport as unknown as typeof fetch, 'test-id', 'jazz');
  const [url, options] = transport.mock.calls[0];
  expect(url.searchParams.get('tags')).toBe('jazz');
  expect(url.searchParams.get('groupby')).toBe('artist_id');
  expect(options.redirect).toBe('error');
  expect(tracks).toEqual([expect.objectContaining({
    id: 'jamendo:42', duration_ms: 153_000, license_type: 'CC BY-SA 3.0',
    license_url: 'https://creativecommons.org/licenses/by-sa/3.0/',
    attribution_text: 'Late Show — Demo Artist (Jamendo), CC BY-SA 3.0',
  })]);
});
