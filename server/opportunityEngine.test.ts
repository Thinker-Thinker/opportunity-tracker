import { describe, expect, it } from "vitest";
import { BUILT_IN_SOURCES, calculateCompositeScore, calculateEfficiencyScore, calculateUrgencyScore, parseOpportunityDesk, parseScholarshipAmerica, parseScholarshipRegionFeed, parseWebPage } from "./opportunityEngine";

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

  it("prefers concrete bookmarked opportunity records over directory navigation links", () => {
    const records = parseWebPage(`
      <a href="/category/scholarships/">Scholarships</a>
      <a href="/kaust-scholarship/" rel="bookmark">KAUST Scholarship in Saudi Arabia</a>
      <a href="/kaust-scholarship/" rel="bookmark">KAUST Scholarship in Saudi Arabia</a>
      <a href="/apply">Learn more</a>
    `, "https://www.scholarshipregion.com/");
    expect(records).toEqual([expect.objectContaining({
      title: "KAUST Scholarship in Saudi Arabia",
      url: "https://www.scholarshipregion.com/kaust-scholarship/",
    })]);
  });

  it("uses Scholarship America’s labelled card heading rather than generic action links", () => {
    const records = parseScholarshipAmerica(`
      <a href="/scholarship/rareis/" aria-label="View Scholarship"></a>
      <a class="mgpb-listing-item__heading heading heading--3" href="/scholarship/rareis/">#RAREis Scholarship Fund</a>
      <a class="mgpb-listing-item__link" href="/scholarship/rareis/">Learn more</a>
    `, "https://scholarshipamerica.org/students/browse-scholarships/");
    expect(records).toEqual([expect.objectContaining({
      title: "#RAREis Scholarship Fund",
      url: "https://scholarshipamerica.org/scholarship/rareis/",
      applicationUrl: "https://scholarshipamerica.org/scholarship/rareis/",
    })]);
  });

  it("keeps Opportunity Desk’s dated opportunity posts and excludes category navigation", () => {
    const records = parseOpportunityDesk(`
      <a href="/category/awards-and-grants/">Awards</a>
      <a href="/2026/08/19/ares-international-training-scholarships-2027-2028/">ARES International Training Scholarships 2027-2028</a>
    `, "https://opportunitydesk.org/category/fellowships-and-scholarships/");
    expect(records).toEqual([expect.objectContaining({
      title: "ARES International Training Scholarships 2027-2028",
      url: "https://opportunitydesk.org/2026/08/19/ares-international-training-scholarships-2027-2028/",
    })]);
  });

  it("keeps Scholarship Region opportunity posts while excluding generic guides", () => {
    const records = parseScholarshipRegionFeed(`
      <rss><channel>
        <item><title>British Council Internship Program For Nigerians &#124; How To Apply</title><link>https://www.scholarshipregion.com/british-council-internship/</link><description>Career opportunity for graduates.</description></item>
        <item><title>Australia Student Visa Guide</title><link>https://www.scholarshipregion.com/australia-student-visa-guide/</link><description>Guidance for international students.</description></item>
      </channel></rss>
    `);
    expect(records).toEqual([expect.objectContaining({
      title: "British Council Internship Program For Nigerians | How To Apply",
      url: "https://www.scholarshipregion.com/british-council-internship/",
    })]);
  });

  it("includes the assessed scholarship and conference sources in the curated catalogue", () => {
    expect(BUILT_IN_SOURCES.map(source => source.name)).toEqual(expect.arrayContaining([
      "Scholarship Region",
      "Scholarship America",
      "Opportunity Desk — Scholarships & Fellowships",
      "International Conference Alerts",
      "Conference Alerts — India",
      "CFP List",
    ]));
    expect(BUILT_IN_SOURCES).toContainEqual({
      name: "Scholarship Region",
      url: "https://www.scholarshipregion.com/feed/",
      type: "rss",
      category: "scholarship",
    });
  });
});
