-- Every change to an edit is a new row in edls; rows are never updated.
-- The project's head says which version is open. Undo and redo only move the head.
ALTER TABLE edls ADD COLUMN label text NOT NULL DEFAULT 'Removed silence';
ALTER TABLE edls ADD COLUMN author text NOT NULL DEFAULT 'ai' CHECK (author IN ('ai', 'user'));
ALTER TABLE edls ADD COLUMN branch text NOT NULL DEFAULT 'Main';
CREATE INDEX ON edls (parent_id);

ALTER TABLE projects ADD COLUMN head_edl_id uuid REFERENCES edls ON DELETE SET NULL;
UPDATE projects p SET head_edl_id =
    (SELECT id FROM edls e WHERE e.project_id = p.id ORDER BY version DESC LIMIT 1);
