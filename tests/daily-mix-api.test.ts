import {expect, it, vi} from 'vitest';
import {createApp} from '../apps/api/src/app';

it('reports the Daily Mix day and refresh boundaries in Vietnam time', async () => {
  const app = createApp({ping: async () => {}, insert: async () => 0});
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-11-20T16:59:59Z'));
  try {
    const before = await app.inject('/api/tracks/daily-mixes');
    expect(before.statusCode).toBe(200);
    expect(before.headers['cache-control']).toBe('no-store');
    expect(before.json()).toMatchObject({
      date: '2026-11-20',
      refreshed_at: '2026-11-19T17:00:00.000Z',
      next_refresh_at: '2026-11-20T17:00:00.000Z',
      cadence: 'daily_midnight_vietnam'
    });
    clock.mockReturnValue(Date.parse('2026-11-20T17:00:00Z'));
    const after = await app.inject('/api/tracks/daily-mixes');
    expect(after.json()).toMatchObject({
      date: '2026-11-21',
      refreshed_at: '2026-11-20T17:00:00.000Z',
      next_refresh_at: '2026-11-21T17:00:00.000Z'
    });
  } finally {
    clock.mockRestore();
    await app.close();
  }
});
