import { z } from 'zod';

z.config({ jitless: true });

export {
  maxYouTubeInputLength,
  parseYouTubeUrl,
  youtubeVideoIdFromUrl,
  youtubeVideoIdPattern,
  OFFICIAL_YOUTUBE_ID_MAP,
  resolveOfficialYouTubeId,
  cleanTrackTitle,
  isMusicTrackCandidate,
  parseDurationSec,
  NON_MUSIC_TITLE_PATTERNS,
  NON_MUSIC_CHANNEL_PATTERNS
} from './youtube.js';

export const endReasons = [
  'natural_end',
  'track_ended',
  'user_next',
  'user_prev',
  'user_previous',
  'track_changed',
  'track_switched',
  'stopped'
] as const;
export type EndReason = typeof endReasons[number];

const incompetechIsrc = /^USUAN[0-9]{7}$/;
const bundledIncompetechIds = new Set([
  'USUAN2300003', 'USUAN2300009', 'USUAN2500001', 'USUAN2500002',
  'USUAN2500003', 'USUAN2300004', 'USUAN2200002', 'USUAN2100030',
  'USUAN1900030', 'USUAN1500076', 'USUAN1500068', 'USUAN1300012',
]);

export function bundledIncompetechStream(isrc: string) {
  return bundledIncompetechIds.has(isrc) ? `/music/incompetech/${isrc}.mp3` : undefined;
}

export function jamendoStreamUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.hostname.endsWith('.jamendo.com') &&
      !url.username && !url.password && !url.port ? url.href : null;
  } catch {
    return null;
  }
}

export const listeningProviders = ['audius', 'jamendo', 'local', 'incompetech'] as const;
export const playbackDataOrigins = ['real_beta', 'internal_dogfood', 'public_dataset', 'synthetic', 'synthetic_fixture', 'unknown'] as const;
export type PlaybackDataOrigin = typeof playbackDataOrigins[number];

export const playbackContextTypes = [
  'home_shelf',
  'search_results',
  'album_detail',
  'playlist',
  'queue_auto',
  'search',
  'list',
  'queue'
] as const;
export type PlaybackContextType = typeof playbackContextTypes[number];

export type PlaybackContext = {
  context_type: PlaybackContextType;
  context_id?: string;
  rank?: number;
};

const milliseconds = z.number().finite().nonnegative().max(86_400_000);
const progress = z.object({position_ms: milliseconds, cumulative_playing_ms: milliseconds}).strict();
const payloads = {
  play_requested: z.object({
    context_type: z.enum(playbackContextTypes),
    context_id: z.string().min(1).max(120).optional(),
    rank: z.number().int().min(1).max(1000).optional(),
    track_duration_ms: milliseconds.positive()
  }).strict(),
  play_started: progress.extend({cumulative_playing_ms:z.literal(0)}),
  play_heartbeat: progress.extend({player_state:z.literal('playing')}),
  play_paused: progress,
  play_resumed: progress.extend({resume_reason:z.enum(['user','buffer','seek'])}),
  seek_completed: z.object({from_ms:milliseconds,to_ms:milliseconds,cumulative_playing_ms:milliseconds}).strict(),
  play_ended: progress.extend({reason:z.enum(endReasons)}),
  playback_error: progress.extend({error_code:z.enum(['aborted','network','decode','unsupported','not_allowed','unknown'])}),
};
export const eventSchema = z.object({
  event_id:z.uuid(), schema_version:z.literal('0.1'),
  occurred_at:z.iso.datetime(), client_monotonic_ms:z.number().finite().nonnegative(),
  tab_id:z.uuid(), sequence_no:z.number().int().positive(), anonymous_id:z.uuid(),
  user_id:z.null(), play_id:z.uuid(), provider:z.enum(listeningProviders), provider_track_id:z.string().min(1).max(120),
  environment:z.enum(['dev','production']), user_group:z.enum(['internal_dogfood','external']), is_synthetic:z.boolean(),
  data_origin:z.enum(playbackDataOrigins).optional(),
  event_type:z.enum(Object.keys(payloads) as [keyof typeof payloads, ...(keyof typeof payloads)[]]),
  payload:z.record(z.string(),z.unknown()),
}).strict().superRefine((event, ctx) => {
  const result = payloads[event.event_type].safeParse(event.payload);
  if (!result.success) ctx.addIssue({code:'custom',path:['payload'],message:'Payload does not match event_type allowlist'});
  if (event.provider === 'local' && !z.uuid().safeParse(event.provider_track_id).success) {
    ctx.addIssue({code:'custom',path:['provider_track_id'],message:'Local tracks require an opaque UUID'});
  }
  if (event.provider === 'jamendo' && !/^\d+$/.test(event.provider_track_id)) {
    ctx.addIssue({code:'custom',path:['provider_track_id'],message:'Jamendo tracks require the numeric provider ID'});
  }
  if (event.provider === 'incompetech' && !incompetechIsrc.test(event.provider_track_id)) {
    ctx.addIssue({code:'custom',path:['provider_track_id'],message:'Incompetech tracks require a canonical ISRC'});
  }
  if (event.data_origin) {
    const synthetic = event.data_origin === 'synthetic' || event.data_origin === 'synthetic_fixture';
    if (synthetic !== event.is_synthetic || event.data_origin === 'public_dataset' || event.data_origin === 'real_beta' ||
        (event.data_origin === 'internal_dogfood' && event.user_group !== 'internal_dogfood')) {
      ctx.addIssue({code:'custom',path:['data_origin'],message:'Origin does not match the unauthenticated event envelope'});
    }
  }
});
export type ListeningEvent = z.infer<typeof eventSchema>;
export type EventType = ListeningEvent['event_type'];
export const batchSchema = z.object({events:z.array(eventSchema).min(1).max(100)}).strict();

export type MusicProvider = 'audius'|'jamendo'|'youtube'|'local'|'incompetech';
export type Track = {
  id:string;title:string;artist:string;duration_ms:number;source_url:string;artwork_url:string|null;streamable:boolean;
  embeddable?:boolean;
  provider?:MusicProvider;
  stream_url?:string;
  youtube_id?:string;
  license_type?:string;
  license_url?:string;
  attribution_text?:string;
  license_checked_at?:string;
  analytics_allowed?:boolean;
  album?:string;
};
export type CuratedShelf = {id:string; title:string; tracks:Track[]};
export type TrackAvailability = {track:Track; stream_url:string; analytics_allowed:boolean};
export type CatalogMatch = {id:string; title:string; artist:string; album:string; url:string};
export type SearchResults = {tracks:Track[]; catalog:CatalogMatch[]; unavailable:Array<'Audius'|'Jamendo'|'iTunes'|'Incompetech'>};

// One play, one page lifecycle only. Callers must group by play_id first.
export function summarizePlay(input: ListeningEvent[], durationMs: number, finalized = true) {
  const dedup = [...new Map(input.map(e => [e.event_id,e])).values()];
  if (new Set(dedup.map(e=>e.play_id)).size > 1 || new Set(dedup.map(e=>e.tab_id)).size > 1) throw new Error('Expected one play and tab');
  const events = dedup.sort((a,b)=>a.sequence_no-b.sequence_no);
  let cumulative = 0, previousMono:number|undefined;
  const rejected:string[] = [];
  const valid:ListeningEvent[] = [];
  for (const event of events) {
    const parsed = eventSchema.safeParse(event);
    const n = Number(event.payload.cumulative_playing_ms ?? 0);
    if (!parsed.success || (previousMono !== undefined && (event.client_monotonic_ms < previousMono || n < cumulative || n-cumulative > event.client_monotonic_ms-previousMono+250))) {
      rejected.push(event.event_id); continue;
    }
    previousMono=event.client_monotonic_ms; cumulative=n; valid.push(event);
  }
  const requested=valid.find(e=>e.event_type==='play_requested');
  const started=valid.find(e=>e.event_type==='play_started');
  const end=valid.find(e=>e.event_type==='play_ended');
  const error=valid.find(e=>e.event_type==='playback_error' && (!started || e.sequence_no>started.sequence_no));
  const effectiveDuration = durationMs > 0 ? durationMs : Number(requested?.payload.track_duration_ms ?? 0);
  const complete=Boolean(started && effectiveDuration>0 && cumulative>=effectiveDuration*0.8);
  const earlySkipThresholdMs = effectiveDuration > 0 ? Math.min(15000, 0.20 * effectiveDuration) : 15000;
  let outcome:string;
  if (!started) outcome=error?'start_error':end?'cancelled_before_start':finalized?'start_unconfirmed':'pending';
  else outcome=error?'error':complete?'complete':end?'stopped_before_complete':'censored';
  return {listened_ms:cumulative,outcome,completed:complete,is_listening_complete:complete,has_playback_error:Boolean(error),
    early_skip:Boolean(started && !complete && end && ['user_next','user_prev','user_previous'].includes(String(end.payload.reason)) && cumulative<earlySkipThresholdMs),
    ttfa_ms:requested&&started?started.client_monotonic_ms-requested.client_monotonic_ms:null,rejected};
}
