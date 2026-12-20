ALTER TABLE `bookings` ADD `paid_at` integer;--> statement-breakpoint
ALTER TABLE `bookings` ADD `paid_marked_by` integer REFERENCES users(id);