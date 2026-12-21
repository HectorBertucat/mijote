ALTER TABLE `people` ADD `training_away` text;--> statement-breakpoint
ALTER TABLE `training_programs` ADD `kind` text DEFAULT 'principal' NOT NULL;--> statement-breakpoint
ALTER TABLE `workouts` ADD `program_id` text;--> statement-breakpoint
UPDATE `workout_details` SET `analysis` = NULL WHERE `sample_id` IN (SELECT `id` FROM `health_samples` WHERE `kind` = 'workout' AND json_extract(`meta`, '$.activity') = 'walking' AND `value` >= 8 AND json_extract(`meta`, '$.distanceM') >= 1000 AND json_extract(`meta`, '$.distanceM') / 1000.0 / (`value` / 60.0) >= 7);--> statement-breakpoint
UPDATE `health_samples` SET `meta` = json_set(`meta`, '$.activity', 'running', '$.type', 'Course', '$.recordedAs', 'walking') WHERE `kind` = 'workout' AND json_extract(`meta`, '$.activity') = 'walking' AND `value` >= 8 AND json_extract(`meta`, '$.distanceM') >= 1000 AND json_extract(`meta`, '$.distanceM') / 1000.0 / (`value` / 60.0) >= 7;
