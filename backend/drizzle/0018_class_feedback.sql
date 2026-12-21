CREATE TABLE `class_feedback` (
	`booking_id` integer PRIMARY KEY NOT NULL,
	`class_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`asked_at` integer NOT NULL,
	`message_id` integer,
	`mood` text,
	`comment` text,
	`answered_at` integer,
	`comment_open_until` integer,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `class_feedback_class_idx` ON `class_feedback` (`class_id`);--> statement-breakpoint
CREATE INDEX `class_feedback_user_idx` ON `class_feedback` (`user_id`);--> statement-breakpoint
ALTER TABLE `users` ADD `feedback_opt_out` integer DEFAULT false NOT NULL;