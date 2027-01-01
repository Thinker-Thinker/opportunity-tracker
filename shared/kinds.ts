/** Single list of opportunity kinds and application stages for the client and shared helpers. Keep in step with drizzle/schema.ts. */
export const OPPORTUNITY_KINDS = ["scholarship", "grant", "seminar", "conference", "job", "phd", "internship", "fellowship", "paper"] as const;
export type OpportunityKind = (typeof OPPORTUNITY_KINDS)[number];

export const KIND_LABELS: Record<OpportunityKind, string> = {
  scholarship: "Scholarship",
  grant: "Grant",
  seminar: "Seminar",
  conference: "Conference",
  job: "Job",
  phd: "PhD / Master's",
  internship: "Internship",
  fellowship: "Fellowship",
  paper: "Paper submission",
};

export const APPLICATION_STAGES = ["new", "shortlisted", "preparing", "applied", "under_review", "interview", "won", "rejected"] as const;
export type ApplicationStageValue = (typeof APPLICATION_STAGES)[number];

export const STAGE_LABELS: Record<ApplicationStageValue, string> = {
  new: "New",
  shortlisted: "Shortlisted",
  preparing: "Preparing",
  applied: "Applied",
  under_review: "Under review",
  interview: "Interview",
  won: "Won / accepted",
  rejected: "Rejected",
};
