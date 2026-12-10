CREATE TABLE `asanas` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name_en` text NOT NULL,
	`name_sanskrit` text NOT NULL,
	`description` text NOT NULL,
	`alignment_tips` text DEFAULT '' NOT NULL,
	`level` text,
	`image_file` text,
	`post_message_id` integer,
	`created_by` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `asanas_created_idx` ON `asanas` (`created_at`);--> statement-breakpoint
CREATE TABLE `scheduled_posts` (
	`key` text PRIMARY KEY NOT NULL,
	`sent_at` integer NOT NULL,
	`message_id` integer
);
