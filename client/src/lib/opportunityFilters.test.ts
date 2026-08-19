import { describe, expect, it } from "vitest";
import { buildOpportunityFilter } from "./opportunityFilters";

describe("buildOpportunityFilter", () => {
  const now = new Date("2026-08-19T12:00:00.000Z");

  it("omits filters when the default controls are selected", () => {
    expect(buildOpportunityFilter("all", "0", "", now)).toBeUndefined();
  });

  it("builds type, score, and deadline filters from the feed controls", () => {
    expect(buildOpportunityFilter("grant", "70", "30", now)).toEqual({
      type: "grant",
      minScore: 70,
      deadlineBefore: new Date("2026-09-18T12:00:00.000Z"),
    });
  });
});
