import { describe, expect, it } from "vitest";
import { buildGoogleAuthUrl } from "./_core/standaloneAuth";
import { hasValidCronSecret } from "./scheduled";

describe("scheduled refresh secret", () => {
  const secret = "a-very-long-cron-secret-value";

  it("accepts only the exact bearer secret", () => {
    expect(hasValidCronSecret(`Bearer ${secret}`, secret)).toBe(true);
    expect(hasValidCronSecret(`Bearer ${secret}x`, secret)).toBe(false);
    expect(hasValidCronSecret(secret, secret)).toBe(false);
    expect(hasValidCronSecret(undefined, secret)).toBe(false);
  });

  it("refuses everything when no secret, or a weak one, is configured", () => {
    expect(hasValidCronSecret("Bearer ", "")).toBe(false);
    expect(hasValidCronSecret("Bearer short", "short")).toBe(false);
  });
});

describe("Google sign-in URL", () => {
  it("asks only for basic identity scopes and carries the state", () => {
    const url = new URL(buildGoogleAuthUrl("https://example.test/api/auth/google/callback", "state123"));
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(url.searchParams.get("scope")).toBe("openid email profile");
    expect(url.searchParams.get("state")).toBe("state123");
    expect(url.searchParams.get("redirect_uri")).toBe("https://example.test/api/auth/google/callback");
    expect(url.searchParams.get("response_type")).toBe("code");
  });
});
