CREATE TABLE dw.synthetic_run_manifests (
    run_id uuid PRIMARY KEY,
    dataset_id varchar(64) NOT NULL,
    generator_version text NOT NULL,
    config jsonb NOT NULL,
    output_sha256 text NOT NULL CHECK (output_sha256 ~ '^[a-f0-9]{64}$'),
    ground_truth jsonb NOT NULL,
    observed_dq jsonb NOT NULL,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX synthetic_one_active_run_per_dataset
    ON dw.synthetic_run_manifests(dataset_id) WHERE is_active;

ALTER TABLE dw.synthetic_run_manifests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE dw.synthetic_run_manifests FROM PUBLIC;
