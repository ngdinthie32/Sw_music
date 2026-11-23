ALTER TABLE app.account_users ADD COLUMN account_class text NOT NULL DEFAULT 'unclassified'
    CHECK (account_class IN ('unclassified', 'external', 'internal', 'test'));

CREATE TABLE app.account_telemetry_consent (
    account_id uuid PRIMARY KEY REFERENCES app.account_users(id) ON DELETE CASCADE,
    policy_version text NOT NULL,
    granted_at timestamptz NOT NULL,
    withdrawn_at timestamptz,
    CHECK (withdrawn_at IS NULL OR withdrawn_at >= granted_at)
);

CREATE TABLE app.account_telemetry_keys (
    account_id uuid NOT NULL REFERENCES app.account_users(id) ON DELETE CASCADE,
    key_version text NOT NULL CHECK (key_version ~ '^[a-z0-9_-]{1,24}$'),
    subject_key text NOT NULL UNIQUE,
    PRIMARY KEY (account_id, key_version),
    CHECK (subject_key ~ ('^' || key_version || ':[a-f0-9]{64}$'))
);

-- Keep a private lookup for old rows that can still be linked to their owner.
CREATE TABLE app.account_legacy_telemetry_plays (
    account_id uuid NOT NULL REFERENCES app.account_users(id) ON DELETE CASCADE,
    play_id uuid NOT NULL,
    PRIMARY KEY (account_id, play_id)
);

ALTER TABLE app.account_telemetry_consent ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.account_telemetry_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.account_legacy_telemetry_plays ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON app.account_telemetry_consent, app.account_telemetry_keys, app.account_legacy_telemetry_plays FROM PUBLIC;

INSERT INTO app.account_legacy_telemetry_plays (account_id, play_id)
SELECT u.id, e.play_id FROM telemetry.events e
JOIN app.account_users u ON u.id::text = e.body->>'user_id'
UNION
SELECT u.id, f.play_id FROM dw.fact_playback f
JOIN app.account_users u ON u.id::text = f.pseudonymous_user_key
ON CONFLICT DO NOTHING;

UPDATE telemetry.events
SET body = (body - 'user_id' - 'pseudonymous_user_id' - 'anonymous_id') || jsonb_build_object('data_origin', 'quarantined')
WHERE body->>'data_origin' = 'real_beta' OR body->>'user_id' IS NOT NULL
   OR play_id IN (SELECT play_id FROM app.account_legacy_telemetry_plays);

ALTER TABLE dw.fact_playback DROP CONSTRAINT fact_playback_data_origin_check;
ALTER TABLE dw.fact_playback ADD CONSTRAINT fact_playback_data_origin_check
    CHECK (data_origin IN ('unknown', 'real_beta', 'internal_dogfood', 'public_dataset', 'synthetic', 'synthetic_fixture', 'quarantined'));

UPDATE dw.fact_playback
SET data_origin = 'quarantined', pseudonymous_user_key = 'unknown'
WHERE data_origin = 'real_beta' OR play_id IN (SELECT play_id FROM app.account_legacy_telemetry_plays);

CREATE INDEX idx_events_analytics_user_key ON telemetry.events ((body->>'analytics_user_key'))
    WHERE body ? 'analytics_user_key';
CREATE INDEX idx_fact_playback_user_key ON dw.fact_playback (pseudonymous_user_key);

CREATE OR REPLACE FUNCTION telemetry.playback_event_origin(body jsonb) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE
RETURN CASE
    WHEN body->>'data_origin' = 'quarantined' THEN 'quarantined'
    WHEN body->>'play_id' = '8f998d82-1b70-47d7-8893-173ef370c005' THEN 'synthetic_fixture'
    WHEN body->'is_synthetic' = 'true'::jsonb THEN
        CASE WHEN body->>'data_origin' = 'synthetic_fixture' THEN 'synthetic_fixture' ELSE 'synthetic' END
    WHEN body->>'data_origin' IN ('synthetic', 'synthetic_fixture', 'public_dataset') THEN 'unknown'
    WHEN body->>'data_origin' = 'real_beta'
         AND body->>'environment' = 'production'
         AND body->>'user_group' = 'external'
         AND body->'is_synthetic' = 'false'::jsonb
         AND body->>'analytics_user_key' ~ '^[a-z0-9_-]{1,24}:[a-f0-9]{64}$'
         AND body->>'user_id' IS NULL THEN 'real_beta'
    WHEN body->>'data_origin' = 'internal_dogfood' AND body->>'user_group' = 'internal_dogfood'
        THEN 'internal_dogfood'
    ELSE 'unknown'
END;

-- Account-row locks ensure consent changes and persistence have a single order.
CREATE FUNCTION app.set_account_telemetry_consent(p_account uuid, p_policy text, p_enabled boolean)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE v_class text;
BEGIN
    SELECT account_class INTO v_class FROM app.account_users WHERE id = p_account FOR UPDATE;
    IF v_class IS NULL THEN RETURN false; END IF;
    IF p_enabled AND v_class <> 'unclassified' THEN
        INSERT INTO app.account_telemetry_consent(account_id, policy_version, granted_at)
        VALUES (p_account, p_policy, clock_timestamp())
        ON CONFLICT (account_id) DO UPDATE SET policy_version = EXCLUDED.policy_version,
            granted_at = EXCLUDED.granted_at, withdrawn_at = NULL
        WHERE account_telemetry_consent.policy_version <> EXCLUDED.policy_version
            OR account_telemetry_consent.withdrawn_at IS NOT NULL;
        RETURN true;
    END IF;
    UPDATE app.account_telemetry_consent SET withdrawn_at = clock_timestamp()
    WHERE account_id = p_account AND withdrawn_at IS NULL;
    RETURN false;
END;
$$;

CREATE FUNCTION app.record_account_telemetry(
    p_account uuid, p_policy text, p_key_version text, p_subject_key text,
    p_events jsonb, p_production boolean
) RETURNS TABLE(accepted integer, duplicates integer, reason text)
LANGUAGE plpgsql AS $$
DECLARE
    v_class text;
    v_granted_at timestamptz;
    v_candidates integer;
    v_inserted integer;
BEGIN
    SELECT account_class INTO v_class FROM app.account_users WHERE id = p_account FOR UPDATE;
    IF v_class IS NULL OR v_class = 'unclassified' THEN
        RETURN QUERY SELECT 0, 0, 'account_not_eligible'::text;
        RETURN;
    END IF;
    SELECT granted_at INTO v_granted_at FROM app.account_telemetry_consent
    WHERE account_id = p_account AND policy_version = p_policy AND withdrawn_at IS NULL;
    IF v_granted_at IS NULL THEN
        RETURN QUERY SELECT 0, 0, 'no_consent'::text;
        RETURN;
    END IF;

    INSERT INTO app.account_telemetry_keys (account_id, key_version, subject_key)
    VALUES (p_account, p_key_version, p_subject_key)
    ON CONFLICT (account_id, key_version) DO NOTHING;
    IF NOT EXISTS (SELECT 1 FROM app.account_telemetry_keys WHERE account_id = p_account
        AND key_version = p_key_version AND subject_key = p_subject_key) THEN
        RETURN QUERY SELECT 0, 0, 'key_version_conflict'::text;
        RETURN;
    END IF;

    WITH candidates AS MATERIALIZED (
        SELECT item FROM jsonb_array_elements(p_events) AS input(item)
        WHERE (item->>'occurred_at')::timestamptz >= v_granted_at
          AND (NOT p_production OR (
            item->'is_synthetic' = 'false'::jsonb
            AND EXISTS (SELECT 1 FROM app.playable_tracks tracks
                WHERE tracks.provider = item->>'provider'
                  AND tracks.provider_track_id = item->>'provider_track_id'
                  AND tracks.analytics_allowed)
          ))
    ), inserted AS (
        INSERT INTO telemetry.events (event_id, play_id, tab_id, sequence_no, occurred_at, body)
        SELECT (item->>'event_id')::uuid, (item->>'play_id')::uuid, (item->>'tab_id')::uuid,
            (item->>'sequence_no')::integer, (item->>'occurred_at')::timestamptz,
            (item - 'user_id' - 'anonymous_id') || jsonb_build_object(
                'environment', CASE WHEN p_production THEN 'production' ELSE 'dev' END,
                'analytics_user_key', p_subject_key,
                'user_group', CASE WHEN p_production AND v_class = 'external' THEN 'external' ELSE 'internal_dogfood' END,
                'data_origin', CASE WHEN item->'is_synthetic' = 'true'::jsonb THEN 'synthetic'
                    WHEN p_production AND v_class = 'external' THEN 'real_beta' ELSE 'internal_dogfood' END
            )
        FROM candidates ON CONFLICT (event_id) DO NOTHING RETURNING event_id
    )
    SELECT (SELECT count(*) FROM candidates)::int, (SELECT count(*) FROM inserted)::int
    INTO v_candidates, v_inserted;
    RETURN QUERY SELECT v_inserted, v_candidates - v_inserted, NULL::text;
END;
$$;

CREATE FUNCTION app.erase_account_telemetry(p_account uuid) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    -- Same transaction lock as the reducer, before the account-row lock.
    PERFORM pg_advisory_xact_lock(383512711, 1);
    PERFORM 1 FROM app.account_users WHERE id = p_account FOR UPDATE;
    UPDATE app.account_telemetry_consent SET withdrawn_at = clock_timestamp()
    WHERE account_id = p_account AND withdrawn_at IS NULL;

    DELETE FROM telemetry.events WHERE
        (body ? 'analytics_user_key' AND body->>'analytics_user_key' IN (
            SELECT subject_key FROM app.account_telemetry_keys WHERE account_id = p_account
        )) OR play_id IN (SELECT play_id FROM app.account_legacy_telemetry_plays WHERE account_id = p_account);
    DELETE FROM dw.fact_playback WHERE pseudonymous_user_key IN (
        SELECT subject_key FROM app.account_telemetry_keys WHERE account_id = p_account
    ) OR play_id IN (SELECT play_id FROM app.account_legacy_telemetry_plays WHERE account_id = p_account);
    DELETE FROM app.account_telemetry_keys WHERE account_id = p_account;
    DELETE FROM app.account_legacy_telemetry_plays WHERE account_id = p_account;
END;
$$;

REVOKE ALL ON FUNCTION app.set_account_telemetry_consent(uuid, text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.record_account_telemetry(uuid, text, text, text, jsonb, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION app.erase_account_telemetry(uuid) FROM PUBLIC;
