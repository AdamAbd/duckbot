-- A new account starts with warnings on, and its database has no rows yet. In each other account,
-- the switch was off until the User changed it. Write that choice, so that it stays off.
INSERT INTO `settings` (`key`, `value`, `updated_at`)
SELECT 'notifications', '{"usageWarning":false}', 0
WHERE EXISTS (SELECT 1 FROM `settings`)
	OR EXISTS (SELECT 1 FROM `vendors`)
	OR EXISTS (SELECT 1 FROM `secrets`)
	OR EXISTS (SELECT 1 FROM `desk_items`)
	OR EXISTS (SELECT 1 FROM `coding_agent_usage`)
ON CONFLICT (`key`) DO UPDATE SET `value` = json_insert(`settings`.`value`, '$.usageWarning', json('false'));
