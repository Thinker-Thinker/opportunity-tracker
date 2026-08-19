import { describe, expect, it } from "vitest";
import { savedSearchToFilterState } from "./savedSearchUtils";

describe("savedSearchToFilterState", () => {
  it("restores every explicit saved-search filter", () => {
    expect(savedSearchToFilterState({ mode: "open", query: "climate engineering", opportunityType: "grant", minimumScore: 70, deadlineWindowDays: 30 })).toEqual({ mode: "open", search: "climate engineering", selectedType: "grant", minimumScore: "70", deadlineWindow: "30" });
  });

  it("restores empty optional filters as the discovery defaults", () => {
    expect(savedSearchToFilterState({ mode: "tailored", query: null, opportunityType: null, minimumScore: 0, deadlineWindowDays: null })).toEqual({ mode: "tailored", search: "", selectedType: "all", minimumScore: "0", deadlineWindow: "" });
  });
});
