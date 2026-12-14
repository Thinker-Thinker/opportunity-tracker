import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from '@shared/const';
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";
import { RateLimiter } from "./rateLimit";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
});

export const router = t.router;
export const publicProcedure = t.procedure;

const requireUser = t.middleware(async opts => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});

export const protectedProcedure = t.procedure.use(requireUser);

export const adminProcedure = t.procedure.use(
  t.middleware(async opts => {
    const { ctx, next } = opts;

    if (!ctx.user || ctx.user.role !== 'admin') {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  }),
);

/**
 * A protected procedure that each user may call at most `max` times per window.
 * Used on actions that cost money or crawl other sites (AI drafting, CV parsing, source runs),
 * so one account cannot exhaust the free AI quota or hammer third-party sites.
 */
export function limitedProcedure(name: string, max: number, windowMs: number) {
  const limiter = new RateLimiter(max, windowMs);
  return protectedProcedure.use(
    t.middleware(async ({ ctx, next }) => {
      const wait = limiter.take(`${name}:${ctx.user!.id}`);
      if (wait > 0) {
        const minutes = Math.max(1, Math.ceil(wait / 60_000));
        throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: `You've reached the limit for this action. Try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.` });
      }
      return next();
    }),
  );
}
