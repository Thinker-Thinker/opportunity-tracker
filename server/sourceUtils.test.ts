import { describe, expect, it } from "vitest";
import { inferSourceType, publicSourceUrlError } from "./sourceUtils";

describe("source collection safeguards", () => {
  it("recognizes common public collection endpoints", () => {
    expect(inferSourceType("https://boards.greenhouse.io/example", "web")).toBe("ats");
    expect(inferSourceType("https://example.org/opportunities/feed", "web")).toBe("rss");
    expect(inferSourceType("https://example.org/opportunities", "manual")).toBe("web");
  });

  it("rejects non-public and non-HTTPS collector URLs", () => {
    expect(publicSourceUrlError("http://example.org/feed")).toBeTruthy();
    expect(publicSourceUrlError("https://127.0.0.1/private")).toBeTruthy();
    expect(publicSourceUrlError("https://opportunities.example.org/feed")).toBeNull();
  });
});
