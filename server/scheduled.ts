import type { Request, Response } from "express";
import { sdk } from "./_core/sdk";
import { runSourceCollection } from "./opportunityEngine";
import { getDb, syncInboxCheckReminder } from "./db";
import { profiles } from "../drizzle/schema";

export async function handleSourceRefresh(req: Request, res: Response) {
  const receivedAt = Date.now();
  console.info("[Source refresh] Scheduled callback received", { method: req.method, path: req.originalUrl });
  try {
    const user = await sdk.authenticateRequest(req);
    if (!user.isCron || !user.taskUid) {
      console.warn("[Source refresh] Rejected non-cron callback", { elapsedMs: Date.now() - receivedAt });
      return res.status(403).json({ error: "cron-only" });
    }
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
