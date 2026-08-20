import { describe, expect, it } from "vitest";
import { BUILT_IN_SOURCES, buildFallbackSummary, calculateCompositeScore, calculateEfficiencyScore, calculateUrgencyScore, extractStructuredPageFacts, extractVisiblePageText, fallbackSuitability, isAccessRestrictedPage, parseOpportunityDesk, parseScholarshipAmerica, parseScholarshipRegionFeed, parseWebPage, resolveDirectApplicationUrl, resolveOrganizerWebsiteUrl, shouldAttemptEnrichment } from "./opportunityEngine";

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

  it("uses enriched summary, eligibility, requirements, and award fields in fallback matching", () => {
    const profile = {
      skills: ["aerospace"],
      domains: ["research"],
      careerStage: "graduate",
      educationLevel: "masters",
    } as Parameters<typeof fallbackSuitability>[0];
    const baseOpportunity = {
      title: "Open award",
      summary: null,
      description: null,
      eligibility: null,
      awardValue: null,
      requirements: [],
    } as Parameters<typeof fallbackSuitability>[1];
    const enrichedOpportunity = {
      ...baseOpportunity,
      summary: "Aerospace research award",
      eligibility: "Open to graduate students",
      requirements: ["Research proposal"],
      awardValue: "Masters tuition grant",
    } as Parameters<typeof fallbackSuitability>[1];
    const base = fallbackSuitability(profile, baseOpportunity);
    const enriched = fallbackSuitability(profile, enrichedOpportunity);
    expect(enriched.value).toBeGreaterThan(base.value);
    expect(enriched.matched).toEqual(expect.arrayContaining(["aerospace", "research", "graduate", "masters"]));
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
        <item><title>12 Study Abroad Scholarship Opportunities Currently Open</title><link>https://www.scholarshipregion.com/study-abroad-scholarships/</link><description>A list of separate scholarships.</description></item>
      </channel></rss>
    `);
    expect(records).toEqual([expect.objectContaining({
      title: "British Council Internship Program For Nigerians | How To Apply",
      url: "https://www.scholarshipregion.com/british-council-internship/",
    })]);
  });

  it("prefers JobPosting structured detail over RemoteOK navigation and related jobs", () => {
    const text = extractVisiblePageText(`
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"JobPosting","description":"Legal Services NYC seeks a remote intake paralegal to support its citywide hotline. Applicants need strong written communication, organized case-management skills, and empathy when working with low-income clients."}</script>
      <main><nav>Join Remote OK Log in Remote jobs Developer jobs Medical jobs</nav><article>Related role: Senior Developer</article></main>
    `);
    expect(text).toContain("remote intake paralegal");
    expect(text).not.toContain("Join Remote OK");
    expect(text).not.toContain("Related role");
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

  it("selects a clear application action while avoiding guidance and navigation links", () => {
    const directUrl = resolveDirectApplicationUrl(`
      <nav><a href="https://directory.example.org/membership/apply">Apply now</a></nav>
      <article>
        <a href="/how-to-apply">How to apply</a>
        <a href="https://apply.example.edu/form">Apply now</a>
        <a href="/requirements">Application requirements</a>
      </article>
    `, "https://source.example.org/opportunity");
    expect(directUrl).toBe("https://apply.example.edu/form");
    expect(resolveDirectApplicationUrl('<a href="/odic/apply/">Apply now</a>', "https://opportunitydesk.org/2026/08/19/example-scholarship/")).toBeNull();
  });

  it("scopes CFPList enrichment to the call-for-papers entry and rejects global submission navigation", () => {
    const page = `
      <head><meta name="description" content="Discover thousands of calls for papers worldwide."></head>
      <nav><a href="/Submit">Submit</a><a href="/Pro/Register">Sign up for Pro</a></nav>
      <div class="entry"><div class="entry-body"><p>Submit a 300-word abstract about loneliness in contemporary culture by October 1, 2026.</p><a href="https://organizer.example.org/loneliness">Conference website</a><a href="/Submit">Submit CFP</a></div></div>
      <div id="sidebar">Directory subscription and global CFP navigation.</div>
      <footer>Discover thousands of calls for papers worldwide.</footer>
    `;
    expect(extractVisiblePageText(page)).toContain("300-word abstract");
    expect(extractVisiblePageText(page)).not.toContain("Discover thousands of calls");
    expect(resolveDirectApplicationUrl(page, "https://www.cfplist.com/CFP/49763")).toBeNull();
    expect(resolveOrganizerWebsiteUrl(page, "https://www.cfplist.com/CFP/49763")).toBe("https://organizer.example.org/loneliness");
    expect(resolveDirectApplicationUrl('<div class="entry"><a href="/Submit">Submit CFP</a></div>', "https://www.cfplist.com/CFP/49763")).toBeNull();
  });

  it("scopes Conference Alerts enrichment to the event card without treating its event website as an application", () => {
    const html = `
      <div id="loginDivContainer">Log in Username Password Subscribe</div>
      <div id="eventInfoContainer"><span id="eventNameHeader">Conference on Green Technology</span><span id="eventDate">19th to 21st August 2026</span><span>Chennai, India</span><a href="https://organizer.example.org/green-tech">event website</a><p>Check the event website for more details.</p></div>
      <div id="footer">Newsletter and account information</div>`;
    const text = extractVisiblePageText(html);
    expect(text).toContain("Conference on Green Technology");
    expect(text).toContain("Chennai, India");
    expect(text).not.toContain("Username Password");
    expect(text).not.toContain("-->");
    expect(resolveDirectApplicationUrl(html, "https://conferencealerts.com/show-event?id=1")).toBeNull();
    expect(resolveOrganizerWebsiteUrl(html, "https://conferencealerts.com/show-event?id=1")).toBe("https://organizer.example.org/green-tech");
  });

  it("rejects aggregator registration links and resolves an explicit application action on an organizer page", () => {
    const aggregatorPage = `<main><a href="https://conferencealerts.com/register?id=123">Register now</a><a href="https://events.example.edu/annual-conference">Conference website</a></main>`;
    expect(resolveDirectApplicationUrl(aggregatorPage, "https://conferencealerts.com/show-event?id=123")).toBeNull();
    expect(resolveOrganizerWebsiteUrl(aggregatorPage, "https://conferencealerts.com/show-event?id=123")).toBe("https://events.example.edu/annual-conference");
    expect(resolveDirectApplicationUrl('<main><a href="/register">Register now</a></main>', "https://events.example.edu/annual-conference")).toBe("https://events.example.edu/register");
  });

  it("preserves safe source-page fallback behavior when detail content is access restricted", () => {
    expect(isAccessRestrictedPage(403, "<html><body>Access denied</body></html>")).toBe(true);
    expect(isAccessRestrictedPage(200, "<html><body>Please verify you are human to continue</body></html>")).toBe(true);
    expect(isAccessRestrictedPage(200, "<html><body>Scholarship applications are open.</body></html>")).toBe(false);
  });

  it("retries transient enrichment failures but leaves access-restricted records as safe fallbacks", () => {
    expect(shouldAttemptEnrichment("pending")).toBe(true);
    expect(shouldAttemptEnrichment("failed")).toBe(true);
    expect(shouldAttemptEnrichment("access_restricted")).toBe(false);
    expect(shouldAttemptEnrichment("enriched")).toBe(false);
  });

  it("builds a bounded factual fallback summary from public detail text", () => {
    const summary = buildFallbackSummary("Example Scholarship", "Example Scholarship supports postgraduate study. Applicants must submit a CV and transcript. More information follows.");
    expect(summary).toContain("Example Scholarship supports postgraduate study.");
    expect(summary).toContain("Applicants must submit a CV and transcript.");
    expect(buildFallbackSummary("Example Scholarship", "<div class=\"entry\">Application details are listed in this plain public page block</div>")).toContain("Application details are listed");
    const jobSummary = buildFallbackSummary("Remote Hotline Paralegal", "Legal Services NYC has served New Yorkers for decades. Legal Services NYC seeks a remote intake paralegal for its citywide hotline. Qualifications include strong written communication and case-management skills.");
    expect(jobSummary).toContain("remote intake paralegal");
    expect(jobSummary).not.toContain("served New Yorkers for decades");
  });

  it("extracts factual eligibility, preparation, benefit, and deadline signals from detail text", () => {
    const facts = extractStructuredPageFacts("Applications are open to graduate students who are citizens of Ghana. Applicants must submit a CV, transcript, and two recommendations. The fully funded award includes tuition and a monthly stipend. Application deadline: October 1, 2026.");
    expect(facts.eligibility).toContain("graduate students");
    expect(facts.requirements.join(" ")).toContain("CV");
    expect(facts.awardValue).toContain("fully funded");
    expect(facts.deadlineAt?.toISOString().slice(0, 10)).toBe("2026-10-01");
  });

  it("recognizes alternate deadline wording and eligibility phrasing", () => {
    const facts = extractStructuredPageFacts("Applicants must have a graduate degree and be nationals of an ARES partner country. Applications close on 1 October 2026. Qualifications include a CV and two professional references.");
    expect(facts.eligibility).toContain("graduate degree");
    expect(facts.requirements.join(" ")).toContain("Qualifications");
    expect(facts.deadlineAt?.toISOString().slice(0, 10)).toBe("2026-10-01");
  });
});
