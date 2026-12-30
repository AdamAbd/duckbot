ALTER TABLE `coding_run_output` ADD `gaps_before` text;--> statement-breakpoint
ALTER TABLE `coding_runs` ADD `pending_gaps` text;--> statement-breakpoint
ALTER TABLE `coding_runs` ADD `removed_rows` integer DEFAULT 0 NOT NULL;