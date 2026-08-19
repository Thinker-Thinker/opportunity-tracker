ALTER TABLE `opportunities` ADD `ownerId` int;--> statement-breakpoint
CREATE INDEX `opportunities_owner_index` ON `opportunities` (`ownerId`);