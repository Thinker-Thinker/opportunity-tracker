import { describe, expect, it } from "vitest";
import { calculateCompositeScore, calculateEfficiencyScore, calculateUrgencyScore } from "./opportunityEngine";

describe("opportunity scoring utilities", () => {
  const reference = Date.UTC(2026, 7, 19, 12, 0, 0);

  it("prioritizes deadlines that are closer without rewarding expired opportunities", () => {
    expect(calculateUrgencyScore(new Date(reference + 2 * 86_400_000), reference)).toBe(100);
    expect(calculateUrgencyScore(new Date(reference + 20 * 86_400_000), reference)).toBe(68);
    expect(calculateUrgencyScore(new Date(reference - 86_400_000), reference)).toBe(0);
  });

  it("measures document readiness against listed requirements", () => {
    const vault = [{ type: "CV" as const, filename: "Alex CV.pdf", tags: ["resume"] }, { type: "transcript" as const, filename: "Official transcript.pdf", tags: [] }];
    expect(calculateEfficiencyScore(["CV", "transcript"], vault)).toBe(100);
    expect(calculateEfficiencyScore(["CV", "certificate"], vault)).toBe(50);
  });

  it("uses the user-selected score weights to form an explainable composite score", () => {
    expect(calculateCompositeScore({ suitability: 90, urgency: 60, efficiency: 50, suitabilityWeight: 50, urgencyWeight: 30, efficiencyWeight: 20 })).toBe(73);
  });
});
