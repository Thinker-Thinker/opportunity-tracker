import { describe, expect, it } from "vitest";
import { guessImportStage, guessImportType, parseCsv, parseImportDate, rowsFromTrackerCsv } from "./trackerImport";

describe("tracker CSV import", () => {
  it("parses quoted fields with commas, quotes and newlines", () => {
    expect(parseCsv('a,"b, c","say ""hi"""\n"multi\nline",2,3\n')).toEqual([["a", "b, c", 'say "hi"'], ["multi\nline", "2", "3"]]);
  });

  it("reads the Opportunity Tracker sheet layout", () => {
    const csv = [
      "Deadline,Days left,Opportunity,Category,Fit,What to do / catch,Link,Status,Basis",
      '2026-12-17,3,Schneider Electric Nigeria Graduate Programme 2027,Job,High,"Apply with CV, no fee",https://example.com/schneider,To apply,Daily check',
      "17 Jan 2027,,Fully funded MSc in Embedded Systems,Master's,Medium,Needs transcript,https://example.com/msc,Applied,",
      ",,,,,,,,",
      "TBD,,NYSC placement at an engineering firm,NYSC,,,not a link,,",
    ].join("\n");
    const result = rowsFromTrackerCsv(csv);
    expect(result.missingColumns).toEqual([]);
    expect(result.rows).toHaveLength(3);
    expect(result.rows[0]).toMatchObject({ title: "Schneider Electric Nigeria Graduate Programme 2027", type: "job", stage: "shortlisted", deadline: "2026-12-17", url: "https://example.com/schneider" });
    expect(result.rows[0]?.notes).toContain("Next step / catch: Apply with CV, no fee");
    expect(result.rows[1]).toMatchObject({ type: "scholarship", stage: "applied", deadline: "2027-01-17" });
    expect(result.rows[2]).toMatchObject({ type: "job", url: null, deadline: null, stage: "new" });
  });

  it("reports a missing title column", () => {
    expect(rowsFromTrackerCsv("Deadline,Link\n2026-12-01,https://x.test").missingColumns).toEqual(["Opportunity"]);
  });

  it("maps dates, stages and types", () => {
    expect(parseImportDate("31/12/2026")).toBe("2026-12-31");
    expect(parseImportDate("Dec 5, 2026")).toBe("2026-12-05");
    expect(parseImportDate("31/02/2026")).toBeNull();
    expect(guessImportStage("Rejected")).toBe("rejected");
    expect(guessImportStage("Interview scheduled")).toBe("under_review");
    expect(guessImportType("PhD studentship")).toBe("scholarship");
    expect(guessImportType("Research grant")).toBe("grant");
  });
});
