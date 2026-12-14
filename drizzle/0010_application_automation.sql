CREATE TABLE `answerBank` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`question` varchar(500) NOT NULL,
	`answer` text NOT NULL,
	`tags` json,
	`timesUsed` int NOT NULL DEFAULT 0,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `answerBank_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `applicationQuestions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`applicationId` int NOT NULL,
	`position` int NOT NULL DEFAULT 0,
	`question` varchar(1000) NOT NULL,
	`answer` text,
	`answerSource` enum('empty','bank','ai','edited') NOT NULL DEFAULT 'empty',
	`wordLimit` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `applicationQuestions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `mailConnections` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`provider` enum('gmail') NOT NULL DEFAULT 'gmail',
	`email` varchar(320),
	`refreshTokenEnc` text NOT NULL,
	`status` enum('active','error','revoked') NOT NULL DEFAULT 'active',
	`lastError` varchar(500),
	`lastSyncedAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `mailConnections_id` PRIMARY KEY(`id`),
	CONSTRAINT `mail_connections_user_unique` UNIQUE(`userId`)
);
--> statement-breakpoint
CREATE TABLE `mailEvents` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`applicationId` int NOT NULL,
	`messageId` varchar(128) NOT NULL,
	`threadId` varchar(128),
	`fromAddress` varchar(320),
	`subject` varchar(500),
	`snippet` varchar(500),
	`classification` enum('none','acknowledged','request','interview','offer','rejected','other') NOT NULL DEFAULT 'other',
	`receivedAt` timestamp NOT NULL,
	`seenAt` timestamp,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `mailEvents_id` PRIMARY KEY(`id`),
	CONSTRAINT `mail_events_user_message_unique` UNIQUE(`userId`,`messageId`)
);
--> statement-breakpoint
ALTER TABLE `applications` MODIFY COLUMN `stage` enum('new','shortlisted','preparing','applied','under_review','interview','won','rejected') NOT NULL DEFAULT 'new';--> statement-breakpoint
ALTER TABLE `documents` MODIFY COLUMN `type` enum('CV','transcript','certificate','essay','reference letter','research proposal','personal statement','writing sample','ID document','other') NOT NULL;--> statement-breakpoint
ALTER TABLE `letterDrafts` MODIFY COLUMN `type` enum('cover letters','motivation letters','statements of purpose','inquiry emails','follow-up emails','reply emails') NOT NULL;--> statement-breakpoint
ALTER TABLE `opportunities` MODIFY COLUMN `type` enum('scholarship','grant','seminar','conference','job','phd','internship','fellowship','paper') NOT NULL;--> statement-breakpoint
ALTER TABLE `sources` MODIFY COLUMN `category` enum('scholarship','grant','seminar','conference','job','phd','internship','fellowship','paper');--> statement-breakpoint
ALTER TABLE `applications` ADD `portalUrl` text;--> statement-breakpoint
ALTER TABLE `applications` ADD `contactEmail` varchar(320);--> statement-breakpoint
ALTER TABLE `applications` ADD `appliedAt` timestamp;--> statement-breakpoint
ALTER TABLE `applications` ADD `replyStatus` enum('none','acknowledged','request','interview','offer','rejected','other') DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE `applications` ADD `lastReplyAt` timestamp;--> statement-breakpoint
ALTER TABLE `applications` ADD `lastReplySummary` varchar(500);--> statement-breakpoint
ALTER TABLE `applications` ADD `followUpCount` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `applications` ADD `lastFollowUpAt` timestamp;--> statement-breakpoint
CREATE INDEX `answer_bank_user_index` ON `answerBank` (`userId`);--> statement-breakpoint
CREATE INDEX `application_questions_app_index` ON `applicationQuestions` (`applicationId`);--> statement-breakpoint
CREATE INDEX `application_questions_user_index` ON `applicationQuestions` (`userId`);--> statement-breakpoint
CREATE INDEX `mail_events_application_index` ON `mailEvents` (`applicationId`);