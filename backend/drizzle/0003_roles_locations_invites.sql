CREATE TABLE `invites` (
	`token` text PRIMARY KEY NOT NULL,
	`role` text DEFAULT 'teacher' NOT NULL,
	`created_by` integer,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`used_by` integer,
	`used_at` integer,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`used_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `locations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`address` text,
	`maps_url` text,
	`notes` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_by` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
ALTER TABLE `classes` ADD `location_id` integer REFERENCES locations(id) ON DELETE set null;--> statement-breakpoint
CREATE INDEX `classes_created_by_idx` ON `classes` (`created_by`);--> statement-breakpoint
ALTER TABLE `users` ADD `role` text DEFAULT 'student' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `teachers_telegram_id_unique` ON `teachers` (`telegram_id`);