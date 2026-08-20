import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  normalizeExclusionKeyword,
  updateExclusionList,
} from "@/lib/discoveryPreferences";
import {
  EmptyState,
  KindBadge,
  PageHeading,
  formatDate,
} from "@/components/WorkspacePrimitives";
import { buildOpportunityFilter } from "@/lib/opportunityFilters";
import { savedSearchToFilterState } from "@/lib/savedSearchUtils";
import { trpc } from "@/lib/trpc";
import {
  BookmarkPlus,
  BookmarkCheck,
  Compass,
  ExternalLink,
  EyeOff,
  Filter,
  ListChecks,
  Search,
  SlidersHorizontal,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { toast } from "sonner";

const types = [
  "all",
  "scholarship",
  "grant",
  "seminar",
  "conference",
  "job",
] as const;

export default function Opportunities() {
  const [, setLocation] = useLocation();
  const profile = trpc.profile.me.useQuery();
  const [mode, setMode] = useState<"tailored" | "open">("tailored");
  const [selectedType, setSelectedType] =
    useState<(typeof types)[number]>("all");
  const [minimumScore, setMinimumScore] = useState("0");
  const [deadlineWindow, setDeadlineWindow] = useState("");
  const [search, setSearch] = useState("");
  const [savedSearchName, setSavedSearchName] = useState("");
  const [exclusionKeyword, setExclusionKeyword] = useState("");
  const queryInput = useMemo(
    () =>
      buildOpportunityFilter(
        selectedType,
        minimumScore,
        deadlineWindow,
        new Date(),
        mode,
        search
      ),
    [selectedType, minimumScore, deadlineWindow, mode, search]
  );
  const opportunities = trpc.opportunities.list.useQuery(queryInput);
  const savedSearches = trpc.savedSearches.list.useQuery();
  const utils = trpc.useUtils();
  const application = trpc.applications.save.useMutation({
    onSuccess: () => {
      toast.success("Added to your application tracker.");
      utils.applications.list.invalidate();
    },
  });
  const feedback = trpc.opportunities.feedback.useMutation({
    onSuccess: () => {
      toast.success("Your preference has been recorded.");
      utils.opportunities.list.invalidate();
    },
  });
  const saveSearch = trpc.savedSearches.create.useMutation({
    onSuccess: () => {
      toast.success("Saved discovery view.");
      setSavedSearchName("");
      utils.savedSearches.list.invalidate();
    },
  });
  const deleteSearch = trpc.savedSearches.delete.useMutation({
    onSuccess: () => {
      toast.success("Saved search removed.");
      utils.savedSearches.list.invalidate();
    },
  });
  const saveExclusions = trpc.profile.save.useMutation({
    onSuccess: () => {
      utils.profile.me.invalidate();
      utils.opportunities.list.invalidate();
      toast.success("Tailored discovery updated.");
    },
  });
  const resetFilters = () => {
    setMinimumScore("0");
    setDeadlineWindow("");
    setSearch("");
    setSelectedType("all");
  };
  const applySavedSearch = (
    saved: NonNullable<typeof savedSearches.data>[number]
  ) => {
    const next = savedSearchToFilterState(saved);
    setMode(next.mode);
    setSearch(next.search);
    setSelectedType(next.selectedType as typeof selectedType);
    setMinimumScore(next.minimumScore);
    setDeadlineWindow(next.deadlineWindow);
  };
  const saveCurrentSearch = () => {
    if (!savedSearchName.trim()) {
      toast.error("Name this discovery view before saving it.");
      return;
    }
    saveSearch.mutate({
      name: savedSearchName,
      mode,
      query: search || null,
      opportunityType: selectedType === "all" ? null : selectedType,
      minimumScore: Number(minimumScore),
      deadlineWindowDays: deadlineWindow ? Number(deadlineWindow) : null,
    });
  };
  const updateExclusion = (
    field:
      | "excludedKeywords"
      | "excludedSourceIds"
      | "excludedOpportunityTypes",
    value: string | number,
    remove = false
  ) => {
    const current = profile.data?.[field] ?? [];
    const next = updateExclusionList(current, value, remove);
    saveExclusions.mutate({ [field]: next });
  };
  const addKeywordExclusion = () => {
    const keyword = normalizeExclusionKeyword(exclusionKeyword);
    if (!keyword) return;
    updateExclusion("excludedKeywords", keyword);
    setExclusionKeyword("");
  };
  return (
    <div className="container">
      <PageHeading
        eyebrow="Opportunity feed"
        title={
          mode === "tailored"
            ? "Discover with intent."
            : "Explore beyond your lane."
        }
        description={
          mode === "tailored"
            ? "A focused feed for your interests, career direction, opportunity types, and transition goals."
            : "Search the full opportunity catalog across disciplines. Your current profile remains unchanged."
        }
        action={
          <Button variant="outline" onClick={() => setLocation("/onboarding")}>
            <Compass className="mr-2 h-4 w-4" />
            Refine my direction
          </Button>
        }
      />
      {!profile.data?.onboardingCompleted && (
        <section className="mb-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-primary/20 bg-primary/5 p-4">
          <div>
            <p className="text-sm font-bold">Set up a truly tailored feed</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Choose your field, opportunity types, locations, and any direction
              you want to move into.
            </p>
          </div>
          <Button size="sm" onClick={() => setLocation("/onboarding")}>
            Choose my focus
          </Button>
        </section>
      )}
      <section
        aria-label="Discovery mode"
        className="mb-4 flex flex-col gap-3 rounded-2xl bg-secondary/45 p-2 sm:flex-row sm:items-center"
      >
        <div className="flex rounded-xl bg-card p-1 shadow-sm">
          <button
            onClick={() => setMode("tailored")}
            className={`rounded-lg px-3 py-2 text-xs font-bold transition ${mode === "tailored" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
          >
            Tailored discovery
          </button>
          <button
            onClick={() => setMode("open")}
            className={`rounded-lg px-3 py-2 text-xs font-bold transition ${mode === "open" ? "bg-primary text-primary-foreground" : "text-muted-foreground"}`}
          >
            Open discovery
          </button>
        </div>
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={event => setSearch(event.target.value)}
            className="h-10 border-0 bg-transparent pl-9 shadow-none focus-visible:ring-0"
            placeholder={
              mode === "open"
                ? "Search every field, organization, or keyword…"
                : "Search within your tailored feed…"
            }
          />
        </div>
      </section>
      <section
        aria-label="Opportunity filters"
        className="mb-5 flex flex-wrap items-center gap-2 rounded-2xl bg-secondary/45 p-2"
      >
        <SlidersHorizontal className="ml-2 h-4 w-4 text-primary" />
        <label className="sr-only" htmlFor="minimum-score">
          Minimum match score
        </label>
        <select
          id="minimum-score"
          value={minimumScore}
          onChange={event => setMinimumScore(event.target.value)}
          className="h-9 rounded-lg border border-border bg-card px-3 text-xs font-semibold outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="0">Any score</option>
          <option value="50">50+ score</option>
          <option value="70">70+ score</option>
          <option value="85">85+ score</option>
        </select>
        <label className="sr-only" htmlFor="deadline-window">
          Deadline window
        </label>
        <select
          id="deadline-window"
          value={deadlineWindow}
          onChange={event => setDeadlineWindow(event.target.value)}
          className="h-9 rounded-lg border border-border bg-card px-3 text-xs font-semibold outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="">Any deadline</option>
          <option value="7">Closes in 7 days</option>
          <option value="30">Closes in 30 days</option>
          <option value="90">Closes in 90 days</option>
        </select>
        {(minimumScore !== "0" ||
          deadlineWindow ||
          search ||
          selectedType !== "all") && (
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto text-xs text-muted-foreground"
            onClick={resetFilters}
          >
            <Filter className="mr-1.5 h-3.5 w-3.5" />
            Clear filters
          </Button>
        )}
      </section>
      {mode === "tailored" && (
        <section
          aria-label="Tailored discovery controls"
          className="mb-5 rounded-2xl border border-border/70 bg-card/70 p-4 shadow-[0_8px_24px_-22px_rgba(70,35,53,.45)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 text-sm font-bold">
                <EyeOff className="h-4 w-4 text-primary" />
                Fine-tune tailored discovery
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Hide topics, sources, or opportunity types that are not useful
                right now. Open discovery stays unrestricted.
              </p>
            </div>
            {selectedType !== "all" && (
              <Button
                size="sm"
                variant="outline"
                disabled={saveExclusions.isPending}
                onClick={() =>
                  updateExclusion("excludedOpportunityTypes", selectedType)
                }
              >
                Hide {selectedType} in tailored
              </Button>
            )}
          </div>
          <div className="mt-4 flex gap-2">
            <Input
              value={exclusionKeyword}
              onChange={event => setExclusionKeyword(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Enter") addKeywordExclusion();
              }}
              className="h-9 text-xs"
              maxLength={120}
              placeholder="Hide a keyword, organization, or topic…"
            />
            <Button
              size="sm"
              variant="outline"
              disabled={saveExclusions.isPending}
              onClick={addKeywordExclusion}
            >
              Hide keyword
            </Button>
          </div>
          {profile.data?.excludedKeywords?.length ||
          profile.data?.excludedOpportunityTypes?.length ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {profile.data?.excludedKeywords?.map(keyword => (
                <button
                  key={keyword}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-[0.65rem] font-bold text-muted-foreground hover:bg-secondary"
                  onClick={() =>
                    updateExclusion("excludedKeywords", keyword, true)
                  }
                >
                  {keyword}
                  <X className="h-3 w-3" />
                </button>
              ))}
              {profile.data?.excludedOpportunityTypes?.map(type => (
                <button
                  key={type}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-2.5 py-1 text-[0.65rem] font-bold capitalize text-muted-foreground hover:bg-secondary"
                  onClick={() =>
                    updateExclusion("excludedOpportunityTypes", type, true)
                  }
                >
                  {type}
                  <X className="h-3 w-3" />
                </button>
              ))}
            </div>
          ) : null}
        </section>
      )}
      <section
        aria-label="Saved discovery views"
        className="mb-5 rounded-2xl border border-border/70 bg-card/70 p-3 shadow-[0_8px_24px_-22px_rgba(70,35,53,.45)]"
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <BookmarkCheck className="h-4 w-4 shrink-0 text-primary" />
            <Input
              value={savedSearchName}
              onChange={event => setSavedSearchName(event.target.value)}
              className="h-9 border-0 bg-secondary/45 text-xs shadow-none focus-visible:ring-1"
              maxLength={120}
              placeholder="Name this discovery view…"
            />
          </div>
          <Button
            size="sm"
            className="shrink-0"
            disabled={saveSearch.isPending}
            onClick={saveCurrentSearch}
          >
            Save view
          </Button>
        </div>
        {savedSearches.data?.length ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {savedSearches.data.map(saved => (
              <div
                key={saved.id}
                className="flex items-center overflow-hidden rounded-full border border-border bg-background"
              >
                <button
                  className="px-3 py-1.5 text-[0.68rem] font-bold text-foreground transition hover:bg-secondary"
                  onClick={() => applySavedSearch(saved)}
                >
                  {saved.name}
                </button>
                <button
                  aria-label={`Delete ${saved.name}`}
                  className="border-l border-border px-1.5 py-1.5 text-muted-foreground transition hover:bg-secondary hover:text-foreground"
                  onClick={() => deleteSearch.mutate({ id: saved.id })}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-[0.68rem] text-muted-foreground">
            Save a focused view to return to it whenever you need.
          </p>
        )}
      </section>
      <div className="mb-6 flex flex-wrap gap-2">
        {types.map(type => (
          <button
            key={type}
            onClick={() => setSelectedType(type)}
            className={`rounded-full px-3.5 py-2 text-xs font-bold capitalize ${selectedType === type ? "bg-primary text-primary-foreground shadow-sm" : "bg-card text-muted-foreground hover:bg-secondary"}`}
          >
            {type}
          </button>
        ))}
      </div>
      {opportunities.isLoading ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="soft-card h-64 animate-pulse" />
          <div className="soft-card h-64 animate-pulse" />
        </div>
      ) : !opportunities.data?.length ? (
        <EmptyState
          title={
            mode === "tailored"
              ? "Your tailored feed is waiting."
              : "No open-catalog matches yet."
          }
          description={
            mode === "tailored"
              ? "Complete your direction and refresh a source to start a focused discovery stream."
              : "Try a broader keyword or clear your filters to search the full catalog."
          }
          actionLabel={mode === "tailored" ? "Choose my focus" : "Add a source"}
          to={mode === "tailored" ? "/onboarding" : "/profile"}
        />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {opportunities.data.map(({ opportunity, source, match }) => (
            <article
              className="soft-card flex flex-col p-5"
              key={opportunity.id}
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex flex-wrap gap-2">
                  <KindBadge type={opportunity.type} />
                  {source?.name && (
                    <Badge
                      variant="outline"
                      className="border-border text-[0.65rem] font-semibold text-muted-foreground"
                    >
                      {source.name}
                    </Badge>
                  )}
                  {source?.qualityScore !== null &&
                    source?.qualityScore !== undefined && (
                      <Badge
                        variant="outline"
                        className="border-emerald-700/20 bg-emerald-50 text-[0.62rem] font-bold text-emerald-800"
                      >
                        Source quality {source.qualityScore}/100
                      </Badge>
                    )}
                  {opportunity.enrichmentStatus === "enriched" ? (
                    <Badge variant="outline" className="border-primary/20 bg-primary/5 text-[0.62rem] font-bold text-primary">
                      Detail enriched
                    </Badge>
                  ) : opportunity.enrichmentStatus === "access_restricted" ? (
                    <Badge variant="outline" className="border-amber-700/20 bg-amber-50 text-[0.62rem] font-bold text-amber-800">
                      Source access restricted
                    </Badge>
                  ) : opportunity.enrichmentStatus === "pending" ? (
                    <Badge variant="outline" className="border-border text-[0.62rem] font-bold text-muted-foreground">
                      Detail pending
                    </Badge>
                  ) : (
                    <Badge variant="outline" className="border-border text-[0.62rem] font-bold text-muted-foreground">
                      Source-page fallback
                    </Badge>
                  )}
                  {opportunity.destinationStatus === "direct" ? (
                    <Badge variant="outline" className="border-emerald-700/20 bg-emerald-50 text-[0.62rem] font-bold text-emerald-800">
                      Direct application found
                    </Badge>
                  ) : opportunity.destinationStatus === "source_page" ? (
                    <Badge variant="outline" className="border-border text-[0.62rem] font-bold text-muted-foreground">
                      Source-page link
                    </Badge>
                  ) : null}
                </div>
                {match ? (
                  <div className="grid h-11 w-11 place-items-center rounded-2xl bg-primary/10 text-sm font-bold text-primary">
                    {match.overall}
                  </div>
                ) : (
                  <div className="rounded-full bg-muted px-3 py-1.5 text-[0.65rem] font-bold uppercase tracking-wide text-muted-foreground">
                    Profile needed
                  </div>
                )}
              </div>
              <h2 className="editorial-title mt-5 text-[1.7rem] leading-8">
                {opportunity.title}
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {opportunity.organization || "Independent opportunity"}
                {opportunity.location ? ` · ${opportunity.location}` : ""}
              </p>
              <p className="mt-4 line-clamp-3 text-sm leading-6 text-muted-foreground">
                {opportunity.summary ||
                  opportunity.description ||
                  opportunity.eligibility ||
                  "Full opportunity details are available at the source link."}
              </p>
              {match && (
                <>
                  <div className="mt-5 grid grid-cols-3 divide-x divide-border rounded-xl bg-secondary/50 px-1 py-3">
                    <div className="px-3">
                      <p className="text-[0.62rem] font-bold uppercase tracking-wider text-muted-foreground">
                        Suitability
                      </p>
                      <p className="mt-1 text-sm font-bold">
                        {match.suitability}
                      </p>
                    </div>
                    <div className="px-3">
                      <p className="text-[0.62rem] font-bold uppercase tracking-wider text-muted-foreground">
                        Urgency
                      </p>
                      <p className="mt-1 text-sm font-bold">{match.urgency}</p>
                    </div>
                    <div className="px-3">
                      <p className="text-[0.62rem] font-bold uppercase tracking-wider text-muted-foreground">
                        Efficiency
                      </p>
                      <p className="mt-1 text-sm font-bold">
                        {match.efficiency}
                      </p>
                    </div>
                  </div>
                  <p className="mt-3 text-xs leading-5 text-muted-foreground">
                    {match.explanation ||
                      "Match details are being refined from your profile and vault."}
                  </p>
                </>
              )}
              <details className="mt-4 rounded-xl border border-border/70 bg-secondary/35 p-3">
                <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-bold text-foreground">
                  <Sparkles className="h-3.5 w-3.5 text-primary" />
                  Match & application details
                </summary>
                <div className="mt-3 grid gap-3 text-xs leading-5 text-muted-foreground">
                  <p>
                    <span className="font-bold text-foreground">
                      Eligibility:
                    </span>{" "}
                    {opportunity.eligibility ||
                      "Review the source page for full eligibility details."}
                  </p>
                  <p>
                    <span className="font-bold text-foreground">
                      Preparation:
                    </span>{" "}
                    {opportunity.requirements?.length
                      ? opportunity.requirements.join(", ")
                      : "No explicit requirements were detected yet."}
                  </p>
                  {opportunity.awardValue && (
                    <p>
                      <span className="font-bold text-foreground">
                        Award / compensation:
                      </span>{" "}
                      {opportunity.awardValue}
                    </p>
                  )}
                  {match?.missingRequirements?.length ? (
                    <p>
                      <span className="font-bold text-foreground">
                        Potential gaps:
                      </span>{" "}
                      {match.missingRequirements.join(", ")}
                    </p>
                  ) : null}
                </div>
              </details>
              <div className="mt-5 flex flex-wrap items-end justify-between gap-3 border-t border-border/60 pt-4">
                <p className="text-xs text-muted-foreground">
                  Deadline{" "}
                  <span className="font-semibold text-foreground">
                    {formatDate(opportunity.deadlineAt)}
                  </span>
                </p>
                <div className="flex flex-wrap gap-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    aria-label="Relevant"
                    onClick={() =>
                      feedback.mutate({
                        opportunityId: opportunity.id,
                        feedback: "up",
                      })
                    }
                  >
                    <ThumbsUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="h-8 w-8"
                    aria-label="Not relevant"
                    onClick={() =>
                      feedback.mutate({
                        opportunityId: opportunity.id,
                        feedback: "down",
                      })
                    }
                  >
                    <ThumbsDown className="h-3.5 w-3.5" />
                  </Button>
                  {mode === "tailored" && source?.id ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="h-8 w-8"
                      aria-label={`Hide ${source.name ?? "source"} from tailored discovery`}
                      disabled={saveExclusions.isPending}
                      onClick={() =>
                        updateExclusion("excludedSourceIds", source.id)
                      }
                    >
                      <EyeOff className="h-3.5 w-3.5" />
                    </Button>
                  ) : null}
                  <a href={opportunity.url} target="_blank" rel="noreferrer">
                    <Button size="sm" variant="outline" className="h-8 text-xs">
                      Source page
                      <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                    </Button>
                  </a>
                  {opportunity.applicationUrl &&
                  opportunity.applicationUrl !== opportunity.url ? (
                    <a
                      href={opportunity.applicationUrl}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Button size="sm" className="h-8 text-xs">
                        Apply / register
                        <ExternalLink className="ml-1.5 h-3.5 w-3.5" />
                      </Button>
                    </a>
                  ) : null}
                  <Button
                    size="sm"
                    className="ml-1"
                    disabled={application.isPending}
                    onClick={() =>
                      application.mutate({
                        opportunityId: opportunity.id,
                        stage: "new",
                        deadlineAt: opportunity.deadlineAt,
                        requiredDocuments: opportunity.requirements ?? [],
                      })
                    }
                  >
                    <BookmarkPlus className="mr-1.5 h-3.5 w-3.5" />
                    Track
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
