-- One edit can be rendered in several shapes and formats.
ALTER TABLE renders
    ADD COLUMN job_id uuid REFERENCES jobs ON DELETE SET NULL,
    ADD COLUMN aspect text NOT NULL DEFAULT 'source',
    ADD COLUMN codec text NOT NULL DEFAULT 'h264';

-- Things the person should know about a job that succeeded.
ALTER TABLE jobs ADD COLUMN notes text[] NOT NULL DEFAULT '{}';
ALTER TABLE jobs DROP CONSTRAINT jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check
    CHECK (kind IN ('ingest', 'edit', 'render', 'plan', 'reframe', 'shorts', 'export'));

-- Parts of a long video that could stand alone. Scores are estimates, not predictions.
CREATE TABLE shorts_candidates (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    project_id uuid NOT NULL REFERENCES projects ON DELETE CASCADE,
    source_id uuid NOT NULL REFERENCES sources ON DELETE CASCADE,
    batch uuid NOT NULL, -- candidates found together
    rank int NOT NULL,
    document jsonb NOT NULL, -- brain.shorts.Candidate
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON shorts_candidates (project_id, created_at DESC);

-- Projects for other editors.
CREATE TABLE exports (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    edl_id uuid NOT NULL REFERENCES edls ON DELETE CASCADE,
    job_id uuid REFERENCES jobs ON DELETE SET NULL,
    status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'succeeded', 'failed')),
    media boolean NOT NULL, -- whether the recording is in the file
    object_key text,
    report jsonb, -- what can be edited, what is approximated, what is baked in, and the checks
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON exports (edl_id);

DO $$
DECLARE
    t text;
    mine text := '(workspace_id = nullif(current_setting(''app.workspace_id'', true), '''')::uuid)';
BEGIN
    FOREACH t IN ARRAY ARRAY['shorts_candidates', 'exports']
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY workspace_isolation ON %I USING %s', t, mine);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO offcut_app', t);
    END LOOP;
END $$;
