import pg from 'pg';
import {summarizePlay,type ListeningEvent} from '@swmusic/contracts';
const pool=new pg.Pool({connectionString:process.env.DATABASE_URL??'postgresql://swmusic:swmusic_local_only@127.0.0.1:54329/swmusic'});
try{
  const r=await pool.query(`SELECT e.body, p.data_origin FROM telemetry.events e
    JOIN analytics.play_candidates p USING (play_id) ORDER BY e.play_id, e.sequence_no`);
  const groups = new Map<string, {events: ListeningEvent[]; origin: string}>();
  for (const row of r.rows) {
    const event = row.body as ListeningEvent;
    const group = groups.get(event.play_id);
    if (group) group.events.push(event);
    else groups.set(event.play_id, {events: [event], origin: row.data_origin});
  }
  const report = [...groups.values()].map(({events, origin}) => ({
    play_id: events[0].play_id, user_group: events[0].user_group, data_origin: origin,
    ...summarizePlay(events, Number(events.find((event) => event.event_type === 'play_requested')?.payload.track_duration_ms ?? 0))
  }));
  // Local stdout only. Do not publish IDs or raw events in public reports.
  console.log(JSON.stringify({scope:'dev only; not business findings',plays:report},null,2));
}finally{await pool.end();}
