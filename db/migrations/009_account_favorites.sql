-- Favorites keep display metadata for mixed sources and legacy video links.
-- Playback still resolves a track against its active source policy.
CREATE TABLE app.account_favorites (
  account_id uuid NOT NULL REFERENCES app.account_users(id) ON DELETE CASCADE,
  track_id text NOT NULL CHECK (track_id ~ '^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,127}$'),
  track jsonb NOT NULL,
  added_order bigint GENERATED ALWAYS AS IDENTITY,
  PRIMARY KEY (account_id, track_id),
  CONSTRAINT account_favorite_track_shape CHECK ((
    jsonb_typeof(track) = 'object' AND track->>'id' = track_id
    AND track->>'provider' IN ('audius', 'jamendo', 'incompetech', 'youtube')
    AND NOT (track ?| ARRAY['localFile', 'stream_url'])
    AND octet_length(track::text) <= 16384
  ) IS TRUE)
);

CREATE INDEX account_favorites_display_order
  ON app.account_favorites (account_id, added_order);

ALTER TABLE app.account_favorites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app.account_favorites FROM PUBLIC;

CREATE FUNCTION app.save_account_favorites(target_account uuid, incoming_tracks jsonb)
RETURNS boolean
LANGUAGE plpgsql VOLATILE
AS $$
DECLARE
  projected_count integer;
BEGIN
  -- Serialize additions for this account. The following count sees committed
  -- additions by the previous holder under PostgreSQL's default isolation.
  PERFORM 1 FROM app.account_users WHERE id = target_account FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;

  -- Snapshot both counts together so a concurrent deletion cannot skew the quota.
  SELECT count(*) + (
    SELECT count(DISTINCT item->>'id')
    FROM jsonb_array_elements(incoming_tracks) AS incoming(item)
    WHERE NOT EXISTS (
      SELECT 1 FROM app.account_favorites AS existing
      WHERE existing.account_id = target_account AND existing.track_id = item->>'id'
    )
  ) INTO projected_count
  FROM app.account_favorites WHERE account_id = target_account;
  IF projected_count > 1000 THEN RETURN FALSE; END IF;

  INSERT INTO app.account_favorites (account_id, track_id, track)
  SELECT target_account, item->>'id', item
  FROM jsonb_array_elements(incoming_tracks) WITH ORDINALITY AS incoming(item, position)
  ORDER BY position
  ON CONFLICT (account_id, track_id) DO NOTHING;
  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION app.save_account_favorites(uuid, jsonb) FROM PUBLIC;
