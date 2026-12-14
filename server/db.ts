import { and, desc, eq, gte, isNull, like, lte, notInArray, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import { mysqlConnectionConfig } from "./_core/dbConnection";
import {
  applications,
  documents,
  InsertUser,
  letterDrafts,
  matchScores,
  notifications,
  opportunities,
  profiles,
  reminders,
  savedSearches,
  sources,
  users,
} from "../drizzle/schema";
import { ENV } from "./_core/env";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle({ connection: mysqlConnectionConfig(process.env.DATABASE_URL) });
    } catch (error) {
      console.warn("[Database] Failed to connect:", error);
      _db = null;
    }
  }
  return _db;
}

export async function upsertUser(user: InsertUser): Promise<void> {
  if (!user.openId) throw new Error("User openId is required for upsert");
  const db = await getDb();
  if (!db) return;

  const values: InsertUser = { openId: user.openId, lastSignedIn: new Date() };
  const updateSet: Record<string, unknown> = { lastSignedIn: new Date() };
  for (const field of ["name", "email", "loginMethod"] as const) {
    if (user[field] !== undefined) {
      values[field] = user[field] ?? null;
      updateSet[field] = user[field] ?? null;
    }
  }
  const isOwner = user.openId === ENV.ownerOpenId;
  values.role = user.role ?? (isOwner ? "admin" : "user");
  // Only overwrite an existing role when the caller states one (or for the configured owner),
  // so a routine "last signed in" update never demotes an admin.
  if (user.role !== undefined || isOwner) updateSet.role = values.role;
  await db.insert(users).values(values).onDuplicateKeyUpdate({ set: updateSet });
}

export async function getUserByOpenId(openId: string) {
  const db = await getDb();
  if (!db) return undefined;
  return (await db.select().from(users).where(eq(users.openId, openId)).limit(1))[0];
}

export async function getProfile(userId: number) {
  const db = await getDb();
  if (!db) return undefined;
  return (await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1))[0];
}

export async function saveProfile(
  userId: number,
  values: Partial<typeof profiles.$inferInsert>
) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db
    .insert(profiles)
    .values({ userId, ...values })
    .onDuplicateKeyUpdate({ set: { ...values, updatedAt: new Date() } });
  return getProfile(userId);
}

export async function listSources(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select()
    .from(sources)
    .where(or(eq(sources.userId, userId), eq(sources.isBuiltIn, true), eq(sources.reviewStatus, "approved")))
    .orderBy(desc(sources.isBuiltIn), desc(sources.updatedAt));
}

export async function getSourceForUser(userId: number, sourceId: number) {
  const db = await getDb();
  if (!db) return undefined;
  return (await db.select().from(sources).where(and(eq(sources.id, sourceId), eq(sources.userId, userId))).limit(1))[0];
}

export async function addSource(userId: number, values: Omit<typeof sources.$inferInsert, "userId" | "id">) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const reviewStatus = values.shareRequested ? "pending_review" : "private";
  const result = await db.insert(sources).values({ userId, ...values, isBuiltIn: false, reviewStatus });
  return (await db.select().from(sources).where(eq(sources.id, Number(result[0].insertId))).limit(1))[0];
}

export async function listOpportunityFeed(
  userId: number,
  filters: { type?: (typeof opportunities.$inferSelect)["type"]; minScore?: number; deadlineBefore?: Date; mode?: "tailored" | "open"; search?: string }
) {
  const db = await getDb();
  if (!db) return [];
  const conditions = [eq(opportunities.status, "active"), or(eq(opportunities.ownerId, userId), isNull(opportunities.ownerId))!];
  if (filters.type) conditions.push(eq(opportunities.type, filters.type));
  if (filters.minScore !== undefined) conditions.push(gte(matchScores.overall, filters.minScore));
  if (filters.deadlineBefore) conditions.push(lte(opportunities.deadlineAt, filters.deadlineBefore));
  if (filters.search?.trim()) {
    const search = `%${filters.search.trim().slice(0, 120)}%`;
    conditions.push(or(like(opportunities.title, search), like(opportunities.description, search), like(opportunities.organization, search))!);
  }
  if (filters.mode !== "open") {
    const profile = await getProfile(userId);
    const interests = Array.from(new Set([...(profile?.interests ?? []), ...(profile?.domains ?? []), ...(profile?.transitionInterests ?? [])]))
      .map(value => value.trim())
      .filter(value => value.length >= 3)
      .slice(0, 12);
    if (profile?.preferredOpportunityTypes?.length) conditions.push(or(...profile.preferredOpportunityTypes.map(type => eq(opportunities.type, type)))!);
    if (profile?.excludedOpportunityTypes?.length) conditions.push(notInArray(opportunities.type, profile.excludedOpportunityTypes));
    if (profile?.excludedSourceIds?.length) conditions.push(or(isNull(opportunities.sourceId), notInArray(opportunities.sourceId, profile.excludedSourceIds))!);
    for (const keyword of (profile?.excludedKeywords ?? []).map(value => value.trim()).filter(Boolean).slice(0, 30)) {
      const pattern = `%${keyword.slice(0, 120)}%`;
      conditions.push(sql`(${opportunities.title} NOT LIKE ${pattern} AND COALESCE(${opportunities.description}, '') NOT LIKE ${pattern})`);
    }
    if (interests.length) {
      conditions.push(or(...interests.flatMap(interest => [like(opportunities.title, `%${interest}%`), like(opportunities.description, `%${interest}%`)]))!);
    }
  }
  return db
    .select({ opportunity: opportunities, source: sources, match: matchScores })
    .from(opportunities)
    .leftJoin(sources, eq(opportunities.sourceId, sources.id))
    .leftJoin(matchScores, and(eq(matchScores.opportunityId, opportunities.id), eq(matchScores.userId, userId)))
    .where(and(...conditions))
    .orderBy(desc(matchScores.overall), opportunities.deadlineAt);
}

export async function listSavedSearches(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(savedSearches).where(eq(savedSearches.userId, userId)).orderBy(desc(savedSearches.updatedAt));
}

export async function createSavedSearch(
  userId: number,
  values: Omit<typeof savedSearches.$inferInsert, "userId" | "id" | "createdAt" | "updatedAt">
) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const result = await db.insert(savedSearches).values({ userId, ...values });
  return (await db.select().from(savedSearches).where(eq(savedSearches.id, Number(result[0].insertId))).limit(1))[0];
}

export async function deleteSavedSearch(userId: number, id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db.delete(savedSearches).where(and(eq(savedSearches.id, id), eq(savedSearches.userId, userId)));
  return { success: true } as const;
}

export async function getOpportunity(opportunityId: number) {
  const db = await getDb();
  if (!db) return undefined;
  return (await db.select().from(opportunities).where(eq(opportunities.id, opportunityId)).limit(1))[0];
}

/** An opportunity this member may see: shared catalogue items, or their own private ones. */
export async function getVisibleOpportunity(userId: number, opportunityId: number) {
  const db = await getDb();
  if (!db) return undefined;
  return (
    await db
      .select()
      .from(opportunities)
      .where(and(eq(opportunities.id, opportunityId), or(isNull(opportunities.ownerId), eq(opportunities.ownerId, userId))))
      .limit(1)
  )[0];
}

export async function getOwnApplication(userId: number, applicationId: number) {
  const db = await getDb();
  if (!db) return undefined;
  return (await db.select().from(applications).where(and(eq(applications.id, applicationId), eq(applications.userId, userId))).limit(1))[0];
}

export async function listApplications(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db
    .select({ application: applications, opportunity: opportunities, match: matchScores })
    .from(applications)
    .innerJoin(opportunities, eq(applications.opportunityId, opportunities.id))
    .leftJoin(matchScores, and(eq(matchScores.opportunityId, opportunities.id), eq(matchScores.userId, userId)))
    .where(eq(applications.userId, userId))
    .orderBy(applications.deadlineAt, desc(applications.updatedAt));
}

export async function saveApplication(
  userId: number,
  opportunityId: number,
  values: Partial<Omit<typeof applications.$inferInsert, "userId" | "opportunityId">>
) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db
    .insert(applications)
    .values({ userId, opportunityId, ...values })
    .onDuplicateKeyUpdate({ set: { ...values, updatedAt: new Date() } });
  return (
    await db
      .select()
      .from(applications)
      .where(and(eq(applications.userId, userId), eq(applications.opportunityId, opportunityId)))
      .limit(1)
  )[0];
}

export async function listDocuments(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(documents).where(eq(documents.userId, userId)).orderBy(desc(documents.updatedAt));
}

export async function addDocument(userId: number, values: Omit<typeof documents.$inferInsert, "userId" | "id">) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const versions = await db
    .select({ version: documents.version })
    .from(documents)
    .where(and(eq(documents.userId, userId), eq(documents.type, values.type), eq(documents.filename, values.filename)))
    .orderBy(desc(documents.version))
    .limit(1);
  const version = (versions[0]?.version ?? 0) + 1;
  const result = await db.insert(documents).values({ userId, ...values, version });
  return (await db.select().from(documents).where(eq(documents.id, Number(result[0].insertId))).limit(1))[0];
}

export async function listDrafts(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(letterDrafts).where(eq(letterDrafts.userId, userId)).orderBy(desc(letterDrafts.updatedAt));
}

export async function saveDraft(
  userId: number,
  values: Omit<typeof letterDrafts.$inferInsert, "userId" | "id">
) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const result = await db.insert(letterDrafts).values({ userId, ...values });
  return (await db.select().from(letterDrafts).where(eq(letterDrafts.id, Number(result[0].insertId))).limit(1))[0];
}

export async function updateDraft(userId: number, id: number, content: string) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db
    .update(letterDrafts)
    .set({ content, updatedAt: new Date(), version: sql`${letterDrafts.version} + 1` })
    .where(and(eq(letterDrafts.id, id), eq(letterDrafts.userId, userId)));
  return (await db.select().from(letterDrafts).where(and(eq(letterDrafts.id, id), eq(letterDrafts.userId, userId))).limit(1))[0];
}

export async function setMatchFeedback(userId: number, opportunityId: number, feedback: "up" | "down") {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db
    .update(matchScores)
    .set({ feedback, updatedAt: new Date() })
    .where(and(eq(matchScores.userId, userId), eq(matchScores.opportunityId, opportunityId)));
}

export async function listNotifications(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(notifications).where(eq(notifications.userId, userId)).orderBy(desc(notifications.createdAt)).limit(30);
}

export async function listReminders(userId: number) {
  const db = await getDb();
  if (!db) return [];
  return db.select().from(reminders).where(eq(reminders.userId, userId)).orderBy(reminders.status, reminders.dueAt).limit(80);
}

export async function createReminder(userId: number, values: Omit<typeof reminders.$inferInsert, "userId" | "id">) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const result = await db.insert(reminders).values({ userId, ...values });
  return (await db.select().from(reminders).where(eq(reminders.id, Number(result[0].insertId))).limit(1))[0];
}

export async function completeReminder(userId: number, id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const current = (await db.select().from(reminders).where(and(eq(reminders.id, id), eq(reminders.userId, userId))).limit(1))[0];
  if (!current) return undefined;
  await db.update(reminders).set({ status: "done", completedAt: new Date(), updatedAt: new Date() }).where(and(eq(reminders.id, id), eq(reminders.userId, userId)));
  if (current.type === "inbox_check") {
    const profile = await getProfile(userId);
    if (profile?.inboxCheckFrequency && profile.inboxCheckFrequency !== "off") await syncInboxCheckReminder(userId, profile.inboxCheckFrequency);
  }
  return (await db.select().from(reminders).where(and(eq(reminders.id, id), eq(reminders.userId, userId))).limit(1))[0];
}

function nextInboxCheckAt(frequency: "daily" | "weekly") {
  const dueAt = new Date();
  dueAt.setHours(9, 0, 0, 0);
  if (frequency === "daily") dueAt.setDate(dueAt.getDate() + 1);
  else dueAt.setDate(dueAt.getDate() + 7);
  return dueAt;
}

export async function syncInboxCheckReminder(userId: number, frequency: "daily" | "weekly" | "off") {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const existing = (await db.select().from(reminders).where(and(eq(reminders.userId, userId), eq(reminders.type, "inbox_check"), eq(reminders.status, "active"))).limit(1))[0];
  if (frequency === "off") {
    if (existing) await db.update(reminders).set({ status: "done", completedAt: new Date(), updatedAt: new Date() }).where(eq(reminders.id, existing.id));
    return undefined;
  }
  const dueAt = nextInboxCheckAt(frequency);
  const title = frequency === "daily" ? "Check your inbox for application updates" : "Weekly inbox check: collect application updates";
  if (existing) {
    await db.update(reminders).set({ title, dueAt, updatedAt: new Date() }).where(eq(reminders.id, existing.id));
    return (await db.select().from(reminders).where(eq(reminders.id, existing.id)).limit(1))[0];
  }
  return createReminder(userId, { applicationId: null, type: "inbox_check", title, dueAt });
}
