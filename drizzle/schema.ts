import {
  boolean,
  index,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export const opportunityTypes = ["scholarship", "grant", "seminar", "conference", "job", "phd", "internship", "fellowship", "paper"] as const;
export const sourceTypes = ["rss", "api", "ats", "web", "manual"] as const;
export const applicationStages = [
  "new",
  "shortlisted",
  "preparing",
  "applied",
  "under_review",
  "interview",
  "won",
  "rejected",
] as const;
export const documentTypes = ["CV", "transcript", "certificate", "essay", "reference letter", "research proposal", "personal statement", "writing sample", "ID document", "other"] as const;
export const draftTypes = [
  "cover letters",
  "motivation letters",
  "statements of purpose",
  "inquiry emails",
  "follow-up emails",
  "reply emails",
] as const;
export const replyStatuses = ["none", "acknowledged", "request", "interview", "offer", "rejected", "other"] as const;
export const inboxCheckFrequencies = ["daily", "weekly", "off"] as const;

export const profiles = mysqlTable(
  "profiles",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    cvText: text("cvText"),
    skills: json("skills").$type<string[]>(),
    domains: json("domains").$type<string[]>(),
    careerStage: varchar("careerStage", { length: 120 }),
    languages: json("languages").$type<string[]>(),
    locations: json("locations").$type<string[]>(),
    educationLevel: varchar("educationLevel", { length: 120 }),
    voiceNotes: text("voiceNotes"),
    interests: json("interests").$type<string[]>(),
    transitionInterests: json("transitionInterests").$type<string[]>(),
    preferredOpportunityTypes: json("preferredOpportunityTypes").$type<(typeof opportunityTypes)[number][]>(),
    excludedKeywords: json("excludedKeywords").$type<string[]>(),
    excludedSourceIds: json("excludedSourceIds").$type<number[]>(),
    excludedOpportunityTypes: json("excludedOpportunityTypes").$type<(typeof opportunityTypes)[number][]>(),
    inboxCheckFrequency: mysqlEnum("inboxCheckFrequency", inboxCheckFrequencies).notNull().default("weekly"),
    onboardingCompleted: boolean("onboardingCompleted").notNull().default(false),
    suitabilityWeight: int("suitabilityWeight").notNull().default(50),
    urgencyWeight: int("urgencyWeight").notNull().default(30),
    efficiencyWeight: int("efficiencyWeight").notNull().default(20),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("profiles_user_unique").on(table.userId)]
);

export const sources = mysqlTable(
  "sources",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId"),
    name: varchar("name", { length: 255 }).notNull(),
    url: text("url").notNull(),
    type: mysqlEnum("type", sourceTypes).notNull(),
    category: mysqlEnum("category", opportunityTypes),
    isPublic: boolean("isPublic").notNull().default(false),
    isBuiltIn: boolean("isBuiltIn").notNull().default(false),
    shareRequested: boolean("shareRequested").notNull().default(false),
    reviewStatus: mysqlEnum("reviewStatus", ["private", "pending_review", "approved", "rejected"]).notNull().default("private"),
    qualityScore: int("qualityScore"),
    approvedAt: timestamp("approvedAt"),
    status: mysqlEnum("status", ["active", "paused", "error"]).notNull().default("active"),
    lastRunAt: timestamp("lastRunAt"),
    lastError: text("lastError"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [index("sources_user_index").on(table.userId), index("sources_status_index").on(table.status)]
);

export const opportunities = mysqlTable(
  "opportunities",
  {
    id: int("id").autoincrement().primaryKey(),
    sourceId: int("sourceId"),
    ownerId: int("ownerId"),
    canonicalKey: varchar("canonicalKey", { length: 320 }).notNull().unique(),
    title: varchar("title", { length: 500 }).notNull(),
    type: mysqlEnum("type", opportunityTypes).notNull(),
    organization: varchar("organization", { length: 320 }),
    location: varchar("location", { length: 320 }),
    url: text("url").notNull(),
    applicationUrl: text("applicationUrl"),
    description: text("description"),
    summary: text("summary"),
    eligibility: text("eligibility"),
    requirements: json("requirements").$type<string[]>(),
    awardValue: varchar("awardValue", { length: 160 }),
    enrichmentStatus: mysqlEnum("enrichmentStatus", ["pending", "enriched", "access_restricted", "failed"]).notNull().default("pending"),
    destinationStatus: mysqlEnum("destinationStatus", ["direct", "source_page", "access_restricted", "failed", "pending"]).notNull().default("source_page"),
    enrichedAt: timestamp("enrichedAt"),
    enrichmentError: text("enrichmentError"),
    deadlineAt: timestamp("deadlineAt"),
    eventAt: timestamp("eventAt"),
    postedAt: timestamp("postedAt"),
    fetchedAt: timestamp("fetchedAt").defaultNow().notNull(),
    firstSeenAt: timestamp("firstSeenAt").defaultNow().notNull(),
    lastSeenAt: timestamp("lastSeenAt").defaultNow().notNull(),
    status: mysqlEnum("status", ["active", "expired", "archived"]).notNull().default("active"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    index("opportunities_type_index").on(table.type),
    index("opportunities_deadline_index").on(table.deadlineAt),
    index("opportunities_source_index").on(table.sourceId),
    index("opportunities_owner_index").on(table.ownerId),
  ]
);

export const matchScores = mysqlTable(
  "matchScores",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    opportunityId: int("opportunityId").notNull(),
    overall: int("overall").notNull(),
    suitability: int("suitability").notNull(),
    urgency: int("urgency").notNull(),
    efficiency: int("efficiency").notNull(),
    matchedSignals: json("matchedSignals").$type<string[]>(),
    missingRequirements: json("missingRequirements").$type<string[]>(),
    explanation: text("explanation"),
    feedback: mysqlEnum("feedback", ["up", "down"]),
    scoredAt: timestamp("scoredAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("match_scores_user_opportunity_unique").on(table.userId, table.opportunityId),
    index("match_scores_user_overall_index").on(table.userId, table.overall),
  ]
);

export const savedSearches = mysqlTable(
  "savedSearches",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    mode: mysqlEnum("mode", ["tailored", "open"]).notNull().default("tailored"),
    query: varchar("query", { length: 255 }),
    opportunityType: varchar("opportunityType", { length: 32 }),
    minimumScore: int("minimumScore").notNull().default(0),
    deadlineWindowDays: int("deadlineWindowDays"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [index("saved_searches_user_created_index").on(table.userId, table.createdAt)]
);

export const applications = mysqlTable(
  "applications",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    opportunityId: int("opportunityId").notNull(),
    stage: mysqlEnum("stage", applicationStages).notNull().default("new"),
    deadlineAt: timestamp("deadlineAt"),
    requiredDocuments: json("requiredDocuments").$type<string[]>(),
    notes: text("notes"),
    /** Where the application is submitted: a portal link or an email address. */
    portalUrl: text("portalUrl"),
    contactEmail: varchar("contactEmail", { length: 320 }),
    appliedAt: timestamp("appliedAt"),
    replyStatus: mysqlEnum("replyStatus", replyStatuses).notNull().default("none"),
    lastReplyAt: timestamp("lastReplyAt"),
    lastReplySummary: varchar("lastReplySummary", { length: 500 }),
    followUpCount: int("followUpCount").notNull().default(0),
    lastFollowUpAt: timestamp("lastFollowUpAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    uniqueIndex("applications_user_opportunity_unique").on(table.userId, table.opportunityId),
    index("applications_user_stage_index").on(table.userId, table.stage),
  ]
);

export const reminders = mysqlTable(
  "reminders",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    applicationId: int("applicationId"),
    type: mysqlEnum("type", ["deadline", "follow_up", "preparation", "inbox_check"]).notNull().default("follow_up"),
    title: varchar("title", { length: 300 }).notNull(),
    dueAt: timestamp("dueAt").notNull(),
    status: mysqlEnum("status", ["active", "done"]).notNull().default("active"),
    completedAt: timestamp("completedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [
    index("reminders_user_due_index").on(table.userId, table.dueAt),
    index("reminders_application_index").on(table.applicationId),
  ]
);

export const documents = mysqlTable(
  "documents",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    fileKey: varchar("fileKey", { length: 500 }).notNull(),
    fileUrl: text("fileUrl").notNull(),
    filename: varchar("filename", { length: 500 }).notNull(),
    mimeType: varchar("mimeType", { length: 180 }).notNull(),
    type: mysqlEnum("type", documentTypes).notNull(),
    version: int("version").notNull().default(1),
    tags: json("tags").$type<string[]>(),
    expiresAt: timestamp("expiresAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [index("documents_user_type_index").on(table.userId, table.type)]
);

export const letterDrafts = mysqlTable(
  "letterDrafts",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    opportunityId: int("opportunityId"),
    applicationId: int("applicationId"),
    type: mysqlEnum("type", draftTypes).notNull(),
    title: varchar("title", { length: 300 }).notNull(),
    content: text("content").notNull(),
    version: int("version").notNull().default(1),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [index("letter_drafts_user_index").on(table.userId)]
);

export const notifications = mysqlTable(
  "notifications",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    type: mysqlEnum("type", ["deadline", "match", "digest", "system"]).notNull(),
    title: varchar("title", { length: 300 }).notNull(),
    body: text("body").notNull(),
    readAt: timestamp("readAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [index("notifications_user_read_index").on(table.userId, table.readAt)]
);

export const digestPreferences = mysqlTable(
  "digestPreferences",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    frequency: mysqlEnum("frequency", ["daily", "weekly", "off"]).notNull().default("weekly"),
    minimumScore: int("minimumScore").notNull().default(70),
    scheduleCronTaskUid: varchar("scheduleCronTaskUid", { length: 65 }),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("digest_preferences_user_unique").on(table.userId)]
);

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
export type OpportunityType = (typeof opportunityTypes)[number];
export type ApplicationStage = (typeof applicationStages)[number];
export type DocumentType = (typeof documentTypes)[number];
export type DraftType = (typeof draftTypes)[number];

/** People allowed to sign up while the site is invite-only (REGISTRATION_MODE=invite). */
export const invites = mysqlTable(
  "invites",
  {
    id: int("id").autoincrement().primaryKey(),
    email: varchar("email", { length: 320 }).notNull(),
    invitedByUserId: int("invitedByUserId"),
    note: varchar("note", { length: 200 }),
    acceptedAt: timestamp("acceptedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [uniqueIndex("invites_email_unique").on(table.email)]
);

/** Google-verified people who tried to sign in while the site was invite-only. */
export const accessRequests = mysqlTable(
  "accessRequests",
  {
    id: int("id").autoincrement().primaryKey(),
    email: varchar("email", { length: 320 }).notNull(),
    name: varchar("name", { length: 200 }),
    status: mysqlEnum("status", ["pending", "approved", "declined"]).notNull().default("pending"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    decidedAt: timestamp("decidedAt"),
  },
  table => [uniqueIndex("access_requests_email_unique").on(table.email), index("access_requests_status_index").on(table.status)]
);

export type Invite = typeof invites.$inferSelect;
export type AccessRequest = typeof accessRequests.$inferSelect;

/** Reusable answers to the questions applications keep asking ("Tell us about yourself", "Why this programme?"). */
export const answerBank = mysqlTable(
  "answerBank",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    question: varchar("question", { length: 500 }).notNull(),
    answer: text("answer").notNull(),
    tags: json("tags").$type<string[]>(),
    timesUsed: int("timesUsed").notNull().default(0),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [index("answer_bank_user_index").on(table.userId)]
);

/** The questions one application asks, with the answer prepared for it. */
export const applicationQuestions = mysqlTable(
  "applicationQuestions",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    applicationId: int("applicationId").notNull(),
    position: int("position").notNull().default(0),
    question: varchar("question", { length: 1000 }).notNull(),
    answer: text("answer"),
    answerSource: mysqlEnum("answerSource", ["empty", "bank", "ai", "edited"]).notNull().default("empty"),
    wordLimit: int("wordLimit"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [index("application_questions_app_index").on(table.applicationId), index("application_questions_user_index").on(table.userId)]
);

/** A member's Gmail link, used read-only to spot replies to their applications. */
export const mailConnections = mysqlTable(
  "mailConnections",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    provider: mysqlEnum("provider", ["gmail"]).notNull().default("gmail"),
    email: varchar("email", { length: 320 }),
    refreshTokenEnc: text("refreshTokenEnc").notNull(),
    status: mysqlEnum("status", ["active", "error", "revoked"]).notNull().default("active"),
    lastError: varchar("lastError", { length: 500 }),
    lastSyncedAt: timestamp("lastSyncedAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
    updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  },
  table => [uniqueIndex("mail_connections_user_unique").on(table.userId)]
);

/** Emails matched to an application. Only matched mail is stored, and only its headers and preview. */
export const mailEvents = mysqlTable(
  "mailEvents",
  {
    id: int("id").autoincrement().primaryKey(),
    userId: int("userId").notNull(),
    applicationId: int("applicationId").notNull(),
    messageId: varchar("messageId", { length: 128 }).notNull(),
    threadId: varchar("threadId", { length: 128 }),
    fromAddress: varchar("fromAddress", { length: 320 }),
    subject: varchar("subject", { length: 500 }),
    snippet: varchar("snippet", { length: 500 }),
    classification: mysqlEnum("classification", replyStatuses).notNull().default("other"),
    receivedAt: timestamp("receivedAt").notNull(),
    seenAt: timestamp("seenAt"),
    createdAt: timestamp("createdAt").defaultNow().notNull(),
  },
  table => [uniqueIndex("mail_events_user_message_unique").on(table.userId, table.messageId), index("mail_events_application_index").on(table.applicationId)]
);

export type AnswerBankEntry = typeof answerBank.$inferSelect;
export type ApplicationQuestion = typeof applicationQuestions.$inferSelect;
export type MailEvent = typeof mailEvents.$inferSelect;
export type ReplyStatus = (typeof replyStatuses)[number];
