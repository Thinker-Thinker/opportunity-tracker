export type OpportunityFilterInput = {
  type?: import("@shared/kinds").OpportunityKind;
  minScore?: number;
  deadlineBefore?: Date;
  mode?: "tailored" | "open";
  search?: string;
};

export function buildOpportunityFilter(selectedType: string, minimumScore: string, deadlineWindow: string, now = new Date(), mode?: "tailored" | "open", search = ""): OpportunityFilterInput | undefined {
  const input: OpportunityFilterInput = {};
  if (selectedType !== "all") input.type = selectedType as OpportunityFilterInput["type"];
  const parsedScore = Number(minimumScore);
  if (Number.isFinite(parsedScore) && parsedScore > 0) input.minScore = parsedScore;
  const days = Number(deadlineWindow);
  if (Number.isFinite(days) && days > 0) input.deadlineBefore = new Date(now.getTime() + days * 86_400_000);
  if (mode) input.mode = mode;
  if (search.trim()) input.search = search.trim();
  return Object.keys(input).length ? input : undefined;
}
