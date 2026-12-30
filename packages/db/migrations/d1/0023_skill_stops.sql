CREATE TABLE `skill_stops` (
	`repo` text NOT NULL,
	`path` text NOT NULL,
	`reason` text NOT NULL,
	`safe_commit` text,
	PRIMARY KEY(`repo`, `path`)
);
