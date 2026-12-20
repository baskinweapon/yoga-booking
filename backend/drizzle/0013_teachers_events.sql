CREATE TABLE `teacher_follows` (
	`user_id` integer NOT NULL,
	`teacher_id` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `teacher_follows_user_teacher` ON `teacher_follows` (`user_id`,`teacher_id`);--> statement-breakpoint
CREATE INDEX `teacher_follows_teacher_idx` ON `teacher_follows` (`teacher_id`);--> statement-breakpoint
ALTER TABLE `classes` ADD `kind` text DEFAULT 'class' NOT NULL;--> statement-breakpoint
ALTER TABLE `classes` ADD `cover_url` text;--> statement-breakpoint
ALTER TABLE `classes` ADD `deposit` integer;--> statement-breakpoint
CREATE INDEX `classes_kind_starts_idx` ON `classes` (`kind`,`starts_at`);--> statement-breakpoint
ALTER TABLE `teachers` ADD `tagline` text;--> statement-breakpoint
ALTER TABLE `teachers` ADD `languages` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `teachers` ADD `teaching_since` integer;--> statement-breakpoint
ALTER TABLE `teachers` ADD `certifications` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `teachers` ADD `instagram` text;--> statement-breakpoint
ALTER TABLE `teachers` ADD `payment_note` text;