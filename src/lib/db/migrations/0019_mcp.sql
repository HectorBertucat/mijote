CREATE TABLE `mcp_calls` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`token_id` text,
	`tool` text NOT NULL,
	`at` text NOT NULL,
	`ok` integer NOT NULL,
	`error` text,
	`ms` integer,
	FOREIGN KEY (`token_id`) REFERENCES `mcp_tokens`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `idx_mcp_calls_at` ON `mcp_calls` (`at`);--> statement-breakpoint
CREATE TABLE `mcp_proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`token_id` text,
	`person_id` text NOT NULL,
	`kind` text NOT NULL,
	`input` text NOT NULL,
	`why` text DEFAULT '' NOT NULL,
	`card` text NOT NULL,
	`week_start` text,
	`status` text DEFAULT 'proposed' NOT NULL,
	`result` text,
	`href` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`expires_at` text NOT NULL,
	`decided_at` text,
	`decided_by` text,
	FOREIGN KEY (`token_id`) REFERENCES `mcp_tokens`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_mcp_proposals_status` ON `mcp_proposals` (`status`,`expires_at`);--> statement-breakpoint
CREATE TABLE `mcp_tokens` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`hash` text NOT NULL,
	`prefix` text NOT NULL,
	`scope` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`last_used_at` text,
	`revoked_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mcp_tokens_hash_unique` ON `mcp_tokens` (`hash`);