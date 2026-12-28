-- #187: the rules for `read` are stricter. Each Bot must find the Action Class of an App tool again.
DELETE FROM `app_tool_classes` WHERE `action_class` = 'read';
