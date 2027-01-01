import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { parse as parseCookieHeader } from "cookie";
import type { Express, Request, Response } from "express";
import { and, eq, inArray } from "drizzle-orm";
import { applications, mailConnections, mailEvents, notifications, opportunities } from "../drizzle/schema";
import { getDb } from "./db";
import { ENV } from "./_core/env";
import { sdk } from "./_core/sdk";
import { getSessionCookieOptions } from "./_core/cookies";
import { resolveBaseUrl } from "./_core/standaloneAuth";
import { classifyReply, matchMailToApplication, stageAfterReply, type MatchableApplication } from "@shared/assistant";

/**
 * Optional Gmail link, read-only. The app looks at recent mail, keeps only messages that match one of the
 * member's applications (sender, subject and preview), and uses them to update that application.
 * Nothing is sent, deleted or labelled. The refresh token is stored encrypted.
 */

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";
export const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.readonly";
const STATE_COOKIE = "ot_gmail_state";
const MAX_MESSAGES_PER_SYNC = 150;

// ---------- Token encryption ----------

function tokenKey() {
  const secret = process.env.MAIL_TOKEN_KEY || ENV.cookieSecret;
  if (!secret) throw new Error("Set JWT_SECRET (or MAIL_TOKEN_KEY) before connecting Gmail.");
  return createHash("sha256").update(`gmail-token|${secret}`).digest();
}

export function encryptToken(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", tokenKey(), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64"), cipher.getAuthTag().toString("base64"), body.toString("base64")].join(".");
}

export function decryptToken(sealed: string) {
  const [version, iv, tag, body] = sealed.split(".");
  if (version !== "v1" || !iv || !tag || !body) throw new Error("Unreadable token");
  const decipher = createDecipheriv("aes-256-gcm", tokenKey(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(body, "base64")), decipher.final()]).toString("utf8");
}

export function gmailAvailable() {
  return ENV.authMode === "google" && Boolean(ENV.googleClientId && ENV.googleClientSecret);
}

function gmailRedirectUri(req: Request) {
  return `${resolveBaseUrl(req)}/api/integrations/gmail/callback`;
}

// ---------- Connect and disconnect ----------

export function registerGmailRoutes(app: Express) {
  app.get("/api/integrations/gmail/start", async (req: Request, res: Response) => {
    if (!gmailAvailable()) return res.redirect(302, "/today?gmail=unavailable");
    let user;
    try {
      user = await sdk.authenticateRequest(req);
    } catch {
      return res.redirect(302, "/");
    }
    const nonce = randomBytes(24).toString("base64url");
    res.cookie(STATE_COOKIE, `${user.id}.${nonce}`, { ...getSessionCookieOptions(req), maxAge: 10 * 60 * 1000 });
    const url = new URL(GOOGLE_AUTH_URL);
    url.searchParams.set("client_id", ENV.googleClientId);
    url.searchParams.set("redirect_uri", gmailRedirectUri(req));
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", `openid email ${GMAIL_SCOPE}`);
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("include_granted_scopes", "true");
    url.searchParams.set("login_hint", user.email ?? "");
    url.searchParams.set("state", nonce);
    res.redirect(302, url.toString());
  });

  app.get("/api/integrations/gmail/callback", async (req: Request, res: Response) => {
    const stored = parseCookieHeader(req.headers.cookie ?? "")[STATE_COOKIE] ?? "";
    res.clearCookie(STATE_COOKIE, { ...getSessionCookieOptions(req) });
    const [storedUserId, storedNonce] = stored.split(".");
    const state = typeof req.query.state === "string" ? req.query.state : "";
    const code = typeof req.query.code === "string" ? req.query.code : "";
    if (!storedNonce || !state || storedNonce.length !== state.length || !timingSafeEqual(Buffer.from(storedNonce), Buffer.from(state))) return res.redirect(302, "/today?gmail=failed");
    if (!code) return res.redirect(302, "/today?gmail=cancelled");
    try {
      const user = await sdk.authenticateRequest(req);
      if (String(user.id) !== storedUserId) return res.redirect(302, "/today?gmail=failed");
      const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code, client_id: ENV.googleClientId, client_secret: ENV.googleClientSecret, redirect_uri: gmailRedirectUri(req), grant_type: "authorization_code" }),
      });
      const tokens = (await tokenResponse.json()) as { access_token?: string; refresh_token?: string; scope?: string };
      if (!tokenResponse.ok || !tokens.access_token || !tokens.refresh_token) return res.redirect(302, "/today?gmail=failed");
      if (!tokens.scope?.includes(GMAIL_SCOPE)) return res.redirect(302, "/today?gmail=scope");
      const info = (await (await fetch(GOOGLE_USERINFO_URL, { headers: { Authorization: `Bearer ${tokens.access_token}` } })).json()) as { email?: string };
      const db = await getDb();
      if (!db) throw new Error("Database unavailable");
      const values = { userId: user.id, email: info.email ?? null, refreshTokenEnc: encryptToken(tokens.refresh_token), status: "active" as const, lastError: null };
      await db.insert(mailConnections).values(values).onDuplicateKeyUpdate({ set: { ...values, updatedAt: new Date() } });
      syncMailForUser(user.id).catch(error => console.warn("[Gmail] First sync failed", error instanceof Error ? error.message : error));
      return res.redirect(302, "/today?gmail=connected");
    } catch (error) {
      console.warn("[Gmail] Connect failed", error instanceof Error ? error.message : error);
      return res.redirect(302, "/today?gmail=failed");
    }
  });
}

export async function disconnectGmail(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const connection = (await db.select().from(mailConnections).where(eq(mailConnections.userId, userId)).limit(1))[0];
  if (connection) {
    try {
      await fetch(GOOGLE_REVOKE_URL, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: decryptToken(connection.refreshTokenEnc) }) });
    } catch (error) {
      console.warn("[Gmail] Revoke failed; removing the link anyway", error instanceof Error ? error.message : error);
    }
    await db.delete(mailConnections).where(eq(mailConnections.userId, userId));
  }
  return { ok: true };
}

// ---------- Reading mail ----------

export type MailSummary = { id: string; threadId: string | null; from: string; subject: string; snippet: string; receivedAt: Date };

async function accessToken(refreshToken: string) {
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: ENV.googleClientId, client_secret: ENV.googleClientSecret, refresh_token: refreshToken, grant_type: "refresh_token" }),
  });
  const body = (await response.json()) as { access_token?: string; error?: string };
  if (!response.ok || !body.access_token) {
    const error = new Error(body.error === "invalid_grant" ? "Gmail access was removed. Connect it again." : `Google refused the token refresh (${response.status}).`);
    (error as Error & { revoked?: boolean }).revoked = body.error === "invalid_grant";
    throw error;
  }
  return body.access_token;
}

async function listRecentMail(token: string, newerThanDays: number): Promise<MailSummary[]> {
  const query = `newer_than:${newerThanDays}d -in:sent -in:chats -category:promotions -category:social -category:forums`;
  const ids: Array<{ id: string; threadId?: string }> = [];
  let pageToken: string | undefined;
  do {
    const url = new URL(`${GMAIL_API}/messages`);
    url.searchParams.set("q", query);
    url.searchParams.set("maxResults", "100");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) throw new Error(`Gmail list failed (${response.status})`);
    const page = (await response.json()) as { messages?: Array<{ id: string; threadId?: string }>; nextPageToken?: string };
    ids.push(...(page.messages ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken && ids.length < MAX_MESSAGES_PER_SYNC);
  const summaries: MailSummary[] = [];
  for (let index = 0; index < Math.min(ids.length, MAX_MESSAGES_PER_SYNC); index += 10) {
    const batch = ids.slice(index, index + 10);
    const results = await Promise.all(
      batch.map(async ({ id }) => {
        const url = new URL(`${GMAIL_API}/messages/${encodeURIComponent(id)}`);
        url.searchParams.set("format", "metadata");
        ["From", "Subject", "Date"].forEach(header => url.searchParams.append("metadataHeaders", header));
        const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
        if (!response.ok) return null;
        const message = (await response.json()) as { id: string; threadId?: string; snippet?: string; internalDate?: string; payload?: { headers?: Array<{ name: string; value: string }> } };
        const header = (name: string) => message.payload?.headers?.find(item => item.name.toLowerCase() === name.toLowerCase())?.value ?? "";
        return { id: message.id, threadId: message.threadId ?? null, from: header("From"), subject: header("Subject"), snippet: decodeEntities(message.snippet ?? ""), receivedAt: new Date(Number(message.internalDate ?? Date.now())) } satisfies MailSummary;
      })
    );
    results.forEach(result => result && summaries.push(result));
  }
  return summaries;
}

function decodeEntities(text: string) {
  return text.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
}

function summarize(subject: string, snippet: string) {
  const text = snippet.trim() || subject.trim();
  return text.length > 180 ? `${text.slice(0, 177)}…` : text;
}

/**
 * Matches mail to the member's open applications and records what it finds.
 * Exported separately from the Gmail calls so it can be tested and reused for other mail sources.
 */
export async function applyMailToApplications(userId: number, messages: MailSummary[]) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const rows = await db
    .select({ application: applications, opportunity: opportunities })
    .from(applications)
    .innerJoin(opportunities, eq(applications.opportunityId, opportunities.id))
    .where(and(eq(applications.userId, userId), inArray(applications.stage, ["preparing", "applied", "under_review", "interview"])));
  const candidates: MatchableApplication[] = rows.map(({ application, opportunity }) => ({
    applicationId: application.id,
    title: opportunity.title,
    organization: opportunity.organization,
    contactEmail: application.contactEmail,
    portalUrl: application.portalUrl ?? opportunity.applicationUrl ?? (opportunity.url.startsWith("http") ? opportunity.url : null),
  }));
  if (!candidates.length) return { matched: 0, updated: 0 };
  let matched = 0;
  let updated = 0;
  const sorted = [...messages].sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime());
  for (const mail of sorted) {
    const match = matchMailToApplication(mail, candidates);
    if (!match) continue;
    const row = rows.find(item => item.application.id === match.applicationId)!;
    // Mail sent before the member applied is usually marketing or an old thread.
    if (row.application.appliedAt && mail.receivedAt < new Date(row.application.appliedAt.getTime() - 86_400_000)) continue;
    const classification = classifyReply(mail.subject, mail.snippet);
    const inserted = await db
      .insert(mailEvents)
      .ignore()
      .values({
        userId,
        applicationId: match.applicationId,
        messageId: mail.id.slice(0, 128),
        threadId: mail.threadId?.slice(0, 128) ?? null,
        fromAddress: mail.from.slice(0, 320),
        subject: mail.subject.slice(0, 500),
        snippet: mail.snippet.slice(0, 500),
        classification,
        receivedAt: mail.receivedAt,
      });
    const affected = Number((inserted as unknown as [{ affectedRows?: number }])[0]?.affectedRows ?? 0);
    if (!affected) continue;
    matched += 1;
    if (classification === "other") continue;
    const application = row.application;
    if (application.lastReplyAt && application.lastReplyAt > mail.receivedAt) continue;
    const nextStage = stageAfterReply(application.stage, classification);
    const summary = summarize(mail.subject, mail.snippet);
    await db
      .update(applications)
      .set({ replyStatus: classification, lastReplyAt: mail.receivedAt, lastReplySummary: summary.slice(0, 500), ...(nextStage ? { stage: nextStage as typeof application.stage } : {}) })
      .where(eq(applications.id, application.id));
    Object.assign(application, { replyStatus: classification, lastReplyAt: mail.receivedAt, lastReplySummary: summary, stage: nextStage ?? application.stage });
    const headline: Record<string, string> = {
      acknowledged: "confirmed they received your application",
      request: "asked you for something",
      interview: "wants to interview or test you",
      offer: "sent good news",
      rejected: "replied with a decision",
    };
    await db.insert(notifications).values({ userId, type: "system", title: `${row.opportunity.organization || row.opportunity.title} ${headline[classification]}`.slice(0, 300), body: summary });
    updated += 1;
  }
  return { matched, updated };
}

export async function syncMailForUser(userId: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const connection = (await db.select().from(mailConnections).where(eq(mailConnections.userId, userId)).limit(1))[0];
  if (!connection || connection.status === "revoked") return { connected: false as const };
  try {
    const token = await accessToken(decryptToken(connection.refreshTokenEnc));
    const sinceDays = connection.lastSyncedAt ? Math.max(2, Math.ceil((Date.now() - connection.lastSyncedAt.getTime()) / 86_400_000) + 1) : 45;
    const messages = await listRecentMail(token, Math.min(sinceDays, 60));
    const result = await applyMailToApplications(userId, messages);
    await db.update(mailConnections).set({ lastSyncedAt: new Date(), status: "active", lastError: null }).where(eq(mailConnections.userId, userId));
    return { connected: true as const, scanned: messages.length, ...result };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Mail check failed";
    const revoked = Boolean((error as { revoked?: boolean }).revoked);
    await db.update(mailConnections).set({ status: revoked ? "revoked" : "error", lastError: message.slice(0, 500) }).where(eq(mailConnections.userId, userId));
    throw error;
  }
}

export async function syncAllMail() {
  const db = await getDb();
  if (!db) return { users: 0, failed: 0 };
  const rows = await db.select({ userId: mailConnections.userId }).from(mailConnections).where(eq(mailConnections.status, "active"));
  let failed = 0;
  for (const { userId } of rows) {
    try {
      await syncMailForUser(userId);
    } catch {
      failed += 1;
    }
  }
  return { users: rows.length, failed };
}
