CREATE TABLE `memberships` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`kind` text NOT NULL,
	`total_classes` integer,
	`starts_on` text NOT NULL,
	`expires_on` text NOT NULL,
	`note` text,
	`created_by` integer,
	`created_at` integer NOT NULL,
	`voided_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "memberships_pack_total" CHECK((kind = 'pack' and total_classes > 0) or (kind = 'unlimited' and total_classes is null))
);
--> statement-breakpoint
CREATE INDEX `memberships_user_idx` ON `memberships` (`user_id`,`expires_on`);--> statement-breakpoint
ALTER TABLE `bookings` ADD `membership_id` integer REFERENCES memberships(id) ON DELETE set null;