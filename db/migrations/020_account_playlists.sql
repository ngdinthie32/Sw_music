-- db/migrations/020_account_playlists.sql
-- 1. Retire unreferenced legacy tables from 001_initial.sql (verified 0 live references across repo)
DROP TABLE IF EXISTS app.playlist_items;
DROP TABLE IF EXISTS app.favorites;
DROP TABLE IF EXISTS app.playlists;
DROP TABLE IF EXISTS app.tracks;

-- 2. Account-scoped Personal Playlists & Items with RLS and hard storage quotas
CREATE TABLE app.account_playlists (
  account_id uuid NOT NULL REFERENCES app.account_users(id) ON DELETE CASCADE,
  playlist_id text NOT NULL CHECK (playlist_id ~ '^[a-zA-Z0-9][a-zA-Z0-9:_-]{0,127}$'),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120 AND char_length(btrim(name)) >= 1),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  sort_order integer NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  created_order bigint GENERATED ALWAYS AS IDENTITY,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, playlist_id)
);

CREATE INDEX account_playlists_display_order
  ON app.account_playlists (account_id, sort_order, created_order);

CREATE TABLE app.account_playlist_items (
  account_id uuid NOT NULL,
  playlist_id text NOT NULL,
  position integer NOT NULL CHECK (position >= 0 AND position < 500),
  item_id text NOT NULL CHECK (item_id ~ '^[a-zA-Z0-9_-][a-zA-Z0-9:_-]{0,127}$'),
  track_json jsonb NOT NULL,
  PRIMARY KEY (account_id, playlist_id, position),
  FOREIGN KEY (account_id, playlist_id)
    REFERENCES app.account_playlists(account_id, playlist_id) ON DELETE CASCADE,
  CONSTRAINT account_playlist_item_shape CHECK ((
    jsonb_typeof(track_json) = 'object'
    AND track_json->>'id' = item_id
    AND track_json->>'provider' IN ('audius', 'jamendo', 'incompetech', 'youtube')
    AND NOT (track_json ? 'localFile')
    AND (
      track_json->>'provider' <> 'youtube'
      OR (
        track_json->'streamable' = 'false'::jsonb
        AND track_json->'analytics_allowed' = 'false'::jsonb
        AND NOT (track_json ? 'stream_url')
      )
    )
    AND octet_length(track_json::text) <= 16384
  ) IS TRUE)
);

ALTER TABLE app.account_playlists ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.account_playlist_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app.account_playlists, app.account_playlist_items FROM PUBLIC;

-- 3. DB-level hard cap triggers (enforce <= 100 playlists/account and <= 500 items/playlist even on direct INSERT)
CREATE FUNCTION app.enforce_account_playlists_quota()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  existing_count integer;
BEGIN
  PERFORM 1 FROM app.account_users WHERE id = NEW.account_id FOR NO KEY UPDATE;
  SELECT count(*) INTO existing_count
  FROM app.account_playlists
  WHERE account_id = NEW.account_id;

  IF existing_count >= 100 THEN
    RAISE EXCEPTION 'account_playlists_limit_exceeded'
      USING ERRCODE = '23514', CONSTRAINT = 'account_playlists_max_100';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_account_playlists_quota
  BEFORE INSERT ON app.account_playlists
  FOR EACH ROW
  EXECUTE FUNCTION app.enforce_account_playlists_quota();

REVOKE ALL ON FUNCTION app.enforce_account_playlists_quota() FROM PUBLIC;

-- 4. Atomic single-playlist create / update / restore helper with row locking
CREATE FUNCTION app.save_account_playlist(
  target_account uuid,
  target_playlist_id text,
  write_mode text,
  target_name text,
  target_description text,
  incoming_items jsonb,
  target_index integer DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql VOLATILE
AS $$
DECLARE
  playlist_exists boolean;
  current_count integer;
  next_sort integer;
BEGIN
  PERFORM 1 FROM app.account_users WHERE id = target_account FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RETURN 'account_not_found';
  END IF;

  IF incoming_items IS NOT NULL THEN
    IF jsonb_typeof(incoming_items) <> 'array' THEN
      RETURN 'invalid_items';
    END IF;
    IF jsonb_array_length(incoming_items) > 500 THEN
      RETURN 'items_limit';
    END IF;
  END IF;

  PERFORM 1
  FROM app.account_playlists
  WHERE account_id = target_account AND playlist_id = target_playlist_id
  FOR NO KEY UPDATE;
  playlist_exists := FOUND;

  IF write_mode = 'update' AND NOT playlist_exists THEN
    RETURN 'not_found';
  END IF;

  IF NOT playlist_exists THEN
    SELECT count(*) INTO current_count
    FROM app.account_playlists
    WHERE account_id = target_account;

    IF current_count >= 100 THEN
      RETURN 'playlists_limit';
    END IF;

    IF target_index IS NOT NULL AND target_index >= 0 THEN
      WITH ordered AS (
        SELECT playlist_id, (row_number() OVER (ORDER BY sort_order ASC, created_order ASC) - 1)::integer AS idx
        FROM app.account_playlists
        WHERE account_id = target_account
      )
      UPDATE app.account_playlists AS p
      SET sort_order = CASE WHEN ordered.idx >= target_index THEN ordered.idx + 1 ELSE ordered.idx END
      FROM ordered
      WHERE p.account_id = target_account AND p.playlist_id = ordered.playlist_id;
      next_sort := LEAST(target_index, current_count);
    ELSE
      SELECT COALESCE(max(sort_order) + 1, 0) INTO next_sort
      FROM app.account_playlists
      WHERE account_id = target_account;
    END IF;

    INSERT INTO app.account_playlists (account_id, playlist_id, name, description, sort_order)
    VALUES (
      target_account,
      target_playlist_id,
      target_name,
      COALESCE(target_description, ''),
      next_sort
    );
  ELSE
    UPDATE app.account_playlists
    SET
      name = COALESCE(target_name, name),
      description = COALESCE(target_description, description),
      updated_at = now()
    WHERE account_id = target_account AND playlist_id = target_playlist_id;
  END IF;

  IF incoming_items IS NOT NULL THEN
    DELETE FROM app.account_playlist_items
    WHERE account_id = target_account AND playlist_id = target_playlist_id;

    INSERT INTO app.account_playlist_items (account_id, playlist_id, position, item_id, track_json)
    SELECT target_account, target_playlist_id, (ord - 1)::integer, item->>'id', item
    FROM jsonb_array_elements(incoming_items) WITH ORDINALITY AS incoming(item, ord)
    ORDER BY ord;
  END IF;

  RETURN 'ok';
END;
$$;

REVOKE ALL ON FUNCTION app.save_account_playlist(uuid, text, text, text, text, jsonb, integer) FROM PUBLIC;

-- 5. Atomic one-time batch import from localStorage
CREATE FUNCTION app.import_account_playlists(
  target_account uuid,
  incoming_playlists jsonb
)
RETURNS text
LANGUAGE plpgsql VOLATILE
AS $$
DECLARE
  projected_count integer;
  base_sort integer;
  pl jsonb;
  pl_ord bigint;
  pl_id text;
  pl_items jsonb;
BEGIN
  PERFORM 1 FROM app.account_users WHERE id = target_account FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    RETURN 'account_not_found';
  END IF;

  IF incoming_playlists IS NULL OR jsonb_typeof(incoming_playlists) <> 'array' THEN
    RETURN 'invalid_playlists';
  END IF;

  SELECT count(*) + (
    SELECT count(DISTINCT entry->>'id')
    FROM jsonb_array_elements(incoming_playlists) AS incoming(entry)
    WHERE NOT EXISTS (
      SELECT 1 FROM app.account_playlists AS existing
      WHERE existing.account_id = target_account AND existing.playlist_id = entry->>'id'
    )
  ) INTO projected_count
  FROM app.account_playlists
  WHERE account_id = target_account;

  IF projected_count > 100 THEN
    RETURN 'playlists_limit';
  END IF;

  FOR pl IN SELECT value FROM jsonb_array_elements(incoming_playlists) LOOP
    pl_items := COALESCE(pl->'videos', '[]'::jsonb);
    IF jsonb_typeof(pl_items) <> 'array' OR jsonb_array_length(pl_items) > 500 THEN
      RETURN 'items_limit';
    END IF;
  END LOOP;

  SELECT COALESCE(max(sort_order) + 1, 0) INTO base_sort
  FROM app.account_playlists
  WHERE account_id = target_account;

  FOR pl, pl_ord IN SELECT value, ordinality FROM jsonb_array_elements(incoming_playlists) WITH ORDINALITY LOOP
    pl_id := pl->>'id';
    IF NOT EXISTS (
      SELECT 1 FROM app.account_playlists
      WHERE account_id = target_account AND playlist_id = pl_id
    ) THEN
      INSERT INTO app.account_playlists (account_id, playlist_id, name, description, sort_order)
      VALUES (
        target_account,
        pl_id,
        pl->>'name',
        COALESCE(pl->>'description', ''),
        base_sort + (pl_ord - 1)::integer
      );

      pl_items := COALESCE(pl->'videos', '[]'::jsonb);
      INSERT INTO app.account_playlist_items (account_id, playlist_id, position, item_id, track_json)
      SELECT target_account, pl_id, (ord - 1)::integer, item->>'id', item
      FROM jsonb_array_elements(pl_items) WITH ORDINALITY AS incoming(item, ord)
      ORDER BY ord;
    END IF;
  END LOOP;

  RETURN 'ok';
END;
$$;

REVOKE ALL ON FUNCTION app.import_account_playlists(uuid, jsonb) FROM PUBLIC;
