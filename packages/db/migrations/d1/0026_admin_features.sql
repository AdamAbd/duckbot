CREATE TABLE `admin_apps` (
	`user_id` text NOT NULL,
	`toolkit` text NOT NULL,
	PRIMARY KEY(`user_id`, `toolkit`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `admin_features` (
	`user_id` text NOT NULL,
	`date` text NOT NULL,
	`feature` text NOT NULL,
	PRIMARY KEY(`user_id`, `date`, `feature`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `admin_features_date` ON `admin_features` (`date`);--> statement-breakpoint
CREATE TABLE `admin_skill_events` (
	`user_id` text NOT NULL,
	`catalog_id` text NOT NULL,
	`action` text NOT NULL,
	`date` text NOT NULL,
	`digest` text DEFAULT '' NOT NULL,
	`failed` integer DEFAULT false NOT NULL,
	PRIMARY KEY(`user_id`, `catalog_id`, `action`, `digest`),
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `admin_skill_catalog` ON `admin_skill_events` (`catalog_id`,`action`,`date`);--> statement-breakpoint
CREATE TABLE `catalog_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`counted` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `admin_runs` ADD `origin` text;
--> statement-breakpoint
INSERT OR IGNORE INTO admin_skill_events(user_id,catalog_id,action,date)
 SELECT s.user_id,c.id,'added',date(s.installed_at/1000,'unixepoch')
 FROM skills s JOIN skill_catalog c ON lower(s.repo)=c.repo AND s.path=c.path AND s.commit_sha=c.commit_sha
 WHERE s.source<>'upload' AND c.status<>'draft';
--> statement-breakpoint
CREATE TRIGGER admin_skill_add AFTER INSERT ON skills WHEN NEW.source<>'upload'
BEGIN
 INSERT OR IGNORE INTO admin_skill_events(user_id,catalog_id,action,date)
 SELECT NEW.user_id,id,'added',date('now') FROM skill_catalog
 WHERE repo=lower(NEW.repo) AND path=NEW.path AND commit_sha=NEW.commit_sha AND status<>'draft';
END;
--> statement-breakpoint
CREATE TRIGGER admin_skill_change AFTER UPDATE OF repo,path,commit_sha ON skills
BEGIN
 INSERT OR IGNORE INTO admin_skill_events(user_id,catalog_id,action,date)
 SELECT NEW.user_id,id,'added',date('now') FROM skill_catalog
 WHERE NEW.source<>'upload' AND repo=lower(NEW.repo) AND path=NEW.path AND commit_sha=NEW.commit_sha AND status<>'draft';
 INSERT OR IGNORE INTO admin_skill_events(user_id,catalog_id,action,date)
 SELECT OLD.user_id,id,'removed',date('now') FROM skill_catalog
 WHERE OLD.source<>'upload' AND repo=lower(OLD.repo) AND path=OLD.path AND commit_sha=OLD.commit_sha AND status<>'draft'
 AND (NEW.source='upload' OR lower(NEW.repo)<>repo OR NEW.path<>path);
END;
--> statement-breakpoint
CREATE TRIGGER admin_skill_remove AFTER DELETE ON skills WHEN OLD.source<>'upload'
BEGIN
 INSERT OR IGNORE INTO admin_skill_events(user_id,catalog_id,action,date)
 SELECT OLD.user_id,id,'removed',date('now') FROM skill_catalog
 WHERE repo=lower(OLD.repo) AND path=OLD.path AND commit_sha=OLD.commit_sha AND status<>'draft'
 AND EXISTS(SELECT 1 FROM user WHERE id=OLD.user_id);
END;
