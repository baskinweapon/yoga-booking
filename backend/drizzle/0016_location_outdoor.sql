ALTER TABLE `locations` ADD `outdoor` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `locations` SET `outdoor` = 1 WHERE lower(`name`) LIKE '%beach%' OR lower(`name`) LIKE '%park%' OR lower(`name`) LIKE '%пляж%' OR lower(`name`) LIKE '%парк%' OR `name` LIKE '%חוף%' OR `name` LIKE '%פארק%' OR `name` LIKE '%Пляж%' OR `name` LIKE '%Парк%';
