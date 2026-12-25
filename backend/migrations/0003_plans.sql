-- What happens in the footage, per file and analyser version.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE moments (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    source_sha256 text NOT NULL,
    version text NOT NULL,
    n integer NOT NULL,
    start_ms integer NOT NULL,
    end_ms integer NOT NULL,
    kind text NOT NULL,
    transcript text,
    document jsonb NOT NULL, -- the complete moment
    embedding vector(384) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, source_sha256, version, n)
);

-- Every request and the plan it led to. A plan changes nothing until it is run.
CREATE TABLE plans (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL,
    project_id uuid NOT NULL,
    source_id uuid NOT NULL,
    parent_id uuid REFERENCES plans ON DELETE SET NULL,
    request text NOT NULL,
    answer text NOT NULL DEFAULT '',
    target jsonb NOT NULL,
    studio boolean NOT NULL DEFAULT false,
    planner text NOT NULL,
    note text,
    draft jsonb NOT NULL,
    results jsonb NOT NULL, -- per direction: the cuts and the resulting length
    usage jsonb NOT NULL,
    applied_edl_id uuid REFERENCES edls ON DELETE SET NULL,
    applied_direction integer,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (workspace_id, project_id) REFERENCES projects (workspace_id, id) ON DELETE CASCADE,
    FOREIGN KEY (source_id) REFERENCES sources ON DELETE CASCADE
);
CREATE INDEX ON plans (project_id, created_at);

ALTER TABLE jobs ADD COLUMN plan_id uuid REFERENCES plans ON DELETE SET NULL;
ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check
    CHECK (kind IN ('ingest', 'edit', 'render', 'plan'));

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['moments', 'plans']
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format(
            'CREATE POLICY workspace_isolation ON %I USING (workspace_id = '
            'nullif(current_setting(''app.workspace_id'', true), '''')::uuid)', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO offcut_app', t);
    END LOOP;
END $$;
