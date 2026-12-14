import { describe, expect, it } from "vitest";

process.env.MAIL_TOKEN_KEY = "test-mail-token-key-test-mail-token-key";
const { decryptToken, encryptToken } = await import("./gmail");

describe("Gmail token storage", () => {
  it("round-trips and hides the token", () => {
    const sealed = encryptToken("1//refresh-token-value");
    expect(sealed).not.toContain("refresh-token-value");
    expect(decryptToken(sealed)).toBe("1//refresh-token-value");
  });

  it("rejects a tampered token", () => {
    const sealed = encryptToken("1//refresh-token-value");
    const parts = sealed.split(".");
    parts[3] = Buffer.from("something else").toString("base64");
    expect(() => decryptToken(parts.join("."))).toThrow();
  });
});
