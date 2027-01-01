const csv = (value: string | undefined) =>
  (value ?? "")
    .split(",")
    .map(item => item.trim().toLowerCase())
    .filter(Boolean);

/**
 * AUTH_MODE decides how people sign in:
 * - "manus": the original Manus OAuth portal (default when OAUTH_SERVER_URL is set)
 * - "google": Google sign-in, for running the site on any host
 * - "dev": one-click local sign-in, refused when NODE_ENV=production
 */
const resolveAuthMode = (): "manus" | "google" | "dev" => {
  const explicit = (process.env.AUTH_MODE ?? "").trim().toLowerCase();
  if (explicit === "manus" || explicit === "google" || explicit === "dev") return explicit;
  return process.env.OAUTH_SERVER_URL ? "manus" : "google";
};

export const ENV = {
  appId: process.env.VITE_APP_ID || "opportunity-tracker",
  cookieSecret: process.env.JWT_SECRET ?? "",
  databaseUrl: process.env.DATABASE_URL ?? "",
  oAuthServerUrl: process.env.OAUTH_SERVER_URL ?? "",
  ownerOpenId: process.env.OWNER_OPEN_ID ?? "",
  isProduction: process.env.NODE_ENV === "production",
  forgeApiUrl: process.env.BUILT_IN_FORGE_API_URL ?? "",
  forgeApiKey: process.env.BUILT_IN_FORGE_API_KEY ?? "",

  // Standalone hosting
  authMode: resolveAuthMode(),
  appUrl: (process.env.APP_URL ?? "").replace(/\/+$/, ""),
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "",
  /**
   * "invite" (default): only the owner, ALLOWED_EMAILS and people invited from the Admin page
   * can create an account; others leave an access request. "open": anyone with a verified
   * Google email can sign up.
   */
  registrationMode: (process.env.REGISTRATION_MODE ?? "").trim().toLowerCase() === "open" ? ("open" as const) : ("invite" as const),
  /** Comma-separated emails always allowed to sign up, on top of in-app invites. */
  allowedEmails: csv(process.env.ALLOWED_EMAILS),
  /** Shared secret for the scheduled source refresh (GitHub Actions, Render cron, etc.). */
  cronSecret: process.env.CRON_SECRET ?? "",
  /** Email that gets the admin role on Google sign-in (approves community sources). */
  ownerEmail: (process.env.OWNER_EMAIL ?? "").trim().toLowerCase(),

  // Any OpenAI-compatible chat API (Gemini, OpenAI, Groq, OpenRouter...). Falls back to Manus Forge.
  llmApiUrl: (process.env.LLM_API_URL ?? "").replace(/\/+$/, ""),
  llmApiKey: process.env.LLM_API_KEY ?? "",
  llmModel: process.env.LLM_MODEL ?? "",

  // Any S3-compatible bucket (Cloudflare R2, Backblaze B2, AWS S3). Falls back to Manus Forge.
  s3Endpoint: process.env.S3_ENDPOINT ?? "",
  s3Region: process.env.S3_REGION || "auto",
  s3Bucket: process.env.S3_BUCKET ?? "",
  s3AccessKeyId: process.env.S3_ACCESS_KEY_ID ?? "",
  s3SecretAccessKey: process.env.S3_SECRET_ACCESS_KEY ?? "",
};

export const isStandaloneAuth = () => ENV.authMode !== "manus";
export const hasS3Storage = () => Boolean(ENV.s3Bucket && ENV.s3AccessKeyId && ENV.s3SecretAccessKey);
export const hasCustomLlm = () => Boolean(ENV.llmApiUrl && ENV.llmApiKey);

/** True when an email is the owner's or on the ALLOWED_EMAILS list. */
export const isListedEmail = (email: string | null | undefined) => {
  const normalized = (email ?? "").trim().toLowerCase();
  if (!normalized) return false;
  return normalized === ENV.ownerEmail || ENV.allowedEmails.includes(normalized);
};
