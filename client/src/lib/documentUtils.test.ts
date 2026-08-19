import { describe, expect, it } from "vitest";
import { isRequirementReady } from "./documentUtils";

describe("isRequirementReady", () => {
  const documents = [{ type: "CV", tags: ["résumé", "career"] }, { type: "certificate", tags: ["IELTS"] }];

  it("recognizes a requirement covered by a document type", () => {
    expect(isRequirementReady("CV", documents)).toBe(true);
  });

  it("recognizes a requirement covered by a document tag and leaves absent requirements unchecked", () => {
    expect(isRequirementReady("IELTS", documents)).toBe(true);
    expect(isRequirementReady("transcript", documents)).toBe(false);
  });
});
