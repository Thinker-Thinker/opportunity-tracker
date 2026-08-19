CREATE TABLE `applications` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`opportunityId` int NOT NULL,
	`stage` enum('new','shortlisted','preparing','applied','under_review','won','rejected') NOT NULL DEFAULT 'new',
	`deadlineAt` timestamp,
	`requiredDocuments` json,
	`notes` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `applications_id` PRIMARY KEY(`id`),
	CONSTRAINT `applications_user_opportunity_unique` UNIQUE(`userId`,`opportunityId`)
);
--> statement-breakpoint
CREATE TABLE `digestPreferences` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`frequency` enum('daily','weekly','off') NOT NULL DEFAULT 'weekly',
	`minimumScore` int NOT NULL DEFAULT 70,
	`scheduleCronTaskUid` varchar(65),
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `digestPreferences_id` PRIMARY KEY(`id`),
	CONSTRAINT `digest_preferences_user_unique` UNIQUE(`userId`)
);
--> statement-breakpoint
CREATE TABLE `documents` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`fileKey` varchar(500) NOT NULL,
	`fileUrl` text NOT NULL,
	`filename` varchar(500) NOT NULL,
	`mimeType` varchar(180) NOT NULL,
	`type` enum('CV','transcript','certificate','essay') NOT NULL,
	`version` int NOT NULL DEFAULT 1,
	`tags` json,
	`expiresAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `documents_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `letterDrafts` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`opportunityId` int,
	`applicationId` int,
	`type` enum('cover letters','motivation letters','statements of purpose','inquiry emails') NOT NULL,
	`title` varchar(300) NOT NULL,
	`content` text NOT NULL,
	`version` int NOT NULL DEFAULT 1,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `letterDrafts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `matchScores` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`opportunityId` int NOT NULL,
	`overall` int NOT NULL,
	`suitability` int NOT NULL,
	`urgency` int NOT NULL,
	`efficiency` int NOT NULL,
	`matchedSignals` json,
	`missingRequirements` json,
	`explanation` text,
	`feedback` enum('up','down'),
	`scoredAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `matchScores_id` PRIMARY KEY(`id`),
	CONSTRAINT `match_scores_user_opportunity_unique` UNIQUE(`userId`,`opportunityId`)
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`type` enum('deadline','match','digest','system') NOT NULL,
	`title` varchar(300) NOT NULL,
	`body` text NOT NULL,
	`readAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `notifications_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `opportunities` (
	`id` int AUTO_INCREMENT NOT NULL,
	`sourceId` int,
	`canonicalKey` varchar(320) NOT NULL,
	`title` varchar(500) NOT NULL,
	`type` enum('scholarship','grant','seminar','conference','job') NOT NULL,
	`organization` varchar(320),
	`location` varchar(320),
	`url` text NOT NULL,
	`description` text,
	`eligibility` text,
	`requirements` json,
	`awardValue` varchar(160),
	`deadlineAt` timestamp,
	`eventAt` timestamp,
	`postedAt` timestamp,
	`fetchedAt` timestamp NOT NULL DEFAULT (now()),
	`firstSeenAt` timestamp NOT NULL DEFAULT (now()),
	`lastSeenAt` timestamp NOT NULL DEFAULT (now()),
	`status` enum('active','expired','archived') NOT NULL DEFAULT 'active',
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `opportunities_id` PRIMARY KEY(`id`),
	CONSTRAINT `opportunities_canonicalKey_unique` UNIQUE(`canonicalKey`)
);
--> statement-breakpoint
CREATE TABLE `profiles` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`cvText` text,
	`skills` json,
	`domains` json,
	`careerStage` varchar(120),
	`languages` json,
	`locations` json,
	`educationLevel` varchar(120),
	`voiceNotes` text,
	`suitabilityWeight` int NOT NULL DEFAULT 50,
	`urgencyWeight` int NOT NULL DEFAULT 30,
	`efficiencyWeight` int NOT NULL DEFAULT 20,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `profiles_id` PRIMARY KEY(`id`),
	CONSTRAINT `profiles_user_unique` UNIQUE(`userId`)
);
--> statement-breakpoint
CREATE TABLE `sources` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int,
	`name` varchar(255) NOT NULL,
	`url` text NOT NULL,
	`type` enum('rss','api','ats','manual') NOT NULL,
	`category` enum('scholarship','grant','seminar','conference','job'),
	`isPublic` boolean NOT NULL DEFAULT false,
	`status` enum('active','paused','error') NOT NULL DEFAULT 'active',
	`lastRunAt` timestamp,
	`lastError` text,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `sources_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `applications_user_stage_index` ON `applications` (`userId`,`stage`);--> statement-breakpoint
CREATE INDEX `documents_user_type_index` ON `documents` (`userId`,`type`);--> statement-breakpoint
CREATE INDEX `letter_drafts_user_index` ON `letterDrafts` (`userId`);--> statement-breakpoint
CREATE INDEX `match_scores_user_overall_index` ON `matchScores` (`userId`,`overall`);--> statement-breakpoint
CREATE INDEX `notifications_user_read_index` ON `notifications` (`userId`,`readAt`);--> statement-breakpoint
CREATE INDEX `opportunities_type_index` ON `opportunities` (`type`);--> statement-breakpoint
CREATE INDEX `opportunities_deadline_index` ON `opportunities` (`deadlineAt`);--> statement-breakpoint
CREATE INDEX `opportunities_source_index` ON `opportunities` (`sourceId`);--> statement-breakpoint
CREATE INDEX `sources_user_index` ON `sources` (`userId`);--> statement-breakpoint
CREATE INDEX `sources_status_index` ON `sources` (`status`);