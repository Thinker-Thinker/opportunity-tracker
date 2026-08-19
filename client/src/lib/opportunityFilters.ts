export type OpportunityFilterInput = {
  type?: "scholarship" | "grant" | "seminar" | "conference" | "job";
  minScore?: number;
  deadlineBefore?: Date;
};

export function buildOpportunityFilter(selectedType: string, minimumScore: string, deadlineWindow: string, now = new Date()): OpportunityFilterInput | undefined {
  const input: OpportunityFilterInput = {};
  if (selectedType !== "all") input.type = selectedType as OpportunityFilterInput["type"];
  const parsedScore = Number(minimumScore);
  if (Number.isFinite(parsedScore) && parsedScore > 0) input.minScore = parsedScore;
  const days = Number(deadlineWindow);
  if (Number.isFinite(days) && days > 0) input.deadlineBefore = new Date(now.getTime() + days * 86_400_000);
  return Object.keys(input).length ? input : undefined;
}
