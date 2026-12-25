-- Phase 1 schema. Every tenant table carries workspace_id and is protected by row-level security:
-- the application role sees rows only for the workspace set in app.workspace_id.

CREATE TABLE workspaces (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE api_tokens (
    token_sha256 text PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    label text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE projects (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, id)
);

CREATE TABLE sources (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL,
    project_id uuid NOT NULL,
    filename text NOT NULL,
    size_bytes bigint NOT NULL CHECK (size_bytes > 0),
    part_size bigint NOT NULL,
    object_key text NOT NULL,
    upload_id text,
    part_sha256 jsonb,
    sha256 text,
    status text NOT NULL DEFAULT 'uploading'
        CHECK (status IN ('uploading', 'processing', 'ready', 'failed')),
    probe jsonb,
    error text,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, id),
    FOREIGN KEY (workspace_id, project_id) REFERENCES projects (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX ON sources (project_id);

-- Derived files: proxy, sprite, audio tracks, peaks, timestamp map.
CREATE TABLE proxies (
    source_id uuid NOT NULL,
    workspace_id uuid NOT NULL,
    kind text NOT NULL,
    object_key text NOT NULL,
    meta jsonb NOT NULL DEFAULT '{}',
    PRIMARY KEY (source_id, kind),
    FOREIGN KEY (workspace_id, source_id) REFERENCES sources (workspace_id, id) ON DELETE CASCADE
);

-- Cached by file hash and analyser version, so re-uploading a file costs nothing.
CREATE TABLE analyses (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    source_sha256 text NOT NULL,
    analyser text NOT NULL,
    version text NOT NULL,
    result jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (workspace_id, source_sha256, analyser, version)
);

CREATE TABLE edls (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL,
    project_id uuid NOT NULL,
    version integer NOT NULL,
    parent_id uuid REFERENCES edls,
    document jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (project_id, version),
    UNIQUE (workspace_id, id),
    FOREIGN KEY (workspace_id, project_id) REFERENCES projects (workspace_id, id) ON DELETE CASCADE
);

CREATE TABLE jobs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL,
    project_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('ingest', 'edit', 'render')),
    status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'succeeded', 'failed')),
    stages jsonb NOT NULL DEFAULT '{}', -- stage name -> fraction done
    error text,
    source_id uuid,
    edl_id uuid,
    render_id uuid,
    created_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    FOREIGN KEY (workspace_id, project_id) REFERENCES projects (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX ON jobs (project_id, created_at DESC);

CREATE TABLE renders (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL,
    edl_id uuid NOT NULL,
    status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'succeeded', 'failed')),
    object_key text,
    report jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (workspace_id, edl_id) REFERENCES edls (workspace_id, id) ON DELETE CASCADE
);
CREATE INDEX ON renders (edl_id);

-- Real compute time per stage, recorded from day one so costs can be worked out later.
CREATE TABLE usage_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    job_id uuid REFERENCES jobs ON DELETE CASCADE,
    stage text NOT NULL,
    seconds double precision NOT NULL,
    meta jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['projects', 'sources', 'proxies', 'analyses', 'edls', 'jobs',
                             'renders', 'usage_events']
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format(
            'CREATE POLICY workspace_isolation ON %I USING (workspace_id = '
            'nullif(current_setting(''app.workspace_id'', true), '''')::uuid)', t);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO offcut_app', t);
    END LOOP;
END $$;

-- The only way for the application role to go from a token to a workspace.
CREATE FUNCTION workspace_for_token(token_hash text) RETURNS uuid
    LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp
    AS 'SELECT workspace_id FROM api_tokens WHERE token_sha256 = token_hash';
REVOKE ALL ON FUNCTION workspace_for_token FROM PUBLIC;
GRANT EXECUTE ON FUNCTION workspace_for_token TO offcut_app;
