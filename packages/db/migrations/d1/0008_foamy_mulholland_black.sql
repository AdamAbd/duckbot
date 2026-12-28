ALTER TABLE `bots` ADD `tint` text;--> statement-breakpoint
-- The Bots that exist get the tints in the order of their creation, as if the rule for a new Bot always existed.
-- A second run changes nothing: it finds no Bot without a tint.
UPDATE `bots` SET `tint` = (
	SELECT json_extract('["chief-of-staff","research-bot","code-bot","blue","violet","pink","cyan","yellow"]', '$[' || (count(*) % 8) || ']')
	FROM `bots` AS `older`
	WHERE `older`.`user_id` = `bots`.`user_id`
		AND (`older`.`created_at`, `older`.`id`) < (`bots`.`created_at`, `bots`.`id`)
) WHERE `tint` IS NULL;
