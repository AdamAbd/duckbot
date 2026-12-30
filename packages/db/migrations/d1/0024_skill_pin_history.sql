ALTER TABLE `skill_catalog` ADD `safe_after_stop` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `skills` ADD `catalog_id` text;--> statement-breakpoint
UPDATE skill_catalog SET safe_after_stop=1 WHERE EXISTS (
  SELECT 1 FROM skill_stops s WHERE s.repo=skill_catalog.repo AND s.path=skill_catalog.path
    AND s.safe_commit=skill_catalog.commit_sha
);--> statement-breakpoint
-- Earlier installations did not record the source. Keep the previous rule for ambiguous GitHub pins.
UPDATE skills SET catalog_id=(
  SELECT id FROM skill_catalog c WHERE c.repo=lower(skills.repo) AND c.path=skills.path
    AND c.commit_sha=skills.commit_sha AND c.status!='draft'
) WHERE source='github' AND ref IS NULL;--> statement-breakpoint
ALTER TABLE `skill_stops` DROP COLUMN `safe_commit`;