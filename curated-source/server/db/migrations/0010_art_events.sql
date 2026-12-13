CREATE TABLE `events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`submitted_by_id` integer,
	`title` text NOT NULL,
	`slug` text NOT NULL,
	`type` text DEFAULT 'fair' NOT NULL,
	`host` text DEFAULT '' NOT NULL,
	`venue` text DEFAULT '' NOT NULL,
	`city` text NOT NULL,
	`country` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`website` text NOT NULL,
	`ticket_info` text DEFAULT '' NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`image_url` text,
	`image_thumb_url` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`review_note` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`submitted_by_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `events_slug_unique` ON `events` (`slug`);--> statement-breakpoint
CREATE INDEX `events_status_idx` ON `events` (`status`,`end_date`);--> statement-breakpoint
CREATE INDEX `events_submitter_idx` ON `events` (`submitted_by_id`);