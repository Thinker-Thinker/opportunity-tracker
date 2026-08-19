CREATE TABLE `reminders` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`applicationId` int,
	`type` enum('deadline','follow_up','preparation') NOT NULL DEFAULT 'follow_up',
	`title` varchar(300) NOT NULL,
	`dueAt` timestamp NOT NULL,
	`status` enum('active','done') NOT NULL DEFAULT 'active',
	`completedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `reminders_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `sources` MODIFY COLUMN `type` enum('rss','api','ats','web','manual') NOT NULL;--> statement-breakpoint
ALTER TABLE `profiles` ADD `interests` json;--> statement-breakpoint
ALTER TABLE `profiles` ADD `transitionInterests` json;--> statement-breakpoint
ALTER TABLE `profiles` ADD `preferredOpportunityTypes` json;--> statement-breakpoint
ALTER TABLE `profiles` ADD `onboardingCompleted` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `sources` ADD `isBuiltIn` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `sources` ADD `shareRequested` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `sources` ADD `reviewStatus` enum('private','pending_review','approved','rejected') DEFAULT 'private' NOT NULL;--> statement-breakpoint
ALTER TABLE `sources` ADD `qualityScore` int;--> statement-breakpoint
ALTER TABLE `sources` ADD `approvedAt` timestamp;--> statement-breakpoint
CREATE INDEX `reminders_user_due_index` ON `reminders` (`userId`,`dueAt`);--> statement-breakpoint
CREATE INDEX `reminders_application_index` ON `reminders` (`applicationId`);