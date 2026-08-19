CREATE TABLE `savedSearches` (
	`id` int AUTO_INCREMENT NOT NULL,
	`userId` int NOT NULL,
	`name` varchar(120) NOT NULL,
	`mode` enum('tailored','open') NOT NULL DEFAULT 'tailored',
	`query` varchar(255),
	`opportunityType` varchar(32),
	`minimumScore` int NOT NULL DEFAULT 0,
	`deadlineWindowDays` int,
	`createdAt` timestamp NOT NULL DEFAULT (now()),
	`updatedAt` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `savedSearches_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE INDEX `saved_searches_user_created_index` ON `savedSearches` (`userId`,`createdAt`);