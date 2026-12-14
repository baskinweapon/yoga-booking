ALTER TABLE `classes` ADD `series_id` text;--> statement-breakpoint
CREATE INDEX `classes_series_starts_idx` ON `classes` (`series_id`,`starts_at`);