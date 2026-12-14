CREATE TABLE `waitlist` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`class_id` integer NOT NULL,
	`status` text DEFAULT 'waiting' NOT NULL,
	`created_at` integer NOT NULL,
	`resolved_at` integer,
	`notified_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `waitlist_one_waiting_per_user_class` ON `waitlist` (`user_id`,`class_id`) WHERE status = 'waiting';--> statement-breakpoint
CREATE INDEX `waitlist_class_status_idx` ON `waitlist` (`class_id`,`status`,`created_at`);--> statement-breakpoint
ALTER TABLE `bookings` ADD `late_cancel` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `attendance` text;--> statement-breakpoint
ALTER TABLE `bookings` ADD `attendance_marked_at` integer;--> statement-breakpoint
ALTER TABLE `bookings` ADD `attendance_marked_by` integer REFERENCES users(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `bookings` ADD `from_waitlist` integer DEFAULT false NOT NULL;