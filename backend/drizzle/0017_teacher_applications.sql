CREATE TABLE `teacher_applications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`styles` text NOT NULL,
	`languages` text DEFAULT '[]' NOT NULL,
	`about` text NOT NULL,
	`experience` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL,
	`decided_at` integer,
	`decided_by` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`decided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `teacher_applications_status_idx` ON `teacher_applications` (`status`);--> statement-breakpoint
CREATE INDEX `teacher_applications_user_idx` ON `teacher_applications` (`user_id`);