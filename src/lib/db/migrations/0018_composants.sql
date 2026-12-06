CREATE TABLE `component_stocks` (
	`id` text PRIMARY KEY NOT NULL,
	`recipe_id` text,
	`slug` text NOT NULL,
	`role` text NOT NULL,
	`label` text NOT NULL,
	`session_id` text,
	`cooked_on` text NOT NULL,
	`fridge_days` integer NOT NULL,
	`freezer_ok` integer DEFAULT false NOT NULL,
	`cooked_g` real NOT NULL,
	`g` real NOT NULL,
	`at` text NOT NULL,
	`estimated` integer DEFAULT true NOT NULL,
	`kcal_g` real,
	`protein_g` real,
	`portion_g` real,
	`status` text DEFAULT 'open' NOT NULL,
	`closed_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`recipe_id`) REFERENCES `recipes`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`session_id`) REFERENCES `cook_sessions`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_component_stocks_status` ON `component_stocks` (`status`,`role`);--> statement-breakpoint
CREATE INDEX `idx_component_stocks_session` ON `component_stocks` (`session_id`);--> statement-breakpoint
CREATE TABLE `component_takes` (
	`id` text PRIMARY KEY NOT NULL,
	`stock_id` text NOT NULL,
	`plate_id` text NOT NULL,
	`person_id` text NOT NULL,
	`at` text NOT NULL,
	`date` text NOT NULL,
	`meal` text NOT NULL,
	`grams` real NOT NULL,
	`kcal` real DEFAULT 0 NOT NULL,
	`protein_g` real DEFAULT 0 NOT NULL,
	`food_log_id` text,
	FOREIGN KEY (`stock_id`) REFERENCES `component_stocks`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `idx_component_takes_stock` ON `component_takes` (`stock_id`,`at`);--> statement-breakpoint
CREATE INDEX `idx_component_takes_plate` ON `component_takes` (`plate_id`);--> statement-breakpoint
CREATE INDEX `idx_component_takes_person` ON `component_takes` (`person_id`,`at`);--> statement-breakpoint
ALTER TABLE `recipes` ADD `component_json` text;