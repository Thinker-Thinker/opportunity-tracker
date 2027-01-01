import { describe, expect, it } from "vitest";
import { parseEuraxess, parseFindAPhd, parseOpportunitiesForAfricans } from "./opportunityEngine";
import { isBlockedAddress } from "./safeFetch";

describe("FindAPhD adapter", () => {
  it("keeps project links and ignores filters and navigation", () => {
    const html = `
      <a href="/phds/latest/non-eu-students/?01w0">Non-European students</a>
      <a href="/phds/project/secondary-stress-effect-on-crack-development/?p204124">Secondary stress effect on crack development of structural materials</a>
      <a href="/phds/project/secondary-stress-effect-on-crack-development/?p204124">Secondary stress effect on crack development of structural materials</a>
      <a href="https://www.findaphd.com/phds/project/low-power-embedded-ml/?p205000"><span>Low-power embedded machine learning for sensing</span></a>
      <a href="/signups/">PhDs by Email</a>`;
    const items = parseFindAPhd(html, "https://www.findaphd.com/phds/latest/non-eu-students/?01w0");
    expect(items.map(item => item.url)).toEqual([
      "https://www.findaphd.com/phds/project/secondary-stress-effect-on-crack-development/?p204124",
      "https://www.findaphd.com/phds/project/low-power-embedded-ml/?p205000",
    ]);
    expect(items[1]?.title).toBe("Low-power embedded machine learning for sensing");
  });
});

describe("EURAXESS adapter", () => {
  it("keeps numeric job offer pages only", () => {
    const html = `
      <a href="/jobs/search?f%5B0%5D=offer_type%3Ahosting">Hosting offers</a>
      <a href="/jobs/531663">PhD position in power electronics for grid-forming inverters</a>
      <a href="/jobs/531663#apply">Apply</a>
      <a href="https://euraxess.ec.europa.eu/jobs/531700">Postdoctoral researcher in wireless sensing</a>`;
    const items = parseEuraxess(html, "https://euraxess.ec.europa.eu/jobs/search?f%5B0%5D=offer_type%3Ajob_offer");
    expect(items.map(item => item.url)).toEqual(["https://euraxess.ec.europa.eu/jobs/531663", "https://euraxess.ec.europa.eu/jobs/531700"]);
  });
});

describe("Opportunities for Africans adapter", () => {
  it("keeps single-slug posts and drops archives and roundups", () => {
    const html = `
      <a href="https://www.opportunitiesforafricans.com/category/fellowships/">Fellowships</a>
      <a href="https://www.opportunitiesforafricans.com/page/2/">Next page</a>
      <a href="https://www.opportunitiesforafricans.com/the-elevate-africa-fellowship-2027-cohort-iii-for-mid-career-professionals/">The Elevate Africa Fellowship 2027 (Cohort III) for mid-career professionals.</a>
      <a href="https://www.opportunitiesforafricans.com/top-scholarships-for-africans-2027/">50 scholarships for African students in 2027</a>
      <a href="https://twitter.com/ofa">Follow us on Twitter for updates</a>`;
    const items = parseOpportunitiesForAfricans(html, "https://www.opportunitiesforafricans.com/category/fellowships/");
    expect(items).toHaveLength(1);
    expect(items[0]?.title).toContain("Elevate Africa Fellowship");
  });
});

describe("outbound URL safety", () => {
  it("blocks private, loopback, link-local and mapped addresses", () => {
    for (const address of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) {
      expect(isBlockedAddress(address), address).toBe(true);
    }
  });
  it("allows public addresses", () => {
    for (const address of ["8.8.8.8", "104.16.0.1", "2606:4700::1111"]) {
      expect(isBlockedAddress(address), address).toBe(false);
    }
  });
});
