import type { Express } from "express";
import { storageGetSignedUrl } from "../storage";
import { sdk } from "./sdk";

/**
 * Serves vault files at /manus-storage/{key} by redirecting to a short-lived signed URL.
 *
 * Files are private: vault keys start with "{userId}/", and only the signed-in owner of
 * that prefix may download them. (The original Manus template served any key to anyone,
 * which is unsafe once strangers can sign up.)
 */
export function registerStorageProxy(app: Express) {
  app.get("/manus-storage/*", async (req, res) => {
    const key = (req.params as Record<string, string>)[0];
    if (!key || key.includes("..")) {
      res.status(400).send("Missing storage key");
      return;
    }

    let userId: number | null = null;
    try {
      const user = await sdk.authenticateRequest(req);
      userId = user.id;
    } catch {
      userId = null;
    }
    if (!userId || userId < 1 || !key.startsWith(`${userId}/`)) {
      res.status(404).send("Not found");
      return;
    }

    try {
      const url = await storageGetSignedUrl(key);
      if (!url) {
        res.status(502).send("Empty signed URL from backend");
        return;
      }
      res.set("Cache-Control", "no-store");
      res.redirect(307, url);
    } catch (err) {
      console.error("[StorageProxy] failed:", err instanceof Error ? err.message : err);
      res.status(502).send("Storage proxy error");
    }
  });
}
