import type { NextFunction, Request, Response } from "express";

/**
 * Small in-memory fixed-window limiter. Good enough for one server instance (Render's free
 * tier runs one); swap for a shared store such as Redis if the site ever runs several.
 */
export class RateLimiter {
  private hits = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly max: number, private readonly windowMs: number) {}

  /** Records a hit and returns how long to wait in ms, or 0 when the hit is allowed. */
  take(key: string, now = Date.now()): number {
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      this.hits.set(key, { count: 1, resetAt: now + this.windowMs });
      if (this.hits.size > 50_000) this.sweep(now);
      return 0;
    }
    if (entry.count >= this.max) return entry.resetAt - now;
    entry.count += 1;
    return 0;
  }

  private sweep(now: number) {
    this.hits.forEach((entry, key) => {
      if (entry.resetAt <= now) this.hits.delete(key);
    });
  }
}

export function ipRateLimit(max: number, windowMs: number) {
  const limiter = new RateLimiter(max, windowMs);
  return (req: Request, res: Response, next: NextFunction) => {
    const wait = limiter.take(req.ip ?? "unknown");
    if (wait > 0) {
      res.setHeader("Retry-After", Math.ceil(wait / 1000));
      res.status(429).json({ error: "Too many requests. Please slow down and try again shortly." });
      return;
    }
    next();
  };
}
