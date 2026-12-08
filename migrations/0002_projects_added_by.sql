-- Who added a project, for the per-member cap. Existing rows stay null and don't count.
ALTER TABLE projects ADD COLUMN added_by TEXT;
