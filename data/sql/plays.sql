-- Initial diagnostic view; only schema-validated events enter the collector.
-- This is a RAW candidate, not the validated business metric. Use the reducer
-- for monotonic checks/outcomes; MAX alone can accept impossible counters.
BEGIN;

DROP VIEW IF EXISTS analytics.play_candidates;

create or replace view analytics.play_candidates as
select play_id,
  min(occurred_at) as first_event_at,
  max(coalesce((body->'payload'->>'cumulative_playing_ms')::double precision,0)) as raw_max_listened_ms,
  count(*) as event_count,
  bool_or(body->>'event_type'='play_started') as observed_start,
  min(body->>'user_group') as user_group,
  min(body->>'environment') as environment,
  CASE WHEN COUNT(DISTINCT telemetry.playback_event_origin(body)) = 1
    THEN MAX(telemetry.playback_event_origin(body))
    ELSE 'unknown'
  END AS data_origin
from telemetry.events group by play_id;

REVOKE ALL ON analytics.play_candidates FROM PUBLIC;

COMMIT;
