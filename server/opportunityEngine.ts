import { createHash } from "node:crypto";
import { and, asc, eq, gte, like, lte, or } from "drizzle-orm";
import { invokeLLM, isLlmConfigured } from "./_core/llm";
import { safeFetch } from "./safeFetch";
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

type EnrichmentFacts = {
  summary: string;
  eligibility: string;
  requirements: string[];
  awardValue: string;
  deadlineAt: Date | null;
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
  // Added for funded postgraduate study, African and Nigerian opportunities, and research jobs.
  { name: "FindAPhD — open to non-EU students", url: "https://www.findaphd.com/phds/latest/non-eu-students/?01w0", type: "web", category: "scholarship" },
  { name: "FindAPhD — Mechanical Engineering", url: "https://www.findaphd.com/phds/latest/mechanical-engineering/?30M7o2-1", type: "web", category: "scholarship" },
  { name: "EURAXESS — research jobs", url: "https://euraxess.ec.europa.eu/jobs/search?f%5B0%5D=offer_type%3Ajob_offer", type: "web", category: "job" },
  { name: "EURAXESS — funding offers", url: "https://euraxess.ec.europa.eu/jobs/search?f%5B0%5D=offer_type%3Afunding", type: "web", category: "grant" },
  { name: "Opportunities for Africans — Scholarships", url: "https://www.opportunitiesforafricans.com/category/scholarships/", type: "web", category: "scholarship" },
  { name: "Opportunities for Africans — Fellowships", url: "https://www.opportunitiesforafricans.com/category/fellowships/", type: "web", category: "scholarship" },
];

const MAX_ITEMS_PER_SOURCE = 8;
const MAX_SOURCES_PER_REFRESH = 4;
const MAX_ENRICHMENTS_PER_REFRESH = 3;
const DETAIL_PAGE_TIMEOUT_MS = 12_000;
const DETAIL_PAGE_MAX_CHARS = 120_000;

function cleanText(value: string | null | undefined) {
  const withoutTags = (value ?? "").replace(/<[^>]+>/g, " ");
  return withoutTags
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number.parseInt(code, 10)))
    .replace(/&(amp|quot|apos|lt|gt|nbsp|ndash|mdash|rsquo|lsquo|hellip);/gi, (_, entity: string) => {
      const entities: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", hellip: "…" };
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

function selectPrimaryContentHtml(html: string) {
  const conferenceAlertsEntry = html.match(/<div\b[^>]*id=["']eventInfoContainer["'][^>]*>([\s\S]*?)(?=<div\b[^>]*\bid=["']|<\/body>)/i)?.[1];
  const cfpEntryStart = html.search(/<div\b[^>]*class=["'][^"']*\bentry\b[^"']*["'][^>]*>/i);
  const cfpEntryAndBody = cfpEntryStart >= 0 ? html.slice(cfpEntryStart) : null;
  const cfpSidebarStart = cfpEntryAndBody?.search(/<div\b[^>]*(?:id=["']sidebar["']|class=["'][^"']*sidebar-offcanvas[^"']*["'])/i) ?? -1;
  const cfpEntry = cfpEntryAndBody ? cfpEntryAndBody.slice(0, cfpSidebarStart > 0 ? cfpSidebarStart : 60_000) : null;
  return html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1]
    ?? html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1]
    ?? html.match(/<div\b[^>]*class=["'][^"']*(?:entry-content|post-content|article-content|opportunity-content)[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1]
    ?? conferenceAlertsEntry
    ?? cfpEntry
    ?? html;
}

function flattenJsonLd(value: unknown, nodes: Record<string, unknown>[] = []) {
  if (Array.isArray(value)) {
    value.forEach(item => flattenJsonLd(item, nodes));
    return nodes;
  }
  if (!value || typeof value !== "object") return nodes;
  const node = value as Record<string, unknown>;
  nodes.push(node);
  if (node["@graph"]) flattenJsonLd(node["@graph"], nodes);
  return nodes;
}

function extractJobPostingDescription(html: string) {
  const scripts = Array.from(html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi));
  for (const script of scripts) {
    try {
      const nodes = flattenJsonLd(JSON.parse(script[1]));
      const jobPosting = nodes.find(node => {
        const type = node["@type"];
        return typeof type === "string" ? type.toLowerCase() === "jobposting" : Array.isArray(type) && type.some(item => typeof item === "string" && item.toLowerCase() === "jobposting");
      });
      const description = jobPosting?.description;
      if (typeof description === "string" && cleanText(description).length >= 80) return description;
    } catch {
      // Invalid or unrelated JSON-LD should not affect ordinary page-text extraction.
    }
  }
  return "";
}

export function extractVisiblePageText(html: string) {
  const preferredContent = selectPrimaryContentHtml(html);
  const structuredJobDescription = extractJobPostingDescription(html);
  const isDedicatedEntry = /<div\b[^>]*class=["'][^"']*\bentry\b[^"']*["']/i.test(html) || /<div\b[^>]*id=["']eventInfoContainer["']/i.test(html);
  const metaDescription = html.match(/<meta\b[^>]*(?:name|property)=["'](?:description|og:description)["'][^>]*content=["']([^"']+)["'][^>]*>/i)?.[1]
    ?? html.match(/<meta\b[^>]*content=["']([^"']+)["'][^>]*(?:name|property)=["'](?:description|og:description)["'][^>]*>/i)?.[1]
    ?? "";
  return cleanText(
    `${structuredJobDescription ? "" : isDedicatedEntry ? "" : metaDescription} ${structuredJobDescription || preferredContent}`
      .replace(/<!--|-->/g, " ")
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, " ")
  ).slice(0, DETAIL_PAGE_MAX_CHARS);
}

export function isAccessRestrictedPage(status: number, body: string) {
  if ([401, 403, 429].includes(status)) return true;
  const text = extractVisiblePageText(body).toLowerCase();
  return /access denied|access restricted|captcha|verify you are human|security check|temporarily blocked|unusual traffic|just a moment/.test(text);
}

export function shouldAttemptEnrichment(status: OpportunityRow["enrichmentStatus"]) {
  return status === "pending" || status === "failed";
}

const AGGREGATOR_HOSTS = [
  "conferencealerts.com",
  "internationalconferencealerts.com",
  "cfplist.com",
  "opportunitydesk.org",
  "scholarshipregion.com",
  "scholarshipamerica.org",
  "remoteok.com",
];

function isAggregatorHost(host: string) {
  const normalizedHost = host.replace(/^www\./, "").toLowerCase();
  return AGGREGATOR_HOSTS.some(aggregator => normalizedHost === aggregator || normalizedHost.endsWith(`.${aggregator}`));
}

function toAbsoluteHttpUrl(href: string, pageUrl: string) {
  try {
    const url = new URL(href, pageUrl);
    return /^https?:$/.test(url.protocol) ? url : null;
  } catch {
    return null;
  }
}

export function resolveDirectApplicationUrl(html: string, pageUrl: string) {
  const anchors = Array.from(selectPrimaryContentHtml(html).matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi));
  const candidates = anchors.flatMap(match => {
    const attributes = match[0];
    const aria = attributes.match(/\b(?:aria-label|title)=["']([^"']+)["']/i)?.[1] ?? "";
    const label = cleanText(`${match[2]} ${aria}`).toLowerCase();
    if (/how to apply|application guide|application requirements|application process|learn more|read more/.test(label)) return [];
    const resolvedUrl = toAbsoluteHttpUrl(match[1], pageUrl);
    if (!resolvedUrl) return [];
    const url = resolvedUrl.toString();
    const sourceHost = new URL(pageUrl).hostname.toLowerCase();
    const candidateHost = resolvedUrl.hostname.toLowerCase();
    const candidatePath = resolvedUrl.pathname.toLowerCase();
    if (sourceHost.endsWith("opportunitydesk.org") && candidatePath.startsWith("/odic/")) return [];
    if (sourceHost.endsWith("cfplist.com") && candidateHost.endsWith("cfplist.com") && /\/(?:submit|pro(?:\/|$)|newsletter|popularcfps|locations|guidebook)(?:\/|$)/.test(candidatePath)) return [];
    if (!/\b(apply|application|register|registration|submit)\b/.test(label)) return [];
    if (isAggregatorHost(candidateHost)) return [];
    const score = /apply now|start application|submit application|application form|register now|register here/.test(label) ? 3 : 2;
    return [{ url, score }];
  });
  return candidates.sort((left, right) => right.score - left.score)[0]?.url ?? null;
}

export function resolveOrganizerWebsiteUrl(html: string, pageUrl: string) {
  const anchors = Array.from(selectPrimaryContentHtml(html).matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi));
  for (const match of anchors) {
    const attributes = match[0];
    const aria = attributes.match(/\b(?:aria-label|title)=["']([^"']+)["']/i)?.[1] ?? "";
    const label = cleanText(`${match[2]} ${aria}`).toLowerCase();
    if (!/(?:event|conference|organizer|official) website|organizer details|visit (?:the )?website/.test(label)) continue;
    const url = toAbsoluteHttpUrl(match[1], pageUrl);
    if (url && !isAggregatorHost(url.hostname)) return url.toString();
  }
  return null;
}

async function resolveVerifiedApplicationUrl(html: string, pageUrl: string) {
  const directApplicationUrl = resolveDirectApplicationUrl(html, pageUrl);
  if (directApplicationUrl) return directApplicationUrl;
  const organizerUrl = resolveOrganizerWebsiteUrl(html, pageUrl);
  if (!organizerUrl) return null;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DETAIL_PAGE_TIMEOUT_MS);
  try {
    const response = await safeFetch(organizerUrl, { headers: { "user-agent": "OpportunityAtlas/1.0 (+application-link-verification)" }, signal: controller.signal });
    const contentType = response.headers.get("content-type") ?? "";
    const body = (await response.text()).slice(0, DETAIL_PAGE_MAX_CHARS);
    if (!response.ok || !contentType.includes("text/html") || isAccessRestrictedPage(response.status, body)) return null;
    return resolveDirectApplicationUrl(body, organizerUrl);
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function buildFallbackSummary(title: string, detailText: string) {
  const visibleText = extractVisiblePageText(detailText);
  const sentences = visibleText.match(/[^.!?]+[.!?]+/g) ?? [];
  const factualSentences = sentences.filter(sentence => /\b(deadline|apply|application|eligible|eligibility|must|require(?:d|ments?)|qualification|seeks?\s+(?:an?|qualified|candidates|applicants|to\s+(?:hire|fill))|position|award|funded|stipend|tuition|register|submit|open to)\b/i.test(sentence));
  const significantTitleWords = title.toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length > 4);
  const openingMentionsOpportunity = significantTitleWords.some(word => sentences[0]?.toLowerCase().includes(word));
  const selectedSentences = factualSentences.length
    ? (factualSentences[0] === sentences[0] ? factualSentences : openingMentionsOpportunity ? [sentences[0], ...factualSentences] : factualSentences)
    : sentences;
  const summary = selectedSentences.slice(0, 2).join(" ").trim().slice(0, 700);
  return summary || visibleText.slice(0, 700) || `Review the original detail page for the current information about ${title}.`;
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
    if (/\b(?:\d+|[a-z]+)\s+(?:study abroad\s+)?scholarship opportunities\b|\btop\s+\d+\s+(?:scholarships|opportunities)\b|\bscholarships?\s+(?:currently\s+)?open\s*(?:now|this\s+(?:month|week))\b/.test(title)) return false;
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
    if (!/^\/\d{4}\/\d{2}\/\d{2}\/.+\/$/.test(pathname) || !title || title.length < 8 || /^(home|about|contact|opportunities|scholarships)$/i.test(title) || /\b\d+\s+(?:study abroad )?scholarship opportunities\b|\btop\s+\d+\s+(?:scholarships|opportunities)\b/i.test(title) || seen.has(url)) return [];
    seen.add(url);
    return [{ title: title.slice(0, 500), url, description: "Discovered on Opportunity Desk.", organization: "Opportunity Desk" }];
  }).slice(0, MAX_ITEMS_PER_SOURCE);
}

/**
 * Collects listing links whose path matches `pathPattern`. Shared by site adapters whose
 * listing pages mix navigation with one link per opportunity.
 */
function parseLinksByPath(
  html: string,
  baseUrl: string,
  options: { pathPattern: RegExp; organization: string; minTitleLength?: number; rejectTitle?: RegExp; sameHostOnly?: boolean },
): CollectedOpportunity[] {
  const anchors = Array.from(html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi));
  const baseHost = new URL(baseUrl).hostname.replace(/^www\./, "");
  const seen = new Set<string>();
  return anchors.flatMap(match => {
    const title = cleanText(match[2]);
    let parsed: URL;
    try { parsed = new URL(match[1].replace(/&amp;/g, "&"), baseUrl); } catch { return []; }
    if (!/^https?:$/.test(parsed.protocol)) return [];
    if (options.sameHostOnly !== false && parsed.hostname.replace(/^www\./, "") !== baseHost) return [];
    if (!options.pathPattern.test(parsed.pathname + parsed.search)) return [];
    if (!title || title.length < (options.minTitleLength ?? 12)) return [];
    if (/^(read more|learn more|view details|apply|more)$/i.test(title)) return [];
    if (options.rejectTitle?.test(title)) return [];
    parsed.hash = "";
    const url = parsed.toString();
    if (seen.has(url)) return [];
    seen.add(url);
    return [{ title: title.slice(0, 500), url, description: `Discovered on ${options.organization}.`, organization: options.organization }];
  }).slice(0, MAX_ITEMS_PER_SOURCE);
}

/** FindAPhD listing pages link each project as /phds/project/{slug}/?p{id}. */
export function parseFindAPhd(html: string, baseUrl: string) {
  return parseLinksByPath(html, baseUrl, { pathPattern: /^\/phds\/project\/[^/]+\/\?p\d+/, organization: "FindAPhD" });
}

/** EURAXESS search results link each offer as /jobs/{numeric id}. */
export function parseEuraxess(html: string, baseUrl: string) {
  return parseLinksByPath(html, baseUrl, { pathPattern: /^\/jobs\/\d+\/?$/, organization: "EURAXESS" });
}

/** Opportunities for Africans posts live at a single top-level slug; skip archive and utility paths. */
export function parseOpportunitiesForAfricans(html: string, baseUrl: string) {
  return parseLinksByPath(html, baseUrl, {
    pathPattern: /^\/(?!category\/|author\/|tag\/|page\/|about|contact|privacy|advertise|disclaimer|terms|wp-|feed)[a-z0-9-]{20,}\/?$/,
    organization: "Opportunities for Africans",
    minTitleLength: 20,
    rejectTitle: /\b\d+\s+(?:scholarships|opportunities|fellowships)\b/i,
  });
}

function parseSourcePage(source: SourceRow, html: string): CollectedOpportunity[] {
  const host = new URL(source.url).hostname.toLowerCase();
  if (host.endsWith("findaphd.com")) return parseFindAPhd(html, source.url);
  if (host.endsWith("euraxess.ec.europa.eu")) return parseEuraxess(html, source.url);
  if (host.endsWith("opportunitiesforafricans.com")) return parseOpportunitiesForAfricans(html, source.url);
  if (host.endsWith("scholarshipamerica.org")) return parseScholarshipAmerica(html, source.url);
  if (host.endsWith("opportunitydesk.org")) return parseOpportunityDesk(html, source.url);
  return parseWebPage(html, source.url);
}

async function collectFromSource(source: SourceRow) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await safeFetch(source.url, { headers: { "user-agent": "OpportunityAtlas/1.0 (+source-monitor)" }, signal: controller.signal });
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

function factSentences(detailText: string, matcher: RegExp, limit = 3) {
  return detailText
    .split(/(?<=[.!?])\s+/)
    .map(sentence => cleanText(sentence))
    .filter(sentence => sentence.length > 18 && matcher.test(sentence))
    .slice(0, limit);
}

export function extractStructuredPageFacts(detailText: string) {
  const eligibility = factSentences(detailText, /\b(eligible|eligibility|applicants? (?:must|should|are)|open to|who can apply|permanent resident|citizen|undergraduate|graduate student|must be|must have|have (?:a|an) (?:graduate|undergraduate|bachelor|master)|residents? of|nationals? of)\b/i, 2).join(" ").slice(0, 1_500);
  const requirements = Array.from(new Set(factSentences(detailText, /\b(required|requirements?|qualifications?|submit|application (?:must|should)|documents?|transcript|cv|resume|recommendation|statement|skills?|experience)\b/i, 8).map(sentence => sentence.slice(0, 220))));
  const awardValue = factSentences(detailText, /(?:[$€£]\s?[\d,.]+|\b(?:fully funded|funded|stipend|award(?:ed)?|prize|tuition|grant)\b)/i, 2).join(" ").slice(0, 160);
  const datePattern = "([A-Z][a-z]+\\s+\\d{1,2},?\\s+\\d{4}|\\d{1,2}\\s+[A-Z][a-z]+\\s+\\d{4})";
  const deadlineMatch = detailText.match(new RegExp(`\\b(?:application\\s+)?(?:deadline|closing date|due date)(?:\\s+is|:|\\s+for)?\\s*(?:on\\s+)?${datePattern}`, "i"))
    ?? detailText.match(new RegExp(`\\b(?:apply\\s+by|applications?\\s+close(?:s)?\\s+(?:on\\s+)?)${datePattern}`, "i"));
  const deadlineAt = deadlineMatch?.[1] ? parseDate(deadlineMatch[1]) : null;
  return { eligibility, requirements, awardValue, deadlineAt };
}

function normalizeExtractedFacts(value: unknown, title: string, detailText: string): EnrichmentFacts {
  const candidate = value && typeof value === "object" ? value as Record<string, unknown> : {};
  const cleanList = (input: unknown) => Array.isArray(input)
    ? input.filter((item): item is string => typeof item === "string").map(item => cleanText(item).slice(0, 220)).filter(Boolean).slice(0, 12)
    : [];
  const deterministic = extractStructuredPageFacts(detailText);
  return {
    summary: typeof candidate.summary === "string" && cleanText(candidate.summary) ? cleanText(candidate.summary).slice(0, 700) : buildFallbackSummary(title, detailText),
    eligibility: typeof candidate.eligibility === "string" && cleanText(candidate.eligibility) ? cleanText(candidate.eligibility).slice(0, 1_500) : deterministic.eligibility,
    requirements: cleanList(candidate.requirements).length ? cleanList(candidate.requirements) : deterministic.requirements,
    awardValue: typeof candidate.awardValue === "string" && cleanText(candidate.awardValue) ? cleanText(candidate.awardValue).slice(0, 160) : deterministic.awardValue,
    deadlineAt: deterministic.deadlineAt,
  };
}

async function summarizeDetailPage(title: string, type: OpportunityRow["type"], detailText: string) {
  const fallback = normalizeExtractedFacts(null, title, detailText);
  const jobSummary = `This listing is for ${cleanText(title)}. ${fallback.summary}`.slice(0, 700);
  if (type === "job") return { ...fallback, summary: jobSummary };
  if (type === "conference") return fallback;
  if (detailText.length < 180) return fallback;
  try {
    const response = await invokeLLM({
      model: "gpt-5-mini",
      messages: [
        { role: "system", content: "Extract only factual opportunity details from the supplied public page text. Never infer missing facts. The summary must be concise, neutral, and at most 90 words. Use empty strings or arrays when the page does not state a fact." },
        { role: "user", content: JSON.stringify({ title, type, detailText: detailText.slice(0, DETAIL_PAGE_MAX_CHARS) }) },
      ],
      response_format: { type: "json_schema", json_schema: { name: "opportunity_detail_facts", strict: true, schema: { type: "object", properties: { summary: { type: "string" }, eligibility: { type: "string" }, requirements: { type: "array", items: { type: "string" } }, awardValue: { type: "string" } }, required: ["summary", "eligibility", "requirements", "awardValue"], additionalProperties: false } } },
      maxTokens: 650,
    });
    const content = response.choices[0]?.message?.content;
    const extracted = normalizeExtractedFacts(JSON.parse(typeof content === "string" ? content : "{}"), title, detailText);
    return extracted;
  } catch (error) {
    console.warn("[Enrichment] Structured summary unavailable; using deterministic detail summary", error);
    return fallback;
  }
}

async function enrichOpportunity(opportunity: OpportunityRow) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DETAIL_PAGE_TIMEOUT_MS);
  try {
    const response = await safeFetch(opportunity.url, { headers: { "user-agent": "OpportunityAtlas/1.0 (+detail-enrichment)" }, signal: controller.signal });
    const contentType = response.headers.get("content-type") ?? "";
    const body = (await response.text()).slice(0, DETAIL_PAGE_MAX_CHARS);
    if (isAccessRestrictedPage(response.status, body)) {
      await db.update(opportunities).set({ enrichmentStatus: "access_restricted", destinationStatus: "access_restricted", enrichmentError: `Detail page restricted (${response.status})`, updatedAt: new Date() }).where(eq(opportunities.id, opportunity.id));
      return null;
    }
    if (!response.ok || !contentType.includes("text/html")) throw new Error(`Detail page returned ${response.status || "an unsupported content type"}`);
    const detailText = extractVisiblePageText(body);
    if (detailText.length < 80) throw new Error("Detail page did not contain enough public text to enrich");
    const applicationUrl = await resolveVerifiedApplicationUrl(body, opportunity.url);
    const facts = await summarizeDetailPage(opportunity.title, opportunity.type, detailText);
    await db.update(opportunities).set({
      description: facts.summary,
      summary: facts.summary,
      eligibility: facts.eligibility || opportunity.eligibility,
      requirements: facts.requirements.length ? facts.requirements : opportunity.requirements,
      awardValue: facts.awardValue || opportunity.awardValue,
      deadlineAt: facts.deadlineAt ?? opportunity.deadlineAt,
      applicationUrl,
      enrichmentStatus: "enriched",
      destinationStatus: applicationUrl ? "direct" : "source_page",
      enrichedAt: new Date(),
      enrichmentError: null,
      updatedAt: new Date(),
    }).where(eq(opportunities.id, opportunity.id));
    return (await db.select().from(opportunities).where(eq(opportunities.id, opportunity.id)).limit(1))[0] ?? null;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown detail-enrichment failure";
    await db.update(opportunities).set({ enrichmentStatus: "failed", destinationStatus: "failed", enrichmentError: message.slice(0, 2_000), updatedAt: new Date() }).where(eq(opportunities.id, opportunity.id));
    return null;
  } finally { clearTimeout(timeout); }
}

async function enrichPendingOpportunities(sourceId?: number) {
  const db = await getDb();
  if (!db) return { enriched: [] as OpportunityRow[], attempted: 0 };
  const conditions = [or(eq(opportunities.enrichmentStatus, "pending"), eq(opportunities.enrichmentStatus, "failed")), eq(opportunities.status, "active")];
  if (sourceId) conditions.push(eq(opportunities.sourceId, sourceId));
  const pending = await db.select().from(opportunities).where(and(...conditions)).orderBy(asc(opportunities.fetchedAt)).limit(MAX_ENRICHMENTS_PER_REFRESH);
  const enriched: OpportunityRow[] = [];
  for (const opportunity of pending) {
    const result = await enrichOpportunity(opportunity);
    if (result) enriched.push(result);
  }
  return { enriched, attempted: pending.length };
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

export function fallbackSuitability(profile: ProfileRow, opportunity: OpportunityRow) {
  const profileTerms = keywordSet([...(profile.skills ?? []), ...(profile.domains ?? []), profile.careerStage ?? "", profile.educationLevel ?? ""]);
  const opportunityTerms = keywordSet([opportunity.title, opportunity.summary ?? "", opportunity.description ?? "", opportunity.eligibility ?? "", opportunity.awardValue ?? "", ...(opportunity.requirements ?? [])]);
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

/**
 * AI match scoring costs one model call per member per opportunity, which grows fast once
 * many people sign up. Each refresh gets a budget (AI_SCORES_PER_REFRESH, default 40); past
 * it, the deterministic keyword score is used. Set it to 0 to never use AI for scoring.
 */
let aiScoreBudget = 0;
export function resetAiScoreBudget() {
  const configured = Number.parseInt(process.env.AI_SCORES_PER_REFRESH ?? "", 10);
  aiScoreBudget = Number.isFinite(configured) && configured >= 0 ? configured : 40;
}
resetAiScoreBudget();

async function scoreOpportunity(profile: ProfileRow, opportunity: OpportunityRow, documentRows: (typeof documents.$inferSelect)[]) {
  const fallback = fallbackSuitability(profile, opportunity);
  let suitability = fallback.value;
  let matchedSignals = fallback.matched.slice(0, 8);
  let missingRequirements = (opportunity.requirements ?? []).slice(0, 8);
  let explanation = "A preliminary score based on the structured profile and the opportunity requirements.";
  const useAi = isLlmConfigured() && aiScoreBudget > 0;
  if (useAi) aiScoreBudget -= 1;
  if (useAi) try {
    const response = await invokeLLM({
      model: "gpt-5-mini",
      messages: [
        { role: "system", content: "Evaluate career fit only from the supplied facts. Do not infer protected characteristics or facts not present. Use conservative, concise explanations." },
        { role: "user", content: JSON.stringify({ profile: { skills: profile.skills ?? [], domains: profile.domains ?? [], careerStage: profile.careerStage, educationLevel: profile.educationLevel, languages: profile.languages ?? [], locations: profile.locations ?? [] }, opportunity: { title: opportunity.title, type: opportunity.type, summary: opportunity.summary, description: opportunity.description, eligibility: opportunity.eligibility, requirements: opportunity.requirements ?? [], awardValue: opportunity.awardValue, deadlineAt: opportunity.deadlineAt, location: opportunity.location } }) },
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
  const values = { sourceId: source.id, ownerId, canonicalKey, title: item.title.slice(0, 500), type: guessType(source, item), organization: item.organization?.slice(0, 320) ?? null, location: item.location?.slice(0, 320) ?? null, url: item.url, applicationUrl: item.applicationUrl ?? null, description: item.description ?? null, requirements: item.requirements ?? [], enrichmentStatus: "pending" as const, destinationStatus: "pending" as const, deadlineAt: item.deadlineAt ?? null, eventAt: item.eventAt ?? null, postedAt: item.postedAt ?? null, fetchedAt: new Date(), lastSeenAt: new Date(), status: "active" as const };
  await db.insert(opportunities).values(values).onDuplicateKeyUpdate({ set: { ...values, updatedAt: new Date() } });
  return (await db.select().from(opportunities).where(eq(opportunities.canonicalKey, canonicalKey)).limit(1))[0];
}

async function scoreForAllProfiles(opportunity: OpportunityRow) {
  const db = await getDb();
  if (!db) return 0;
  // Every member gets a score (the original capped this at 40 profiles).
  const allProfiles = opportunity.ownerId ? await db.select().from(profiles).where(eq(profiles.userId, opportunity.ownerId)).limit(1) : await db.select().from(profiles).limit(5_000);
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

export async function runOpportunityEnrichment(sourceId?: number, options?: { rescore?: boolean }) {
  const enriched = await enrichPendingOpportunities(sourceId);
  if (options?.rescore === false) return { attempted: enriched.attempted, enriched: enriched.enriched.length, scores: 0 };
  let scores = 0;
  for (const opportunity of enriched.enriched) scores += await scoreForAllProfiles(opportunity);
  return { attempted: enriched.attempted, enriched: enriched.enriched.length, scores };
}

export async function runSourceCollection(sourceId?: number) {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  if (!sourceId) await ensureBuiltInSources();
  resetAiScoreBudget();
  const activeSources = await db.select().from(sources).where(sourceId ? eq(sources.id, sourceId) : or(eq(sources.status, "active"), eq(sources.status, "error"))).orderBy(asc(sources.lastRunAt), asc(sources.updatedAt)).limit(sourceId ? 1 : MAX_SOURCES_PER_REFRESH);
  const summary = { sources: activeSources.length, opportunities: 0, enrichments: 0, scores: 0, deadlineAlerts: 0, errors: [] as string[] };
  for (const source of activeSources) {
    try {
      const collected = await collectFromSource(source);
      for (const item of collected) {
        const opportunity = await upsertOpportunity(source, item);
        if (opportunity) { summary.opportunities += 1; summary.scores += await scoreForAllProfiles(opportunity); }
      }
      const qualityScore = sourceQuality(source, collected);
      // A shared community source that looks healthy waits for an admin's approval before
      // everyone sees it (auto-publishing would let any member push content to all members).
      const readyForReview = source.shareRequested && !source.isPublic && source.reviewStatus !== "rejected" && qualityScore >= 60 && collected.length >= 3;
      await db.update(sources).set({ lastRunAt: new Date(), lastError: null, status: "active", qualityScore, isPublic: source.isPublic, reviewStatus: readyForReview ? "pending_review" : source.reviewStatus, approvedAt: source.approvedAt, updatedAt: new Date() }).where(eq(sources.id, source.id));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown collection error";
      summary.errors.push(`${source.name}: ${message}`);
      await db.update(sources).set({ lastRunAt: new Date(), lastError: message.slice(0, 2_000), status: "error", updatedAt: new Date() }).where(eq(sources.id, source.id));
    }
  }
  const enrichment = await runOpportunityEnrichment(sourceId);
  summary.enrichments = enrichment.attempted;
  summary.scores += enrichment.scores;
  summary.deadlineAlerts = await createDeadlineNotifications();
  return summary;
}
