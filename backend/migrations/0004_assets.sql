-- Sounds, music and pictures. Rows without a workspace come with Offcut and are read-only.
CREATE TABLE assets (
    id text PRIMARY KEY,
    workspace_id uuid REFERENCES workspaces ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('sound', 'music', 'picture')),
    name text NOT NULL,
    category text NOT NULL,
    moods text[] NOT NULL DEFAULT '{}',
    intensity real NOT NULL DEFAULT 0.5,
    bpm real,
    document jsonb NOT NULL, -- what goes into an edit: length, level, bar lines
    object_key text NOT NULL,
    download_url text, -- fetched the first time it is used
    embedding vector(384),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON assets (workspace_id, kind, category);

-- Where each one comes from, and what allows its use. An asset cannot be used without this.
CREATE TABLE asset_licences (
    asset_id text PRIMARY KEY REFERENCES assets ON DELETE CASCADE,
    workspace_id uuid REFERENCES workspaces ON DELETE CASCADE,
    licence text NOT NULL,
    licence_url text NOT NULL DEFAULT '',
    author text NOT NULL,
    source text NOT NULL,
    attribution text NOT NULL DEFAULT '' -- the credit the licence asks for
);

CREATE TABLE asset_marks (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    asset_id text NOT NULL REFERENCES assets ON DELETE CASCADE,
    mark text NOT NULL CHECK (mark IN ('favourite', 'banned')),
    PRIMARY KEY (workspace_id, asset_id)
);

-- How names and special words are written in captions.
CREATE TABLE dictionary (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    heard text NOT NULL,
    written text NOT NULL,
    PRIMARY KEY (workspace_id, heard)
);

DO $$
DECLARE
    t text;
    mine text := '(workspace_id = nullif(current_setting(''app.workspace_id'', true), '''')::uuid)';
BEGIN
    FOREACH t IN ARRAY ARRAY['assets', 'asset_licences', 'asset_marks', 'dictionary']
    LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format('CREATE POLICY workspace_isolation ON %I USING %s', t, mine);
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO offcut_app', t);
    END LOOP;
    FOREACH t IN ARRAY ARRAY['assets', 'asset_licences']
    LOOP
        EXECUTE format('CREATE POLICY built_in ON %I FOR SELECT USING (workspace_id IS NULL)', t);
    END LOOP;
END $$;
