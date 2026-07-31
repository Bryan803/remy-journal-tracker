ALTER TABLE notes ADD COLUMN is_private BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX idx_notes_user_private ON notes(user_id, is_private);
