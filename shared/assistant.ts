/**
 * Pure helpers behind the application assistant: splitting pasted questions, reusing saved answers,
 * reading replies, and working out what to do next. No I/O here, so it is easy to test.
 */

// ---------- Questions and the answer bank ----------

const STOP_WORDS = new Set(
  "a an and are as at be by can do does for from have how i in is it me of on or our please the this to us we what when where which who why will with you your yourself".split(" ")
);

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(word => word.length > 1 && !STOP_WORDS.has(word))
    .map(word => word.replace(/(ing|ed|es|s)$/, ""));
}

/** Overlap between two questions, 0 to 1 (Dice coefficient on content words). */
export function questionSimilarity(a: string, b: string): number {
  const left = new Set(tokens(a));
  const right = new Set(tokens(b));
  if (!left.size || !right.size) return 0;
  let shared = 0;
  left.forEach(word => {
    if (right.has(word)) shared += 1;
  });
  return (2 * shared) / (left.size + right.size);
}

export type BankEntry = { id: number; question: string; answer: string; tags?: string[] | null };

/** The saved answer whose question is closest to this one, if it is close enough to reuse. */
export function bestBankMatch<T extends BankEntry>(question: string, bank: T[], threshold = 0.45): { entry: T; score: number } | null {
  let best: { entry: T; score: number } | null = null;
  for (const entry of bank) {
    const tagBoost = (entry.tags ?? []).some(tag => question.toLowerCase().includes(tag.toLowerCase())) ? 0.1 : 0;
    const score = Math.min(1, questionSimilarity(question, entry.question) + tagBoost);
    if (!best || score > best.score) best = { entry, score };
  }
  return best && best.score >= threshold ? best : null;
}

/** Reads "(max 300 words)", "in 250 words or less", "500-word limit" and similar. */
export function wordLimitFrom(question: string): number | null {
  const match =
    question.match(/(?:max(?:imum)?|up to|no more than|not exceed(?:ing)?|within|in|limit(?:ed)? to)\s*(?:of\s*)?(\d{2,4})\s*words?/i) ??
    question.match(/(\d{2,4})[\s-]*words?\s*(?:max(?:imum)?|limit|or less|or fewer)/i);
  if (!match) return null;
  const value = Number(match[1]);
  return value >= 20 && value <= 5000 ? value : null;
}

/**
 * Splits pasted or extracted application text into separate questions.
 * Takes numbered or bulleted items, lines ending in "?", and "Describe/Explain/Tell us…" prompts.
 */
export function splitQuestions(text: string, max = 40): string[] {
  const lines = text
    .replace(/\r/g, "")
    .split("\n")
    .map(line => line.trim())
    .filter(Boolean);
  const questions: string[] = [];
  const prompt = /^(describe|explain|tell us|tell me|why|what|how|please (describe|explain|provide|share|tell)|discuss|outline|list|give|share|provide|in (\d+|no more than))/i;
  for (const raw of lines) {
    const line = raw.replace(/^(\(?\d{1,2}[.)]|[-*•]|q\d+[.:)]?)\s*/i, "").trim();
    if (line.length < 8 || line.length > 1000) continue;
    const numbered = line !== raw;
    if (line.endsWith("?") || prompt.test(line) || (numbered && line.split(" ").length >= 4)) {
      if (!questions.some(existing => existing.toLowerCase() === line.toLowerCase())) questions.push(line);
    }
    if (questions.length >= max) break;
  }
  return questions;
}

export function countWords(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

/** Questions most applications ask, used to start an empty answer bank. */
export const STARTER_QUESTIONS: Array<{ question: string; tags: string[] }> = [
  { question: "Tell us about yourself.", tags: ["bio", "introduction"] },
  { question: "Why are you interested in this programme or role?", tags: ["motivation", "why"] },
  { question: "What are your career goals for the next five years?", tags: ["goals", "career"] },
  { question: "Describe a project you are proud of and your role in it.", tags: ["project", "achievement"] },
  { question: "Describe a challenge you faced and how you overcame it.", tags: ["challenge", "resilience"] },
  { question: "What are your main technical skills?", tags: ["skills"] },
  { question: "Describe your research interests and experience.", tags: ["research"] },
  { question: "Describe a time you led a team.", tags: ["leadership", "team"] },
  { question: "How will this opportunity help your community or country?", tags: ["impact", "community"] },
  { question: "What are your strengths and weaknesses?", tags: ["strengths", "weaknesses"] },
];

// ---------- Replies ----------

export type ReplyKind = "acknowledged" | "request" | "interview" | "offer" | "rejected" | "other";

/** Reads a reply's subject and preview and says what kind of reply it is. Rejection wins over softer words. */
export function classifyReply(subject: string, snippet: string): ReplyKind {
  const text = `${subject} ${snippet}`.toLowerCase();
  if (/unfortunately|regret to inform|not (been )?(selected|successful)|unsuccessful|will not be (moving|progressing)|decided not to|other candidates|declined|not able to offer/.test(text)) return "rejected";
  if (/congratulations|pleased to (offer|inform you that you)|offer (letter|of)|you have been (selected|accepted|admitted|awarded)|admission (letter|offer)|accepted for (publication|presentation)|paper (has been )?accepted/.test(text)) return "offer";
  if (/interview|assessment centre|assessment center|schedule (a|your) (call|chat|meeting)|availability for a call|technical (test|assessment)|coding (test|challenge)|aptitude test/.test(text)) return "interview";
  if (/please (send|provide|submit|upload|complete|confirm)|we need|missing|additional (information|documents)|kindly (send|provide|submit|complete)|action required|revis(e|ion)s? (required|requested)|reviewer comments/.test(text)) return "request";
  if (/received your application|thank you for (applying|your application|your submission|your interest)|application (has been )?(received|submitted)|submission (has been )?received|we have received|acknowledg/.test(text)) return "acknowledged";
  return "other";
}

export type MatchableApplication = {
  applicationId: number;
  title: string;
  organization: string | null;
  contactEmail: string | null;
  portalUrl: string | null;
};

const GENERIC_MAIL_DOMAINS = new Set(["gmail.com", "googlemail.com", "yahoo.com", "outlook.com", "hotmail.com", "icloud.com", "proton.me", "protonmail.com", "live.com", "aol.com", "mail.com", "ymail.com"]);

export function emailDomain(address: string | null | undefined): string | null {
  const match = address?.toLowerCase().match(/@([a-z0-9.-]+\.[a-z]{2,})>?\s*$/);
  return match ? match[1] : null;
}

function registrable(domain: string): string {
  const parts = domain.split(".");
  // Keeps three labels for country-code second levels like ac.uk, edu.ng, com.ng.
  if (parts.length >= 3 && /^(ac|co|com|edu|gov|org|net)$/.test(parts[parts.length - 2]) && parts[parts.length - 1].length === 2) return parts.slice(-3).join(".");
  return parts.slice(-2).join(".");
}

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Which application an email is about, with a confidence from 0 to 1.
 * Exact contact address beats sender domain, which beats organisation or title words in the subject.
 */
export function matchMailToApplication(
  mail: { from: string; subject: string; snippet: string },
  applications: MatchableApplication[]
): { applicationId: number; confidence: number } | null {
  const from = mail.from.toLowerCase();
  const fromAddress = from.match(/<([^>]+)>/)?.[1] ?? from.trim();
  const fromDomain = emailDomain(fromAddress);
  const haystack = `${mail.subject} ${mail.snippet}`.toLowerCase();
  let best: { applicationId: number; confidence: number } | null = null;
  for (const app of applications) {
    let confidence = 0;
    if (app.contactEmail && fromAddress === app.contactEmail.toLowerCase()) confidence = 1;
    const contactDomain = emailDomain(app.contactEmail);
    const portalHost = hostOf(app.portalUrl);
    if (!confidence && fromDomain && !GENERIC_MAIL_DOMAINS.has(fromDomain)) {
      const sender = registrable(fromDomain);
      if ((contactDomain && registrable(contactDomain) === sender) || (portalHost && registrable(portalHost) === sender)) confidence = 0.85;
    }
    const orgWords = tokens(app.organization ?? "").filter(word => word.length > 3);
    if (orgWords.length && orgWords.every(word => haystack.includes(word))) confidence = Math.max(confidence, 0.7);
    else if (orgWords.length && fromDomain && orgWords.some(word => fromDomain.includes(word))) confidence = Math.max(confidence, 0.65);
    const titleWords = tokens(app.title).filter(word => word.length > 3);
    if (titleWords.length >= 2) {
      const hits = titleWords.filter(word => haystack.includes(word)).length;
      if (hits / titleWords.length >= 0.6) confidence = Math.max(confidence, 0.6);
    }
    if (confidence && (!best || confidence > best.confidence)) best = { applicationId: app.applicationId, confidence };
  }
  return best && best.confidence >= 0.6 ? best : null;
}

/** How a reply moves the application along the board. Returns null to leave the stage as it is. */
export function stageAfterReply(current: string, reply: ReplyKind): string | null {
  const order = ["new", "shortlisted", "preparing", "applied", "under_review", "interview", "won", "rejected"];
  const target = reply === "rejected" ? "rejected" : reply === "offer" ? "won" : reply === "interview" ? "interview" : reply === "acknowledged" ? "under_review" : null;
  if (!target || current === "won" || current === "rejected") return null;
  if (target === "rejected" || target === "won") return target;
  return order.indexOf(target) > order.indexOf(current) ? target : null;
}

// ---------- Next actions ----------

export type AssistantApplication = {
  applicationId: number;
  opportunityId: number;
  title: string;
  organization: string | null;
  type: string;
  stage: string;
  deadlineAt: Date | null;
  appliedAt: Date | null;
  replyStatus: string;
  lastReplyAt: Date | null;
  lastReplySummary: string | null;
  followUpCount: number;
  lastFollowUpAt: Date | null;
  requiredDocuments: string[];
  missingDocuments: string[];
  questionCount: number;
  unansweredCount: number;
  contactEmail: string | null;
  portalUrl: string | null;
};

export type ActionKind = "reply_needed" | "deadline" | "missing_documents" | "answer_questions" | "submit" | "follow_up" | "interview_prep" | "mark_applied" | "waiting";

export type AssistantAction = {
  kind: ActionKind;
  applicationId: number;
  title: string;
  detail: string;
  priority: number; // higher comes first
  dueAt: Date | null;
  group: "do_now" | "ready" | "waiting";
};

const DAY = 86_400_000;
/** Days after applying, or after the last follow-up, before a polite follow-up is suggested. */
export const FOLLOW_UP_AFTER_DAYS: Record<string, number> = { job: 10, internship: 10, phd: 21, scholarship: 28, fellowship: 28, grant: 30, paper: 45, conference: 21, seminar: 7 };
export const MAX_FOLLOW_UPS = 2;

function daysBetween(later: Date, earlier: Date) {
  return Math.floor((later.getTime() - earlier.getTime()) / DAY);
}

function dayLabel(days: number) {
  if (days < 0) return `${-days} day${days === -1 ? "" : "s"} ago`;
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

/** Works out the next step for each application: what to do now, what is ready, and what is waiting on someone else. */
export function computeNextActions(apps: AssistantApplication[], now = new Date()): AssistantAction[] {
  const actions: AssistantAction[] = [];
  for (const app of apps) {
    const name = app.organization ? `${app.title} (${app.organization})` : app.title;
    const base = { applicationId: app.applicationId };
    if (app.stage === "won" || app.stage === "rejected") continue;

    if (app.replyStatus === "request" || (app.replyStatus === "interview" && app.stage !== "interview")) {
      actions.push({ ...base, kind: "reply_needed", group: "do_now", priority: 100, dueAt: app.lastReplyAt, title: `Answer ${name}`, detail: app.lastReplySummary ? `They wrote: ${app.lastReplySummary}` : "They replied and asked for something." });
      continue;
    }
    if (app.stage === "interview") {
      actions.push({ ...base, kind: "interview_prep", group: "do_now", priority: 90, dueAt: null, title: `Prepare for the ${name} interview`, detail: "Review the role, your answers and questions to ask them." });
      continue;
    }

    const beforeApplying = ["new", "shortlisted", "preparing"].includes(app.stage);
    if (beforeApplying) {
      const daysLeft = app.deadlineAt ? Math.ceil((app.deadlineAt.getTime() - now.getTime()) / DAY) : null;
      if (daysLeft !== null && daysLeft < 0) continue; // deadline passed: nothing to do unless they move it
      const urgent = daysLeft !== null && daysLeft <= 7;
      if (app.missingDocuments.length) {
        actions.push({ ...base, kind: "missing_documents", group: "do_now", priority: urgent ? 85 : 60, dueAt: app.deadlineAt, title: `Upload ${app.missingDocuments.join(", ")} for ${name}`, detail: daysLeft !== null ? `Due ${dayLabel(daysLeft)}.` : "No deadline recorded." });
      }
      if (app.unansweredCount) {
        actions.push({ ...base, kind: "answer_questions", group: "do_now", priority: urgent ? 84 : 58, dueAt: app.deadlineAt, title: `Fill ${app.unansweredCount} answer${app.unansweredCount === 1 ? "" : "s"} for ${name}`, detail: "Use Auto-fill to draft them from your answer bank." });
      }
      if (!app.missingDocuments.length && !app.unansweredCount && (app.questionCount > 0 || app.requiredDocuments.length > 0 || app.stage === "preparing")) {
        actions.push({ ...base, kind: "submit", group: "ready", priority: urgent ? 88 : 50, dueAt: app.deadlineAt, title: `Submit ${name}`, detail: `Everything is ready${daysLeft !== null ? `; due ${dayLabel(daysLeft)}` : ""}. Mark it applied once you submit.` });
      } else if (urgent && !app.missingDocuments.length && !app.unansweredCount) {
        actions.push({ ...base, kind: "deadline", group: "do_now", priority: 80, dueAt: app.deadlineAt, title: `${name} closes ${dayLabel(daysLeft!)}`, detail: "Add the questions and documents it asks for, or submit it." });
      }
      continue;
    }

    if (app.stage === "applied" || app.stage === "under_review") {
      if (!app.appliedAt) {
        actions.push({ ...base, kind: "mark_applied", group: "ready", priority: 20, dueAt: null, title: `Add the date you applied to ${name}`, detail: "Follow-up timing starts from that date." });
        continue;
      }
      const waitDays = FOLLOW_UP_AFTER_DAYS[app.type] ?? 14;
      const since = app.lastReplyAt && app.lastReplyAt > (app.lastFollowUpAt ?? app.appliedAt) ? app.lastReplyAt : (app.lastFollowUpAt ?? app.appliedAt);
      const quietDays = daysBetween(now, since);
      const replied = app.replyStatus !== "none";
      if (quietDays >= waitDays && app.followUpCount < MAX_FOLLOW_UPS) {
        actions.push({ ...base, kind: "follow_up", group: "do_now", priority: 70, dueAt: null, title: `Follow up with ${name}`, detail: `${replied ? "Last news" : "Applied"} ${quietDays} days ago with nothing since. A short, polite note is fine now.` });
      } else {
        const next = app.followUpCount >= MAX_FOLLOW_UPS ? "No more follow-ups suggested." : `Follow-up suggested in ${waitDays - quietDays} days if nothing comes.`;
        actions.push({ ...base, kind: "waiting", group: "waiting", priority: 10, dueAt: null, title: `Waiting on ${name}`, detail: `${replied && app.lastReplySummary ? `Last reply: ${app.lastReplySummary}. ` : ""}${next}` });
      }
    }
  }
  return actions.sort((a, b) => b.priority - a.priority || (a.dueAt?.getTime() ?? Infinity) - (b.dueAt?.getTime() ?? Infinity));
}
