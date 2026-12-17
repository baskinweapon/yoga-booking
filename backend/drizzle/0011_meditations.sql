CREATE TABLE `meditations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`track` text NOT NULL,
	`planned_sec` integer NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	`day` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `meditations_user_day_idx` ON `meditations` (`user_id`,`day`);