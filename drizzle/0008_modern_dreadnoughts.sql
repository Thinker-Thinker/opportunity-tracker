ALTER TABLE `opportunities` ADD `summary` text;--> statement-breakpoint
ALTER TABLE `opportunities` ADD `enrichmentStatus` enum('pending','enriched','access_restricted','failed') DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE `opportunities` ADD `destinationStatus` enum('direct','source_page','access_restricted','failed','pending') DEFAULT 'source_page' NOT NULL;--> statement-breakpoint
ALTER TABLE `opportunities` ADD `enrichedAt` timestamp;--> statement-breakpoint
ALTER TABLE `opportunities` ADD `enrichmentError` text;