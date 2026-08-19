import { createHash } from "node:crypto";
import { and, asc, eq, gte, like, lte, or } from "drizzle-orm";
import { invokeLLM } from "./_core/llm";
import { getDb } from "./db";
import { applications, documents, matchScores, notifications, opportunities, profiles, sources } from "../drizzle/schema";

type SourceRow = typeof sources.$inferSelect;
type ProfileRow = typeof profiles.$inferSelect;
type OpportunityRow = typeof opportunities.$inferSelect;

type CollectedOpportunity = {
  title: string;
  url: string;
  applicationUrl?: string | null;
  description?: string | null;
  organization?: string | null;
  location?: string | null;
  deadlineAt?: Date | null;
  eventAt?: Date | null;
  postedAt?: Date | null;
  requirements?: string[];
};

export const BUILT_IN_SOURCES: Array<Pick<SourceRow, "name" | "url" | "type" | "category">> = [
  { name: "Remote OK", url: "https://remoteok.com/api", type: "api", category: "job" },
  { name: "Conference Board — Conferences", url: "https://www.conference-board.org/rss/rss.cfm?type=conferences", type: "rss", category: "conference" },
  { name: "Simpler Grants.gov", url: "https://simpler.grants.gov/search", type: "web", category: "grant" },
  { name: "ScholarshipPortal", url: "https://www.scholarshipportal.com/", type: "web", category: "scholarship" },
  { name: "Scholarship Region", url: "https://www.scholarshipregion.com/feed/", type: "rss", category: "scholarship" },
  { name: "Scholarship America", url: "https://scholarshipamerica.org/students/browse-scholarships/", type: "web", category: "scholarship" },
  { name: "Opportunity Desk — Scholarships & Fellowships", url: "https://opportunitydesk.org/category/fellowships-and-scholarships/", type: "web", category: "scholarship" },
  { name: "International Conference Alerts", url: "https://internationalconferencealerts.com/", type: "web", category: "conference" },
  { name: "Conference Alerts — India", url: "https://conferencealerts.com/country-listing?country=India", type: "web", category: "conference" },
  { name: "CFP List", url: "https://www.cfplist.com/", type: "web", category: "conference" },
];

const MAX_ITEMS_PER_SOURCE = 8;
const MAX_SOURCES_PER_REFRESH = 4;

function cleanText(value: string | null | undefined) {
  const withoutTags = (value ?? "").replace(/<[^>]+>/g, " ");
  return withoutTags
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&(amp|quot|apos|lt|gt);/gi, (_, entity: string) => {
      const entities: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">" };
      return entities[entity.toLowerCase()] ?? "";
    })
    .replace(/\s+/g, " ")
    .trim();
}

function readTag(block: string, tag: string) {
  const match = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return cleanText(match?.[1]?.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1"));
}

function parseDate(value: string | null | undefined) {
  const parsed = value ? new Date(value) : null;
  return parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
}

function guessType(source: SourceRow, item: CollectedOpportunity) {
  if (source.category) return source.category;
  const text = `${item.title} ${item.description ?? ""}`.toLowerCase();
  if (/scholarship|fellowship|bursary/.test(text)) return "scholarship" as const;
  if (/grant|funding|award/.test(text)) return "grant" as const;
  if (/conference|symposium|congress/.test(text)) return "conference" as const;
  if (/seminar|workshop|webinar/.test(text)) return "seminar" as const;
  return "job" as const;
}

function parseRss(xml: string): CollectedOpportunity[] {
  const blocks = xml.match(/<(?:item|entry)(?:\s[^>]*)?>[\s\S]*?<\/(?:item|entry)>/gi) ?? [];
  return blocks.slice(0, MAX_ITEMS_PER_SOURCE).map(block => {
    const atomLink = block.match(/<link[^>]+href=["']([^"']+)["'][^>]*>/i)?.[1];
    const url = atomLink ?? readTag(block, "link") ?? readTag(block, "guid");
    return {
      title: readTag(block, "title"),
      url,
      description: readTag(block, "description") || readTag(block, "summary") || readTag(block, "content"),
      postedAt: parseDate(readTag(block, "pubDate") || readTag(block, "updated") || readTag(block, "published")),
    };
  }).filter(item => item.title && item.url);
}

export function parseScholarshipRegionFeed(xml: string): CollectedOpportunity[] {
  return parseRss(xml).filter((item) => {
    const title = item.title.toLowerCase();
    const context = `${title} ${item.description ?? ""}`.toLowerCase();
    if (/\bguide\b|\bvisa\b|\branking\b|\btips?\b|\bbest universiti/.test(title)) return false;
    return /scholarship|fellowship|internship|grant|bursary|award|funded|funding|opportunit|student program|training program|exchange program/.test(context);
  });
}

function toArray(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.filter((item): item is Record<string, unknown> => !!item && typeof item === "object");
  if (payload && typeof payload === "object") {
    const object = payload as Record<string, unknown>;
    for (const key of ["jobs", "data", "results", "jobPostings"]) {
      if (Array.isArray(object[key])) return object[key] as Record<string, unknown>[];
    }
  }
  return [];
}

function parseJsonJobs(payload: unknown): CollectedOpportunity[] {
  return toArray(payload).slice(0, MAX_ITEMS_PER_SOURCE).map(item => {
    const categories = item.categories as Record<string, unknown> | undefined;
    const location = typeof item.location === "string" ? item.location : typeof categories?.location === "string" ? categories.location : (item.location as Record<string, unknown> | undefined)?.name as string | undefined;
    const url = String(item.absolute_url ?? item.hostedUrl ?? item.jobUrl ?? item.apply_url ?? item.applyUrl ?? item.url ?? "");
    return {
      title: String(item.title ?? item.name ?? item.position ?? item.text ?? ""),
      url,
      description: cleanText(String(item.content ?? item.descriptionPlain ?? item.descriptionHtml ?? item.description ?? "")),
      organization: typeof item.companyName === "string" ? item.companyName : typeof item.company === "string" ? item.company : null,
      location: location ?? null,
      postedAt: parseDate(String(item.updated_at ?? item.createdAt ?? item.publishedAt ?? "")),
      requirements: Array.isArray(item.requirements) ? item.requirements.filter((value): value is string => typeof value === "string") : Array.isArray(item.tags) ? item.tags.filter((value): value is string => typeof value === "string") : [],
    };
  }).filter(item => item.title && item.url);
}

export function parseWebPage(html: string, baseUrl: string): CollectedOpportunity[] {
  const anchors = Array.from(html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi));
  const bookmarked = anchors.filter(match => /\brel=["'][^"']*\bbookmark\b[^"']*["']/i.test(match[0]));
  const candidateAnchors = bookmarked.length ? bookmarked : anchors;
  const seen = new Set<string>();
  const canonicalBaseUrl = new URL(baseUrl).toString();
  const host = new URL(baseUrl).hostname.replace(/^www\./, "");
  return candidateAnchors.flatMap((match) => {
    const title = cleanText(match[2]);
    const href = match[1]?.trim();
    if (!href || !title || title.length < 4 || /^(learn more|read more|view details)$/i.test(title) || !/scholarship|grant|fund|job|career|internship|fellowship|conference|seminar|workshop|webinar|opportunit|apply|cfp|call for papers/i.test(`${title} ${href}`)) return [];
    let url: string;
    try { url = new URL(href, baseUrl).toString(); } catch { return []; }
    if (url === canonicalBaseUrl) return [];
    if (!/^https?:/.test(url) || seen.has(url)) return [];
    seen.add(url);
    return [{ title: title.slice(0, 500), url, description: `Discovered on ${host}.`, organization: host }];
  }).slice(0, MAX_ITEMS_PER_SOURCE);
}

export function parseScholarshipAmerica(html: string, baseUrl: string): CollectedOpportunity[] {
  const anchors = Array.from(html.matchAll(/<a\b(?=[^>]*\bclass=["'][^"']*mgpb-listing-item__heading[^"']*["'])(?=[^>]*\bhref=["']([^"']*\/scholarship\/[^"']*)["'])[^>]*>([\s\S]*?)<\/a>/gi));
  const seen = new Set<string>();
  return anchors.flatMap((match) => {
    const title = cleanText(match[2]);
    let url: string;
    try { url = new URL(match[1], baseUrl).toString(); } catch { return []; }
    if (!title || title.length < 4 || seen.has(url)) return [];
    seen.add(url);
    return [{ title: title.slice(0, 500), url, applicationUrl: url, description: "Published by Scholarship America.", organization: "Scholarship America" }];
  }).slice(0, MAX_ITEMS_PER_SOURCE);
}

export function parseOpportunityDesk(html: string, baseUrl: string): CollectedOpportunity[] {
  const anchors = Array.from(html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi));
  const seen = new Set<string>();
  return anchors.flatMap((match) => {
    const title = cleanText(match[2]);
    let url: string;
    try { url = new URL(match[1], baseUrl).toString(); } catch { return []; }
    const pathname = new URL(url).pathname;
    if (!/^\/\d{4}\/\d{2}\/\d{2}\/.+\/$/.test(pathname) || !title || title.length < 8 || seen.has(url)) return [];
    seen.add(url);
    return [{ title: title.slice(0, 500), url, description: "Discovered on Opportunity Desk.", organization: "Opportunity Desk" }];
  }).slice(0, MAX_ITEMS_PER_SOURCE);
}

function parseSourcePage(source: SourceRow, html: string): CollectedOpportunity[] {
  const host = new URL(source.url).hostname.toLowerCase();
  if (host.endsWith("scholarshipamerica.org")) return parseScholarshipAmerica(html, source.url);
  if (host.endsWith("opportunitydesk.org")) return parseOpportunityDesk(html, source.url);
  return parseWebPage(html, source.url);
}

async function collectFromSource(source: SourceRow) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(source.url, { headers: { "user-agent": "OpportunityAtlas/1.0 (+source-monitor)" }, signal: controller.signal });
    if (!response.ok) throw new Error(`Source returned ${response.status}`);
    const contentType = response.headers.get("content-type") ?? "";
    const body = await response.text();
    const sourceUrl = new URL(source.url);
    if (sourceUrl.hostname.endsWith("scholarshipregion.com") && sourceUrl.pathname.startsWith("/feed")) return parseScholarshipRegionFeed(body);
    if (source.type === "rss" || contentType.includes("xml") || body.trim().startsWith("<?xml") || body.trim().startsWith("<rss")) return parseRss(body);
    if (source.type === "web" || source.type === "manual" || contentType.includes("text/html")) return parseSourcePage(source, body);
    return parseJsonJobs(JSON.parse(body));
  } finally { clearTimeout(timeout); }
}

function sourceQuality(source: SourceRow, collected: CollectedOpportunity[]) {
  const distinct = new Set(collected.map(item => item.url)).size;
  const populated = collected.filter(item => item.title.length > 8 && item.url.startsWith("http")).length;
  const trustedHost = /\.gov\b|\.edu\b|\.org\b/.test(new URL(source.url).hostname) ? 12 : 0;
  return Math.min(100, distinct ? 35 + Math.min(45, populated * 6) + trustedHost + (source.type === "rss" || source.type === "api" || source.type === "ats" ? 8 : 0) : 10);
}

export async function ensureBuiltInSources() {
  const db = await getDb();
  if (!db) return 0;
  let created = 0;
  for (const source of BUILT_IN_SOURCES) {
    const existing = await db.select({ id: sources.id }).from(sources).where(and(eq(sources.url, source.url), eq(sources.isBuiltIn, true))).limit(1);
    if (!existing.length) {
      await db.insert(sources).values({ ...source, userId: null, isPublic: true, isBuiltIn: true, shareRequested: false, reviewStatus: "approved", status: "active" });
      created += 1;
    }
  }
  return created;
}

function keywordSet(values: string[]) {
  return new Set(values.flatMap(value => value.toLowerCase().split(/[^a-z0-9+#.-]+/)).filter(word => word.length > 1));
}

function fallbackSuitability(profile: ProfileRow, opportunity: OpportunityRow) {
  const profileTerms = keywordSet([...(profile.skills ?? []), ...(profile.domains ?? []), profile.careerStage ?? "", profile.educationLevel ?? ""]);
  const opportunityTerms = keywordSet([opportunity.title, opportunity.description ?? "", opportunity.eligibility ?? "", ...(opportunity.requirements ?? [])]);
  const matched = Array.from(profileTerms).filter(term => opportunityTerms.has(term));
  return { value: Math.min(94, 35 + matched.length * 10), matched };
}

export function calculateUrgencyScore(deadlineAt: Date | null, now = Date.now()) {
  if (!deadlineAt) return 35;
  const days = Math.ceil((deadlineAt.getTime() - now) / 86_400_000);
  if (days < 0) return 0;
  if (days <= 3) return 100;
  if (days <= 7) return 92;
  if (days <= 14) return 82;
  if (days <= 30) return 68;
  if (days <= 90) return 50;
  return 32;
}

export function calculateEfficiencyScore(requirements: string[] | null, documentRows: Pick<typeof documents.$inferSelect, "type" | "filename" | "tags">[]) {
  if (!requirements?.length) return documentRows.length ? 70 : 50;
  const vaultTerms = keywordSet(documentRows.flatMap(document => [document.type, document.filename, ...(document.tags ?? [])]));
  const covered = requirements.filter(requirement => Array.from(keywordSet([requirement])).some(term => vaultTerms.has(term)));
  return Math.round((covered.length / requirements.length) * 100);
}

export function calculateCompositeScore(values: { suitability: number; urgency: number; efficiency: number; suitabilityWeight: number; urgencyWeight: number; efficiencyWeight: number }) {
  return Math.round((values.suitability * values.suitabilityWeight + values.urgency * values.urgencyWeight + values.efficiency * values.efficiencyWeight) / 100);
}

async function scoreOpportunity(profile: ProfileRow, opportunity: OpportunityRow, documentRows: (typeof documents.$inferSelect)[]) {
  const fallback = fallbackSuitability(profile, opportunity);
  let suitability = fallback.value;
  let matchedSignals = fallback.matched.slice(0, 8);
  let missingRequirements = (opportunity.requirements ?? []).slice(0, 8);
  let explanation = "A preliminary score based on the structured profile and the opportunity requirements.";
  try {
    const response = await invokeLLM({
      model: "gpt-5-mini",
      messages: [
        { role: "system", content: "Evaluate career fit only from the supplied facts. Do not infer protected characteristics or facts not present. Use conservative, concise explanations." },
        { role: "user", content: JSON.stringify({ profile: { skills: profile.skills ?? [], domains: profile.domains ?? [], careerStage: profile.careerStage, educationLevel: profile.educationLevel, languages: profile.languages ?? [], locations: profile.locations ?? [] }, opportunity: { title: opportunity.title, type: opportunity.type, description: opportunity.description, eligibility: opportunity.eligibility, requirements: opportunity.requirements ?? [], location: opportunity.location } }) },
      ],
      response_format: { type: "json_schema", json_schema: { name: "match_explanation", strict: true, schema: { type: "object", properties: { suitability: { type: "integer", minimum: 0, maximum: 100 }, matchedSignals: { type: "array", items: { type: "string" } }, missingRequirements: { type: "array", items: { type: "string" } }, explanation: { type: "string" } }, required: ["suitability", "matchedSignals", "missingRequirements", "explanation"], additionalProperties: false } } },
      maxTokens: 700,
    });
    const content = response.choices[0]?.message?.content;
    const parsed = JSON.parse(typeof content === "string" ? content : "{}") as { suitability?: number; matchedSignals?: string[]; missingRequirements?: string[]; explanation?: string };
    suitability = typeof parsed.suitability === "number" ? parsed.suitability : suitability;
    matchedSignals = parsed.matchedSignals ?? matchedSignals;
    missingRequirements = parsed.missingRequirements ?? missingRequirements;
    explanation = parsed.explanation ?? explanation;
  } catch (error) { console.warn("[Matching] LLM scoring unavailable; using deterministic fallback", error); }
  const urgency = calculateUrgencyScore(opportunity.deadlineAt);
  const efficiency = calculateEfficiencyScore(opportunity.requirements, documentRows);
  const overall = calculateCompositeScore({ suitability, urgency, efficiency, suitabilityWeight: profile.suitabilityWeight, urgencyWeight: profile.urgencyWeight, efficiencyWeight: profile.efficiencyWeight });
  return { overall, suitability, urgency, efficiency, matchedSignals, missingRequirements, explanation };
}

async function upsertOpportunity(source: SourceRow, item: CollectedOpportunity) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const canonicalKey = createHash("sha256").update(`${source.id}|${item.url}|${item.title.toLowerCase()}`).digest("hex");
  const ownerId = source.isBuiltIn || source.reviewStatus === "approved" ? null : source.userId;
  const values = { sourceId: source.id, ownerId, canonicalKey, title: item.title.slice(0, 500), type: guessType(source, item), organization: item.organization?.slice(0, 320) ?? null, location: item.location?.slice(0, 320) ?? null, url: item.url, applicationUrl: item.applicationUrl ?? null, description: item.description ?? null, requirements: item.requirements ?? [], deadlineAt: item.deadlineAt ?? null, eventAt: item.eventAt ?? null, postedAt: item.postedAt ?? null, fetchedAt: new Date(), lastSeenAt: new Date(), status: "active" as const };
  await db.insert(opportunities).values(values).onDuplicateKeyUpdate({ set: { ...values, updatedAt: new Date() } });
  return (await db.select().from(opportunities).where(eq(opportunities.canonicalKey, canonicalKey)).limit(1))[0];
}

async function scoreForAllProfiles(opportunity: OpportunityRow) {
  const db = await getDb();
  if (!db) return 0;
  const allProfiles = opportunity.ownerId ? await db.select().from(profiles).where(eq(profiles.userId, opportunity.ownerId)).limit(1) : await db.select().from(profiles).limit(40);
  let scored = 0;
  for (const profile of allProfiles) {
    const vault = await db.select().from(documents).where(eq(documents.userId, profile.userId));
    const result = await scoreOpportunity(profile, opportunity, vault);
    const existing = (await db.select({ id: matchScores.id }).from(matchScores).where(and(eq(matchScores.userId, profile.userId), eq(matchScores.opportunityId, opportunity.id))).limit(1))[0];
    await db.insert(matchScores).values({ userId: profile.userId, opportunityId: opportunity.id, ...result }).onDuplicateKeyUpdate({ set: { ...result, updatedAt: new Date(), scoredAt: new Date() } });
    if (!existing && result.overall >= 70) {
      await db.insert(notifications).values({ userId: profile.userId, type: "match", title: `Strong match: ${opportunity.title}`, body: `This ${opportunity.type} scored ${result.overall} across Suitability, Urgency, and Efficiency.` });
    }
    scored += 1;
  }
  return scored;
}

async function createDeadlineNotifications() {
  const db = await getDb();
  if (!db) return 0;
  const now = new Date();
  const cutoff = new Date(now.getTime() + 7 * 86_400_000);
  const dueSoon = await db
    .select({ application: applications, opportunity: opportunities })
    .from(applications)
    .innerJoin(opportunities, eq(applications.opportunityId, opportunities.id))
    .where(and(gte(applications.deadlineAt, now), lte(applications.deadlineAt, cutoff)))
    .limit(100);
  let created = 0;
  for (const { application, opportunity } of dueSoon) {
    const marker = `application:${application.id}`;
    const existing = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(and(eq(notifications.userId, application.userId), eq(notifications.type, "deadline"), like(notifications.body, `%${marker}%`)))
      .limit(1);
    if (!existing.length) {
      const days = Math.max(0, Math.ceil((application.deadlineAt!.getTime() - now.getTime()) / 86_400_000));
      await db.insert(notifications).values({ userId: application.userId, type: "deadline", title: `Deadline approaching: ${opportunity.title}`, body: `${marker} · Your application deadline is in ${days === 0 ? "less than one day" : `${days} day${days === 1 ? "" : "s"}`}.` });
      created += 1;
    }
  }
  return created;
}

export async function runSourceCollection(sourceId?: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  if (!sourceId) await ensureBuiltInSources();
  const activeSources = await db.select().from(sources).where(sourceId ? eq(sources.id, sourceId) : or(eq(sources.status, "active"), eq(sources.status, "error"))).orderBy(asc(sources.lastRunAt), asc(sources.updatedAt)).limit(sourceId ? 1 : MAX_SOURCES_PER_REFRESH);
  const summary = { sources: activeSources.length, opportunities: 0, scores: 0, deadlineAlerts: 0, errors: [] as string[] };
  for (const source of activeSources) {
    try {
      const collected = await collectFromSource(source);
      for (const item of collected) {
        const opportunity = await upsertOpportunity(source, item);
        if (opportunity) { summary.opportunities += 1; summary.scores += await scoreForAllProfiles(opportunity); }
      }
      const qualityScore = sourceQuality(source, collected);
      const promote = source.shareRequested && qualityScore >= 60 && collected.length >= 3;
      await db.update(sources).set({ lastRunAt: new Date(), lastError: null, status: "active", qualityScore, isPublic: promote || source.isPublic, reviewStatus: promote ? "approved" : source.reviewStatus, approvedAt: promote ? new Date() : source.approvedAt, updatedAt: new Date() }).where(eq(sources.id, source.id));
      if (promote) await db.update(opportunities).set({ ownerId: null, updatedAt: new Date() }).where(eq(opportunities.sourceId, source.id));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown collection error";
      summary.errors.push(`${source.name}: ${message}`);
      await db.update(sources).set({ lastRunAt: new Date(), lastError: message.slice(0, 2_000), status: "error", updatedAt: new Date() }).where(eq(sources.id, source.id));
    }
  }
  summary.deadlineAlerts = await createDeadlineNotifications();
  return summary;
}
