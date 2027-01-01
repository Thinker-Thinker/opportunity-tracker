import { timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { ENV } from "./_core/env";
import { sdk } from "./_core/sdk";
import { runSourceCollection } from "./opportunityEngine";
import { getDb, syncInboxCheckReminder } from "./db";
import { profiles } from "../drizzle/schema";
import { syncAllMail } from "./gmail";
import { sendDailyDigests } from "./automation";

export async function handleSourceRefresh(req: Request, res: Response) {
  const receivedAt = Date.now();
  console.info("[Source refresh] Scheduled callback received", { method: req.method, path: req.originalUrl });
  try {
    const caller = await authenticateCron(req);
    if (!caller) {
      console.warn("[Source refresh] Rejected non-cron callback", { elapsedMs: Date.now() - receivedAt });
      return res.status(403).json({ error: "cron-only" });
    }
    const user = { taskUid: caller };
    console.info("[Source refresh] Cron authentication accepted", { taskUid: user.taskUid, elapsedMs: Date.now() - receivedAt });
    const result = await runSourceCollection();
    const db = await getDb();
    const profileRows = db ? await db.select({ userId: profiles.userId, inboxCheckFrequency: profiles.inboxCheckFrequency }).from(profiles) : [];
    await Promise.all(profileRows.filter(profile => profile.inboxCheckFrequency !== "off").map(profile => syncInboxCheckReminder(profile.userId, profile.inboxCheckFrequency)));
    console.info("[Source refresh] Scheduled callback completed", { taskUid: user.taskUid, elapsedMs: Date.now() - receivedAt, result });
    return res.json({ ok: true, taskUid: user.taskUid, result, inboxCheckRoutines: profileRows.length });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown scheduled collection error";
    console.error("[Source refresh] Scheduled callback failed", { message, elapsedMs: Date.now() - receivedAt });
    return res.status(500).json({ error: message, context: { url: req.originalUrl }, timestamp: new Date().toISOString() });
  }
}

/** Checks members' linked Gmail for replies, then sends each member at most one "steps for today" notice a day. */
export async function handleAssistantCheck(req: Request, res: Response) {
  const caller = await authenticateCron(req);
  if (!caller) return res.status(403).json({ error: "cron-only" });
  try {
    const mail = await syncAllMail();
    const digests = await sendDailyDigests();
    return res.json({ ok: true, mail, digests });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Assistant check failed";
    console.error("[Assistant check] failed", message);
    return res.status(500).json({ error: message });
  }
}

/** True when the header carries exactly the configured CRON_SECRET (constant-time compare). */
export function hasValidCronSecret(authorization: string | undefined, secret = ENV.cronSecret) {
  if (!secret || secret.length < 16 || typeof authorization !== "string") return false;
  if (!authorization.startsWith("Bearer ")) return false;
  const given = Buffer.from(authorization.slice(7));
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * Identifies the scheduler. Off Manus, any scheduler (GitHub Actions, Render cron, cron-job.org)
 * sends "Authorization: Bearer $CRON_SECRET". On Manus, the platform's cron session is accepted.
 * Returns a label for logs, or null when the caller is not the scheduler.
 */
async function authenticateCron(req: Request): Promise<string | null> {
  if (hasValidCronSecret(req.headers.authorization)) return "cron-secret";
  if (ENV.authMode !== "manus") return null;
  try {
    const user = await sdk.authenticateRequest(req);
    return user.isCron && user.taskUid ? user.taskUid : null;
  } catch {
    return null;
  }
}
