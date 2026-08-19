import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import {
  applications,
  documents,
  InsertUser,
  letterDrafts,
  matchScores,
  notifications,
  opportunities,
  profiles,
  sources,
  users,
} from "../drizzle/schema";
import { ENV } from "./_core/env";

let _db: ReturnType<typeof drizzle> | null = null;

export async function getDb() {
  if (!_db && process.env.DATABASE_URL) {
    try {
      _db = drizzle(process.env.DATABASE_URL);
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
  values.role = user.role ?? (user.openId === ENV.ownerOpenId ? "admin" : "user");
  updateSet.role = values.role;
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
  return db.select().from(sources).where(eq(sources.userId, userId)).orderBy(desc(sources.updatedAt));
}

export async function getSourceForUser(userId: number, sourceId: number) {
  const db = await getDb();
  if (!db) return undefined;
  return (await db.select().from(sources).where(and(eq(sources.id, sourceId), eq(sources.userId, userId))).limit(1))[0];
}

export async function addSource(userId: number, values: Omit<typeof sources.$inferInsert, "userId" | "id">) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const result = await db.insert(sources).values({ userId, ...values });
  return (await db.select().from(sources).where(eq(sources.id, Number(result[0].insertId))).limit(1))[0];
}

export async function listOpportunityFeed(
  userId: number,
  filters: { type?: (typeof opportunities.$inferSelect)["type"]; minScore?: number; deadlineBefore?: Date }
) {
  const db = await getDb();
  if (!db) return [];
  const conditions = [eq(opportunities.status, "active")];
  if (filters.type) conditions.push(eq(opportunities.type, filters.type));
  if (filters.minScore !== undefined) conditions.push(gte(matchScores.overall, filters.minScore));
  if (filters.deadlineBefore) conditions.push(lte(opportunities.deadlineAt, filters.deadlineBefore));
  return db
    .select({ opportunity: opportunities, source: sources, match: matchScores })
    .from(opportunities)
    .leftJoin(sources, eq(opportunities.sourceId, sources.id))
    .leftJoin(matchScores, and(eq(matchScores.opportunityId, opportunities.id), eq(matchScores.userId, userId)))
    .where(and(...conditions))
    .orderBy(desc(matchScores.overall), opportunities.deadlineAt);
}

export async function getOpportunity(opportunityId: number) {
  const db = await getDb();
  if (!db) return undefined;
  return (await db.select().from(opportunities).where(eq(opportunities.id, opportunityId)).limit(1))[0];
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
