ALTER TABLE dw.lb_dataset_manifests
    ADD COLUMN public_sample jsonb,
    ADD CONSTRAINT lb_public_sample_provenance CHECK (
        public_sample IS NULL OR (
            data_origin = 'public_dataset'
            AND jsonb_typeof(public_sample) = 'object'
            AND COALESCE(public_sample->>'sampling_method' = 'account_prf_by_activity_band_v1', false)
            AND COALESCE(public_sample->>'washout_days' = '14', false)
        )
    );
