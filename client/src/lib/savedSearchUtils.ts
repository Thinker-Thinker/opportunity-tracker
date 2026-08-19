export type SavedSearchFilterRecord = {
  mode: "tailored" | "open";
  query: string | null;
  opportunityType: string | null;
  minimumScore: number;
  deadlineWindowDays: number | null;
};

export function savedSearchToFilterState(saved: SavedSearchFilterRecord) {
  return {
    mode: saved.mode,
    search: saved.query ?? "",
    selectedType: saved.opportunityType ?? "all",
    minimumScore: String(saved.minimumScore ?? 0),
    deadlineWindow: saved.deadlineWindowDays ? String(saved.deadlineWindowDays) : "",
  };
}
