-- The former generator wrote outcome flags directly into the warehouse.
-- Rows without raw-event evidence and without an active run's ownership cannot
-- be replayed or checked against ground truth. Preserve those rows under the
-- quarantined origin so they are excluded from ordinary synthetic aggregates.
UPDATE dw.fact_playback f
SET data_origin = 'quarantined', updated_at = now()
WHERE f.data_origin = 'synthetic'
  AND NOT EXISTS (
      SELECT 1 FROM telemetry.events e WHERE e.play_id = f.play_id
  )
  AND NOT EXISTS (
      SELECT 1
      FROM dw.synthetic_run_manifests run
      WHERE run.is_active
        AND f.context_id LIKE 'synthetic:' || run.run_id::text || ':%'
  );
