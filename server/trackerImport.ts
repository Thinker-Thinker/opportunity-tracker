import { createHash } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { applications, opportunities, sources } from "../drizzle/schema";
import { getDb } from "./db";
import type { TrackerImportRow } from "@shared/trackerImport";

const IMPORT_SOURCE_NAME = "My own entries";

/** Each member gets one paused, private source that holds the rows they imported, so the crawler never touches it. */
export async function ensurePersonalSource(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const existing = (
    await db.select().from(sources).where(and(eq(sources.userId, userId), eq(sources.name, IMPORT_SOURCE_NAME))).limit(1)
  )[0];
  if (existing) return existing;
  await db.insert(sources).values({ userId, name: IMPORT_SOURCE_NAME, url: "import://tracker", type: "manual", status: "paused" });
  return (await db.select().from(sources).where(and(eq(sources.userId, userId), eq(sources.name, IMPORT_SOURCE_NAME))).limit(1))[0]!;
}

export function safeUrl(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

export async function importTrackerRows(userId: number, rows: TrackerImportRow[]) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const source = await ensurePersonalSource(userId);
  let imported = 0;
  for (const row of rows) {
    const title = row.title.trim().slice(0, 500);
    if (!title) continue;
    const url = safeUrl(row.url) ?? "import://tracker";
    const canonicalKey = createHash("sha256").update(`import|${userId}|${url}|${title.toLowerCase()}`).digest("hex");
    const deadlineAt = row.deadline ? new Date(`${row.deadline}T23:59:00Z`) : null;
    const values = {
      sourceId: source.id,
      ownerId: userId,
      canonicalKey,
      title,
      type: row.type,
      url,
      applicationUrl: safeUrl(row.url),
      description: row.notes?.slice(0, 4000) ?? null,
      deadlineAt,
      enrichmentStatus: "enriched" as const,
      destinationStatus: safeUrl(row.url) ? ("direct" as const) : ("source_page" as const),
      status: "active" as const,
      lastSeenAt: new Date(),
    };
    await db.insert(opportunities).values(values).onDuplicateKeyUpdate({ set: { ...values, updatedAt: new Date() } });
    const opportunity = (await db.select().from(opportunities).where(eq(opportunities.canonicalKey, canonicalKey)).limit(1))[0];
    if (!opportunity) continue;
    const applicationValues = { stage: row.stage, deadlineAt, notes: row.notes?.slice(0, 12_000) ?? null };
    await db
      .insert(applications)
      .values({ userId, opportunityId: opportunity.id, ...applicationValues })
      .onDuplicateKeyUpdate({ set: { ...applicationValues, updatedAt: new Date() } });
    imported += 1;
  }
  return { imported };
}
