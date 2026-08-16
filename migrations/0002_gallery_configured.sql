ALTER TABLE galleries
ADD COLUMN metadata_configured INTEGER NOT NULL DEFAULT 0
CHECK (metadata_configured IN (0, 1));

UPDATE galleries
SET metadata_configured = CASE
  WHEN title <> ''
    OR introduction <> ''
    OR cover_filename IS NOT NULL
    OR status <> 'draft'
    OR EXISTS (
      SELECT 1
      FROM photo_metadata
      WHERE photo_metadata.folder_key = galleries.folder_key
    )
  THEN 1
  ELSE 0
END;
