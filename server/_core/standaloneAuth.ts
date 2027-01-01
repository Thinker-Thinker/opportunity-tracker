import { randomBytes } from "node:crypto";
import { COOKIE_NAME, ONE_YEAR_MS } from "@shared/const";
import { parse as parseCookieHeader } from "cookie";
import type { Express, Request, Response } from "express";
import * as db from "../db";
import { getSessionCookieOptions } from "./cookies";
import { canSignIn, markInviteAccepted, recordAccessRequest } from "../access";
import { ENV } from "./env";
import { sdk } from "./sdk";

/**
 * Sign-in for running the site outside Manus.
 *
 * - AUTH_MODE=google: standard Google OAuth 2.0 authorization-code flow (openid email profile).
 * - AUTH_MODE=dev: a one-click local account for development. Refused when NODE_ENV=production.
 *
 * Both issue the same signed session cookie the rest of the app already understands.
 */

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const STATE_COOKIE = "ot_oauth_state";
const STATE_MAX_AGE_MS = 10 * 60 * 1000;

type GoogleUserInfo = {
  sub: string;
  email?: string;
  email_verified?: boolean;
  name?: string;
};

export function resolveBaseUrl(req: Request) {
  if (ENV.appUrl) return ENV.appUrl;
  const forwardedProto = String(req.headers["x-forwarded-proto"] ?? "").split(",")[0]?.trim();
  const protocol = forwardedProto || req.protocol;
  return `${protocol}://${req.get("host")}`;
}

export function googleRedirectUri(req: Request) {
  return `${resolveBaseUrl(req)}/api/auth/google/callback`;
}

export function buildGoogleAuthUrl(redirectUri: string, state: string) {
  const url = new URL(GOOGLE_AUTH_URL);
  url.searchParams.set("client_id", ENV.googleClientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");
  return url.toString();
}

async function establishSession(
  req: Request,
  res: Response,
  account: { openId: string; name: string; email: string | null; loginMethod: string },
) {
  const isOwner = account.loginMethod === "dev" || (Boolean(ENV.ownerEmail) && account.email?.toLowerCase() === ENV.ownerEmail);
  await db.upsertUser({
    openId: account.openId,
    name: account.name,
    email: account.email,
    loginMethod: account.loginMethod,
    lastSignedIn: new Date(),
    ...(isOwner ? { role: "admin" as const } : {}),
  });
  const token = await sdk.createSessionToken(account.openId, { name: account.name, expiresInMs: ONE_YEAR_MS });
  res.cookie(COOKIE_NAME, token, { ...getSessionCookieOptions(req), maxAge: ONE_YEAR_MS });
}

export function registerStandaloneAuthRoutes(app: Express) {
  app.get("/api/auth/config", (_req, res) => {
    res.json({ mode: ENV.authMode });
  });

  if (ENV.authMode === "google") {
    app.get("/api/auth/google/start", (req, res) => {
      if (!ENV.googleClientId || !ENV.googleClientSecret) {
        res.status(500).send("Google sign-in is not configured: set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.");
        return;
      }
      const state = randomBytes(24).toString("base64url");
      res.cookie(STATE_COOKIE, state, { ...getSessionCookieOptions(req), maxAge: STATE_MAX_AGE_MS });
      res.redirect(302, buildGoogleAuthUrl(googleRedirectUri(req), state));
    });

    app.get("/api/auth/google/callback", async (req, res) => {
      const code = typeof req.query.code === "string" ? req.query.code : "";
      const state = typeof req.query.state === "string" ? req.query.state : "";
      const expected = parseCookieHeader(req.headers.cookie ?? "")[STATE_COOKIE];
      res.clearCookie(STATE_COOKIE, { ...getSessionCookieOptions(req) });
      if (!code || !state || !expected || state !== expected) {
        res.status(403).send("Sign-in expired or was started in another browser. Please try again.");
        return;
      }
      try {
        const tokenResponse = await fetch(GOOGLE_TOKEN_URL, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            code,
            client_id: ENV.googleClientId,
            client_secret: ENV.googleClientSecret,
            redirect_uri: googleRedirectUri(req),
            grant_type: "authorization_code",
          }),
        });
        if (!tokenResponse.ok) throw new Error(`token exchange failed (${tokenResponse.status})`);
        const { access_token: accessToken } = (await tokenResponse.json()) as { access_token?: string };
        if (!accessToken) throw new Error("token exchange returned no access token");
        const infoResponse = await fetch(GOOGLE_USERINFO_URL, { headers: { authorization: `Bearer ${accessToken}` } });
        if (!infoResponse.ok) throw new Error(`userinfo failed (${infoResponse.status})`);
        const info = (await infoResponse.json()) as GoogleUserInfo;
        if (!info.sub || !info.email || info.email_verified !== true) {
          res.status(403).send("Your Google account has no verified email address.");
          return;
        }
        if (!(await canSignIn(info.email))) {
          // Invite-only: remember the Google-verified request so the admin can approve it.
          await recordAccessRequest(info.email, info.name ?? null);
          res.redirect(302, "/access-requested");
          return;
        }
        await markInviteAccepted(info.email);
        await establishSession(req, res, {
          openId: `google:${info.sub}`,
          name: info.name || info.email,
          email: info.email,
          loginMethod: "google",
        });
        res.redirect(302, "/");
      } catch (error) {
        console.error("[Auth] Google sign-in failed", error instanceof Error ? error.message : error);
        res.status(500).send("Google sign-in failed. Please try again.");
      }
    });
  }

  if (ENV.authMode === "dev") {
    app.get("/api/auth/dev-login", async (req, res) => {
      if (ENV.isProduction) {
        res.status(404).send("Not found");
        return;
      }
      await establishSession(req, res, {
        openId: "dev:local",
        name: "Local developer",
        email: "dev@localhost",
        loginMethod: "dev",
      });
      res.redirect(302, "/");
    });
  }
}
