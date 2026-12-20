ALTER TABLE `teachers` ADD `notify_bookings` text DEFAULT 'events' NOT NULL;--> statement-breakpoint
ALTER TABLE `teachers` ADD `daily_digest` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `teachers` ADD `digest_sent_on` text;