CREATE TABLE `organisers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`bio` text DEFAULT '' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`country` text DEFAULT 'IN' NOT NULL,
	`website` text,
	`accepted_policies` text NOT NULL,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `organisers_user_id_unique` ON `organisers` (`user_id`);--> statement-breakpoint
CREATE TABLE `tour_bookings` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`reference` text NOT NULL,
	`tour_id` integer NOT NULL,
	`participant_id` integer NOT NULL,
	`seats` integer NOT NULL,
	`tour_price_cents` integer NOT NULL,
	`fee_cents` integer NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'pending_payment' NOT NULL,
	`stripe_session_id` text,
	`payment_expires_at` text,
	`stripe_payment_intent_id` text,
	`stripe_refund_id` text,
	`paid_at` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`tour_id`) REFERENCES `tours`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`participant_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tour_bookings_reference_unique` ON `tour_bookings` (`reference`);--> statement-breakpoint
CREATE INDEX `tour_bookings_tour_idx` ON `tour_bookings` (`tour_id`);--> statement-breakpoint
CREATE INDEX `tour_bookings_participant_idx` ON `tour_bookings` (`participant_id`);--> statement-breakpoint
CREATE TABLE `tours` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`organiser_id` integer NOT NULL,
	`title` text NOT NULL,
	`slug` text NOT NULL,
	`city` text NOT NULL,
	`country` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`price_cents` integer NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`seats` integer NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`itinerary` text DEFAULT '' NOT NULL,
	`included` text DEFAULT '' NOT NULL,
	`excluded` text DEFAULT '' NOT NULL,
	`terms` text DEFAULT '' NOT NULL,
	`media` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`review_note` text,
	`created_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	`updated_at` text DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')) NOT NULL,
	FOREIGN KEY (`organiser_id`) REFERENCES `organisers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tours_slug_unique` ON `tours` (`slug`);--> statement-breakpoint
CREATE INDEX `tours_status_idx` ON `tours` (`status`,`start_date`);--> statement-breakpoint
CREATE INDEX `tours_organiser_idx` ON `tours` (`organiser_id`);