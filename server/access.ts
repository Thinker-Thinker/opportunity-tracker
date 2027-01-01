import { and, desc, eq, ne, sql } from "drizzle-orm";
import { accessRequests, invites, opportunities, sources, users } from "../drizzle/schema";
import { ENV, isListedEmail } from "./_core/env";
import { getDb } from "./db";

/** Lower-cases and trims an email; returns "" for anything that is not email-shaped. */
export function normalizeEmail(value: string | null | undefined) {
  const email = (value ?? "").trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 320 ? email : "";
}

/**
 * Whether a Google-verified email may sign in. Existing accounts always may (closing sign-ups
 * never locks people out). New accounts need open registration, the owner/ALLOWED_EMAILS
 * list, or an invite.
 */
export async function canSignIn(rawEmail: string): Promise<boolean> {
  const email = normalizeEmail(rawEmail);
  if (!email) return false;
  if (ENV.registrationMode === "open" || isListedEmail(email)) return true;
  const db = await getDb();
  if (!db) return false;
  const existing = await db.select({ id: users.id }).from(users).where(sql`lower(${users.email}) = ${email}`).limit(1);
  if (existing.length) return true;
  const invited = await db.select({ id: invites.id }).from(invites).where(eq(invites.email, email)).limit(1);
  return invited.length > 0;
}

export async function markInviteAccepted(rawEmail: string) {
  const email = normalizeEmail(rawEmail);
  const db = await getDb();
  if (!db || !email) return;
  await db.update(invites).set({ acceptedAt: new Date() }).where(and(eq(invites.email, email), sql`${invites.acceptedAt} is null`));
}

/** Records (or refreshes) a pending request. A declined request stays declined. */
export async function recordAccessRequest(rawEmail: string, name: string | null) {
  const email = normalizeEmail(rawEmail);
  const db = await getDb();
  if (!db || !email) return;
  await db
    .insert(accessRequests)
    .values({ email, name: name?.slice(0, 200) ?? null })
    .onDuplicateKeyUpdate({ set: { name: name?.slice(0, 200) ?? null } });
}

export async function listAccess() {
  const db = await getDb();
  if (!db) return { mode: ENV.registrationMode, invites: [], requests: [], members: [], pendingSources: [] };
  const [inviteRows, requestRows, memberRows, pendingSources] = await Promise.all([
    db.select().from(invites).orderBy(desc(invites.createdAt)).limit(500),
    db.select().from(accessRequests).where(ne(accessRequests.status, "approved")).orderBy(desc(accessRequests.createdAt)).limit(500),
    db
      .select({ id: users.id, name: users.name, email: users.email, role: users.role, lastSignedIn: users.lastSignedIn, createdAt: users.createdAt })
      .from(users)
      .orderBy(desc(users.lastSignedIn))
      .limit(500),
    db
      .select({ id: sources.id, name: sources.name, url: sources.url, category: sources.category, qualityScore: sources.qualityScore, userId: sources.userId, createdAt: sources.createdAt })
      .from(sources)
      .where(and(eq(sources.reviewStatus, "pending_review"), eq(sources.isBuiltIn, false)))
      .orderBy(desc(sources.createdAt))
      .limit(200),
  ]);
  return { mode: ENV.registrationMode, invites: inviteRows, requests: requestRows, members: memberRows, pendingSources };
}

export async function addInvite(rawEmail: string, invitedByUserId: number, note?: string | null) {
  const email = normalizeEmail(rawEmail);
  if (!email) throw new Error("Enter a valid email address.");
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db
    .insert(invites)
    .values({ email, invitedByUserId, note: note?.slice(0, 200) ?? null })
    .onDuplicateKeyUpdate({ set: { note: note?.slice(0, 200) ?? null } });
  await db.update(accessRequests).set({ status: "approved", decidedAt: new Date() }).where(eq(accessRequests.email, email));
  return email;
}

export async function removeInvite(id: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  await db.delete(invites).where(eq(invites.id, id));
}

export async function decideAccessRequest(id: number, approve: boolean, deciderUserId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const [request] = await db.select().from(accessRequests).where(eq(accessRequests.id, id)).limit(1);
  if (!request) throw new Error("Request not found.");
  if (approve) {
    await addInvite(request.email, deciderUserId, "Approved access request");
  } else {
    await db.update(accessRequests).set({ status: "declined", decidedAt: new Date() }).where(eq(accessRequests.id, id));
  }
}

/** Publishes (or rejects) a member's shared source for everyone. */
export async function reviewSource(id: number, approve: boolean) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const now = new Date();
  if (approve) {
    await db.update(sources).set({ isPublic: true, reviewStatus: "approved", approvedAt: now, updatedAt: now }).where(eq(sources.id, id));
    await db.update(opportunities).set({ ownerId: null, updatedAt: now }).where(eq(opportunities.sourceId, id));
  } else {
    await db.update(sources).set({ reviewStatus: "rejected", isPublic: false, updatedAt: now }).where(eq(sources.id, id));
  }
}
