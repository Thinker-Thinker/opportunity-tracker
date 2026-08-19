import { describe, expect, it } from "vitest";
import { normalizeExclusionKeyword, updateExclusionList } from "./discoveryPreferences";

describe("discovery preference helpers", () => {
  it("adds exclusions once and removes them explicitly", () => {
    expect(updateExclusionList(["finance"], "finance")).toEqual(["finance"]);
    expect(updateExclusionList(["finance"], "consulting")).toEqual(["finance", "consulting"]);
    expect(updateExclusionList(["finance", "consulting"], "finance", true)).toEqual(["consulting"]);
  });

  it("normalizes an exclusion keyword without accepting empty input", () => {
    expect(normalizeExclusionKeyword("  early   career  ")).toBe("early career");
    expect(normalizeExclusionKeyword("   ")).toBeNull();
  });
});
