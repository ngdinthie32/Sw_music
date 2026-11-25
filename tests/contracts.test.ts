import {describe,it,expect} from 'vitest';
import {readFileSync,readdirSync} from 'node:fs';
import {eventSchema, isMusicTrackCandidate, summarizePlay, type ListeningEvent} from '@swmusic/contracts';
describe('event fixtures',()=>{
  for(const file of readdirSync('tests/fixtures').filter(n=>n.endsWith('.json'))){
    const fixture=JSON.parse(readFileSync(`tests/fixtures/${file}`,'utf8')) as {events:ListeningEvent[];expected:Record<string,unknown>};
    it(file,()=>{for(const event of fixture.events)expect(eventSchema.safeParse(event).success).toBe(true);expect(summarizePlay(fixture.events,180000)).toMatchObject(fixture.expected);});
  }
  it('rejects user IDs claimed by browser and payload secrets',()=>{
    const fixture=JSON.parse(readFileSync('tests/fixtures/F1.json','utf8'));
    expect(eventSchema.safeParse({...fixture.events[0],user_id:crypto.randomUUID()}).success).toBe(false);
    expect(eventSchema.safeParse({...fixture.events[0],payload:{...fixture.events[0].payload,token:'secret'}}).success).toBe(false);
  });
  it('expects a canonical ISRC for Incompetech telemetry', () => {
    const fixture = JSON.parse(readFileSync('tests/fixtures/F1.json', 'utf8'));
    const event = {...fixture.events[0], provider: 'incompetech', provider_track_id: 'USUAN2500001'};
    expect(eventSchema.safeParse(event).success).toBe(true);
    expect(eventSchema.safeParse({...event, provider_track_id: 'incompetech:USUAN2500001'}).success).toBe(false);
  });
  it('validates dynamic context_type and classifies user_prev as early_skip correctly', () => {
    const fixture = JSON.parse(readFileSync('tests/fixtures/F1.json', 'utf8'));
    const baseEvent = fixture.events[0];

    const reqEvent = {
      ...baseEvent,
      payload: { context_type: 'home_shelf', context_id: 'trending_shelf', track_duration_ms: 180000 }
    };
    expect(eventSchema.safeParse(reqEvent).success).toBe(true);

    const startEvent = {
      ...baseEvent,
      event_id: crypto.randomUUID(),
      event_type: 'play_started',
      sequence_no: 2,
      client_monotonic_ms: 500,
      payload: { position_ms: 0, cumulative_playing_ms: 0 }
    };
    const endEvent = {
      ...baseEvent,
      event_id: crypto.randomUUID(),
      event_type: 'play_ended',
      sequence_no: 3,
      client_monotonic_ms: 8500,
      payload: { position_ms: 8000, cumulative_playing_ms: 8000, reason: 'user_prev' }
    };

    const summary = summarizePlay([reqEvent, startEvent, endEvent], 180000);
    expect(summary.listened_ms).toBe(8000);
    expect(summary.early_skip).toBe(true);
    expect(summary.is_listening_complete).toBe(false);
  });
  it('prioritizes completed over early_skip on short tracks under 15s', () => {
    const fixture = JSON.parse(readFileSync('tests/fixtures/F1.json', 'utf8'));
    const baseEvent = fixture.events[0];
    const shortDurationMs = 10000; // 10s track

    const reqEvent = {
      ...baseEvent,
      payload: { context_type: 'home_shelf', track_duration_ms: shortDurationMs }
    };
    const startEvent = {
      ...baseEvent,
      event_id: crypto.randomUUID(),
      event_type: 'play_started',
      sequence_no: 2,
      client_monotonic_ms: 200,
      payload: { position_ms: 0, cumulative_playing_ms: 0 }
    };
    // Listened for 8500ms (85% of 10s) then clicked user_next
    const endEvent = {
      ...baseEvent,
      event_id: crypto.randomUUID(),
      event_type: 'play_ended',
      sequence_no: 3,
      client_monotonic_ms: 8700,
      payload: { position_ms: 8500, cumulative_playing_ms: 8500, reason: 'user_next' }
    };

    const summary = summarizePlay([reqEvent, startEvent, endEvent], shortDurationMs);
    expect(summary.listened_ms).toBe(8500);
    expect(summary.completed).toBe(true);
    expect(summary.early_skip).toBe(false); // Must not be classified as early_skip because completed takes precedence
    expect(summary.outcome).toBe('complete');
  });

  it('allows legitimate songs like Nấu Ăn Cho Em while blocking explicit non-music content', () => {
    expect(isMusicTrackCandidate({ title: 'Nấu Ăn Cho Em', channel: 'Đen Vâu Official', durationSec: 270 })).toBe(true);
    expect(isMusicTrackCandidate({ title: 'Tâm Sự Với Người Lạ', channel: 'Tiên Cookie', durationSec: 230 })).toBe(true);
    expect(isMusicTrackCandidate({ title: 'Báo Thức', channel: 'Indie Artist', durationSec: 195 })).toBe(true);

    expect(isMusicTrackCandidate({ title: 'Hướng Dẫn Nấu Ăn Ngon Tại Nhà', channel: 'Bếp Nhà', durationSec: 300 })).toBe(false);
    expect(isMusicTrackCandidate({ title: 'Radio Tâm Sự Đêm Khuya', channel: 'Tâm Sự', durationSec: 300 })).toBe(false);
    expect(isMusicTrackCandidate({ title: 'Lễ Hội Truyền Thống Quê Hương', channel: 'VTV4', durationSec: 300 })).toBe(false);
    expect(isMusicTrackCandidate({ title: 'Bản tin tối nay', channel: 'Báo Thanh Niên', durationSec: 240 })).toBe(false);
  });
});
