import { createHash } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, like, or, sql } from "drizzle-orm";
import {
  answerBank,
  applicationQuestions,
  applications,
  documents,
  letterDrafts,
  mailConnections,
  mailEvents,
  notifications,
  opportunities,
  profiles,
  type ApplicationStage,
  type OpportunityType,
} from "../drizzle/schema";
import { getDb } from "./db";
import { invokeLLM, isLlmConfigured } from "./_core/llm";
import { ensurePersonalSource, safeUrl } from "./trackerImport";
import {
  STARTER_QUESTIONS,
  bestBankMatch,
  computeNextActions,
  countWords,
  wordLimitFrom,
  type AssistantApplication,
} from "@shared/assistant";
import { asStringArray, isRequirementReady } from "@shared/documents";

async function requireDb() {
  const db = await getDb();
  if (!db) throw new Error("Database unavailable");
  return db;
}

// ---------- Answer bank ----------

export async function listBank(userId: number) {
  const db = await requireDb();
  const rows = await db.select().from(answerBank).where(eq(answerBank.userId, userId)).orderBy(desc(answerBank.timesUsed), asc(answerBank.question));
  return rows.map(row => ({ ...row, tags: asStringArray(row.tags) }));
}

export async function saveBankEntry(userId: number, values: { id?: number; question: string; answer: string; tags?: string[] }) {
  const db = await requireDb();
  if (values.id) {
    await db
      .update(answerBank)
      .set({ question: values.question, answer: values.answer, tags: values.tags ?? [] })
      .where(and(eq(answerBank.id, values.id), eq(answerBank.userId, userId)));
    return (await db.select().from(answerBank).where(and(eq(answerBank.id, values.id), eq(answerBank.userId, userId))).limit(1))[0];
  }
  const count = (await db.select({ n: sql<number>`count(*)` }).from(answerBank).where(eq(answerBank.userId, userId)))[0]?.n ?? 0;
  if (Number(count) >= 300) throw new Error("Your answer bank is full (300 answers). Delete some first.");
  const result = await db.insert(answerBank).values({ userId, question: values.question, answer: values.answer, tags: values.tags ?? [] });
  const id = Number((result as unknown as [{ insertId: number }])[0]?.insertId);
  return (await db.select().from(answerBank).where(and(eq(answerBank.id, id), eq(answerBank.userId, userId))).limit(1))[0];
}

export async function deleteBankEntry(userId: number, id: number) {
  const db = await requireDb();
  await db.delete(answerBank).where(and(eq(answerBank.id, id), eq(answerBank.userId, userId)));
  return { ok: true };
}

/** Adds the common questions that aren't in the bank yet, with empty answers to fill in. */
export async function addStarterQuestions(userId: number) {
  const db = await requireDb();
  const existing = await listBank(userId);
  const missing = STARTER_QUESTIONS.filter(item => !existing.some(entry => entry.question.toLowerCase() === item.question.toLowerCase()));
  if (missing.length) await db.insert(answerBank).values(missing.map(item => ({ userId, question: item.question, answer: "", tags: item.tags })));
  return { added: missing.length };
}

// ---------- Applications entered by hand and their details ----------

export type ManualApplicationInput = {
  title: string;
  organization?: string | null;
  type: OpportunityType;
  url?: string | null;
  contactEmail?: string | null;
  deadline?: Date | null;
  stage: ApplicationStage;
  notes?: string | null;
};

export async function createManualApplication(userId: number, input: ManualApplicationInput) {
  const db = await requireDb();
  const source = await ensurePersonalSource(userId);
  const link = safeUrl(input.url ?? null);
  const canonicalKey = createHash("sha256").update(`manual|${userId}|${Date.now()}|${input.title.toLowerCase()}`).digest("hex");
  await db.insert(opportunities).values({
    sourceId: source.id,
    ownerId: userId,
    canonicalKey,
    title: input.title.slice(0, 500),
    type: input.type,
    organization: input.organization?.slice(0, 320) || null,
    url: link ?? "manual://entry",
    applicationUrl: link,
    description: input.notes?.slice(0, 4000) || null,
    deadlineAt: input.deadline ?? null,
    enrichmentStatus: "enriched",
    destinationStatus: link ? "direct" : "source_page",
    status: "active",
  });
  const opportunity = (await db.select().from(opportunities).where(eq(opportunities.canonicalKey, canonicalKey)).limit(1))[0]!;
  const appliedAt = ["applied", "under_review", "interview"].includes(input.stage) ? new Date() : null;
  await db.insert(applications).values({
    userId,
    opportunityId: opportunity.id,
    stage: input.stage,
    deadlineAt: input.deadline ?? null,
    notes: input.notes ?? null,
    portalUrl: link,
    contactEmail: input.contactEmail?.trim().toLowerCase() || null,
    appliedAt,
  });
  return (await db.select().from(applications).where(and(eq(applications.userId, userId), eq(applications.opportunityId, opportunity.id))).limit(1))[0]!;
}

export type ApplicationDetailsInput = {
  stage?: ApplicationStage;
  deadlineAt?: Date | null;
  appliedAt?: Date | null;
  portalUrl?: string | null;
  contactEmail?: string | null;
  notes?: string | null;
  requiredDocuments?: string[];
  replyStatus?: "none" | "acknowledged" | "request" | "interview" | "offer" | "rejected" | "other";
};

export async function updateApplicationDetails(userId: number, applicationId: number, input: ApplicationDetailsInput) {
  const db = await requireDb();
  const current = (await db.select().from(applications).where(and(eq(applications.id, applicationId), eq(applications.userId, userId))).limit(1))[0];
  if (!current) return null;
  const values: Partial<typeof applications.$inferInsert> = {};
  if (input.stage !== undefined) values.stage = input.stage;
  if (input.deadlineAt !== undefined) values.deadlineAt = input.deadlineAt;
  if (input.appliedAt !== undefined) values.appliedAt = input.appliedAt;
  if (input.portalUrl !== undefined) values.portalUrl = safeUrl(input.portalUrl);
  if (input.contactEmail !== undefined) values.contactEmail = input.contactEmail?.trim().toLowerCase() || null;
  if (input.notes !== undefined) values.notes = input.notes;
  if (input.requiredDocuments !== undefined) values.requiredDocuments = input.requiredDocuments;
  if (input.replyStatus !== undefined) values.replyStatus = input.replyStatus;
  // Moving to "applied" starts the follow-up clock.
  if (input.stage && ["applied", "under_review", "interview"].includes(input.stage) && !current.appliedAt && input.appliedAt === undefined) values.appliedAt = new Date();
  if (Object.keys(values).length) await db.update(applications).set(values).where(eq(applications.id, applicationId));
  return (await db.select().from(applications).where(eq(applications.id, applicationId)).limit(1))[0];
}

export async function getApplicationDetail(userId: number, applicationId: number) {
  const db = await requireDb();
  const row = (
    await db
      .select({ application: applications, opportunity: opportunities })
      .from(applications)
      .innerJoin(opportunities, eq(applications.opportunityId, opportunities.id))
      .where(and(eq(applications.id, applicationId), eq(applications.userId, userId)))
      .limit(1)
  )[0];
  if (!row) return null;
  const [questions, replies, drafts, vault] = await Promise.all([
    db.select().from(applicationQuestions).where(and(eq(applicationQuestions.applicationId, applicationId), eq(applicationQuestions.userId, userId))).orderBy(asc(applicationQuestions.position), asc(applicationQuestions.id)),
    db.select().from(mailEvents).where(and(eq(mailEvents.applicationId, applicationId), eq(mailEvents.userId, userId))).orderBy(desc(mailEvents.receivedAt)).limit(50),
    db.select().from(letterDrafts).where(and(eq(letterDrafts.userId, userId), or(eq(letterDrafts.applicationId, applicationId), eq(letterDrafts.opportunityId, row.opportunity.id)))).orderBy(desc(letterDrafts.updatedAt)).limit(20),
    db.select({ id: documents.id, type: documents.type, tags: documents.tags, filename: documents.filename, fileUrl: documents.fileUrl }).from(documents).where(eq(documents.userId, userId)),
  ]);
  const vaultDocs = vault.map(document => ({ ...document, tags: asStringArray(document.tags) }));
  const requirements = asStringArray(row.application.requiredDocuments).map(requirement => ({
    requirement,
    ready: isRequirementReady(requirement, vaultDocs),
    document: vaultDocs.find(document => isRequirementReady(requirement, [document])) ?? null,
  }));
  return { application: { ...row.application, requiredDocuments: asStringArray(row.application.requiredDocuments) }, opportunity: row.opportunity, questions, replies, drafts, requirements };
}

// ---------- Questions and answers for one application ----------

async function ownApplication(userId: number, applicationId: number) {
  const db = await requireDb();
  return (await db.select().from(applications).where(and(eq(applications.id, applicationId), eq(applications.userId, userId))).limit(1))[0];
}

export async function addQuestions(userId: number, applicationId: number, questions: string[]) {
  const db = await requireDb();
  if (!(await ownApplication(userId, applicationId))) return null;
  const existing = await db.select().from(applicationQuestions).where(and(eq(applicationQuestions.applicationId, applicationId), eq(applicationQuestions.userId, userId)));
  if (existing.length + questions.length > 60) throw new Error("An application can hold up to 60 questions.");
  const fresh = questions.map(question => question.trim()).filter(question => question && !existing.some(item => item.question.toLowerCase() === question.toLowerCase()));
  if (fresh.length) {
    await db.insert(applicationQuestions).values(
      fresh.map((question, index) => ({ userId, applicationId, position: existing.length + index, question: question.slice(0, 1000), wordLimit: wordLimitFrom(question) }))
    );
  }
  return { added: fresh.length };
}

export async function updateQuestion(userId: number, questionId: number, values: { answer?: string | null; question?: string; wordLimit?: number | null }) {
  const db = await requireDb();
  const set: Partial<typeof applicationQuestions.$inferInsert> = {};
  if (values.question !== undefined) set.question = values.question;
  if (values.wordLimit !== undefined) set.wordLimit = values.wordLimit;
  if (values.answer !== undefined) {
    set.answer = values.answer;
    set.answerSource = values.answer ? "edited" : "empty";
  }
  await db.update(applicationQuestions).set(set).where(and(eq(applicationQuestions.id, questionId), eq(applicationQuestions.userId, userId)));
  return { ok: true };
}

export async function deleteQuestion(userId: number, questionId: number) {
  const db = await requireDb();
  await db.delete(applicationQuestions).where(and(eq(applicationQuestions.id, questionId), eq(applicationQuestions.userId, userId)));
  return { ok: true };
}

export async function saveQuestionToBank(userId: number, questionId: number) {
  const db = await requireDb();
  const question = (await db.select().from(applicationQuestions).where(and(eq(applicationQuestions.id, questionId), eq(applicationQuestions.userId, userId))).limit(1))[0];
  if (!question?.answer) throw new Error("Write an answer before saving it to your bank.");
  const bank = await listBank(userId);
  const same = bank.find(entry => entry.question.toLowerCase() === question.question.toLowerCase());
  return saveBankEntry(userId, { id: same?.id, question: question.question.slice(0, 500), answer: question.answer, tags: same?.tags ?? [] });
}

function trimToWords(text: string, limit: number | null) {
  if (!limit) return text;
  const words = text.trim().split(/\s+/);
  return words.length <= limit ? text : `${words.slice(0, limit).join(" ")}…`;
}

/**
 * Fills empty answers: reuses the closest saved answer, and drafts the rest with AI when it's set up.
 * Never overwrites an answer the member already has.
 */
export async function autofillAnswers(userId: number, applicationId: number, options: { useAi: boolean }) {
  const db = await requireDb();
  const detail = await getApplicationDetail(userId, applicationId);
  if (!detail) return null;
  const bank = (await listBank(userId)).filter(entry => entry.answer.trim()).map(entry => ({ ...entry, tags: asStringArray(entry.tags) }));
  const profile = (await db.select().from(profiles).where(eq(profiles.userId, userId)).limit(1))[0];
  const aiAvailable = options.useAi && isLlmConfigured();
  let fromBank = 0;
  let fromAi = 0;
  let left = 0;
  for (const question of detail.questions) {
    if (question.answer?.trim()) continue;
    const match = bestBankMatch(question.question, bank);
    if (match && !aiAvailable) {
      await db.update(applicationQuestions).set({ answer: match.entry.answer, answerSource: "bank" }).where(eq(applicationQuestions.id, question.id));
      await db.update(answerBank).set({ timesUsed: sql`${answerBank.timesUsed} + 1` }).where(eq(answerBank.id, match.entry.id));
      fromBank += 1;
      continue;
    }
    if (aiAvailable && (match || profile?.cvText || bank.length)) {
      const limit = question.wordLimit ?? wordLimitFrom(question.question);
      try {
        const response = await invokeLLM({
          model: "gpt-5-mini",
          messages: [
            {
              role: "system",
              content:
                "You write answers for the applicant, in the first person, from the material given. Use only facts that appear in the material; never invent grades, awards, dates, people or results. Where a needed fact is missing, write [add …] as a placeholder. Fit the answer to this opportunity. Return only the answer text.",
            },
            {
              role: "user",
              content: JSON.stringify({
                question: question.question,
                wordLimit: limit,
                opportunity: { title: detail.opportunity.title, organization: detail.opportunity.organization, type: detail.opportunity.type, description: detail.opportunity.description?.slice(0, 3000) },
                closestSavedAnswer: match ? { question: match.entry.question, answer: match.entry.answer } : null,
                otherSavedAnswers: bank.slice(0, 8).map(entry => ({ question: entry.question, answer: entry.answer.slice(0, 1200) })),
                profile: profile ? { cv: profile.cvText?.slice(0, 6000), skills: profile.skills, careerStage: profile.careerStage, educationLevel: profile.educationLevel, voice: profile.voiceNotes } : null,
              }),
            },
          ],
          maxTokens: 1_200,
        });
        const content = response.choices[0]?.message?.content;
        const answer = typeof content === "string" ? trimToWords(content.trim(), limit) : "";
        if (answer) {
          await db.update(applicationQuestions).set({ answer, answerSource: "ai" }).where(eq(applicationQuestions.id, question.id));
          if (match) await db.update(answerBank).set({ timesUsed: sql`${answerBank.timesUsed} + 1` }).where(eq(answerBank.id, match.entry.id));
          fromAi += 1;
          continue;
        }
      } catch (error) {
        console.warn("[Autofill] AI answer failed", error instanceof Error ? error.message : error);
      }
    }
    if (match) {
      await db.update(applicationQuestions).set({ answer: match.entry.answer, answerSource: "bank" }).where(eq(applicationQuestions.id, question.id));
      fromBank += 1;
      continue;
    }
    left += 1;
  }
  return { fromBank, fromAi, left, aiAvailable };
}

// ---------- Assistant: next actions ----------

const ACTIVE_STAGES: ApplicationStage[] = ["new", "shortlisted", "preparing", "applied", "under_review", "interview"];

export async function assistantApplications(userId: number): Promise<AssistantApplication[]> {
  const db = await requireDb();
  const rows = await db
    .select({ application: applications, opportunity: opportunities })
    .from(applications)
    .innerJoin(opportunities, eq(applications.opportunityId, opportunities.id))
    .where(and(eq(applications.userId, userId), inArray(applications.stage, ACTIVE_STAGES)));
  if (!rows.length) return [];
  const vault = (await db.select({ type: documents.type, tags: documents.tags }).from(documents).where(eq(documents.userId, userId))).map(document => ({ ...document, tags: asStringArray(document.tags) }));
  const questionCounts = await db
    .select({
      applicationId: applicationQuestions.applicationId,
      total: sql<number>`count(*)`,
      unanswered: sql<number>`sum(case when ${applicationQuestions.answer} is null or ${applicationQuestions.answer} = '' then 1 else 0 end)`,
    })
    .from(applicationQuestions)
    .where(eq(applicationQuestions.userId, userId))
    .groupBy(applicationQuestions.applicationId);
  return rows.map(({ application, opportunity }) => {
    const counts = questionCounts.find(item => item.applicationId === application.id);
    const required = asStringArray(application.requiredDocuments);
    return {
      applicationId: application.id,
      opportunityId: opportunity.id,
      title: opportunity.title,
      organization: opportunity.organization,
      type: opportunity.type,
      stage: application.stage,
      deadlineAt: application.deadlineAt ?? opportunity.deadlineAt,
      appliedAt: application.appliedAt,
      replyStatus: application.replyStatus,
      lastReplyAt: application.lastReplyAt,
      lastReplySummary: application.lastReplySummary,
      followUpCount: application.followUpCount,
      lastFollowUpAt: application.lastFollowUpAt,
      requiredDocuments: required,
      missingDocuments: required.filter(requirement => !isRequirementReady(requirement, vault)),
      questionCount: Number(counts?.total ?? 0),
      unansweredCount: Number(counts?.unanswered ?? 0),
      contactEmail: application.contactEmail,
      portalUrl: application.portalUrl,
    };
  });
}

export async function assistantToday(userId: number) {
  const db = await requireDb();
  const actions = computeNextActions(await assistantApplications(userId));
  const connection = (await db.select({ email: mailConnections.email, status: mailConnections.status, lastSyncedAt: mailConnections.lastSyncedAt, lastError: mailConnections.lastError }).from(mailConnections).where(eq(mailConnections.userId, userId)).limit(1))[0] ?? null;
  const recentReplies = await db
    .select({ event: mailEvents, title: opportunities.title })
    .from(mailEvents)
    .innerJoin(applications, eq(mailEvents.applicationId, applications.id))
    .innerJoin(opportunities, eq(applications.opportunityId, opportunities.id))
    .where(and(eq(mailEvents.userId, userId), gte(mailEvents.receivedAt, new Date(Date.now() - 14 * 86_400_000))))
    .orderBy(desc(mailEvents.receivedAt))
    .limit(10);
  return { actions, connection, recentReplies };
}

// ---------- Follow-ups ----------

export function followUpTemplate(input: { title: string; organization: string | null; appliedAt: Date | null; name: string | null }) {
  const when = input.appliedAt ? input.appliedAt.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "[date you applied]";
  const org = input.organization || "your team";
  return [
    `Subject: Following up on my application: ${input.title}`,
    "",
    "Hello,",
    "",
    `I applied for ${input.title} at ${org} on ${when}, and I wanted to check whether there is any update on my application.`,
    "",
    "I remain very interested and would be glad to send anything else you need.",
    "",
    "Thank you for your time.",
    "",
    input.name || "[Your name]",
  ].join("\n");
}

export async function draftFollowUp(userId: number, applicationId: number, userName: string | null) {
  const db = await requireDb();
  const detail = await getApplicationDetail(userId, applicationId);
  if (!detail) return null;
  let content = followUpTemplate({ title: detail.opportunity.title, organization: detail.opportunity.organization, appliedAt: detail.application.appliedAt, name: userName });
  if (isLlmConfigured()) {
    try {
      const response = await invokeLLM({
        model: "gpt-5-mini",
        messages: [
          { role: "system", content: "Write a short, polite follow-up email from the applicant, 60 to 120 words, starting with a 'Subject:' line. Use only the facts given; don't invent names, dates or achievements. Return only the email." },
          {
            role: "user",
            content: JSON.stringify({
              opportunity: detail.opportunity.title,
              organization: detail.opportunity.organization,
              appliedOn: detail.application.appliedAt?.toISOString().slice(0, 10) ?? null,
              followUpsAlreadySent: detail.application.followUpCount,
              lastReply: detail.application.lastReplySummary,
              applicantName: userName,
            }),
          },
        ],
        maxTokens: 500,
      });
      const text = response.choices[0]?.message?.content;
      if (typeof text === "string" && text.trim()) content = text.trim();
    } catch (error) {
      console.warn("[Follow-up] AI draft failed, using the template", error instanceof Error ? error.message : error);
    }
  }
  await db.insert(letterDrafts).values({ userId, opportunityId: detail.opportunity.id, applicationId, type: "follow-up emails", title: `Follow-up: ${detail.opportunity.title}`.slice(0, 300), content });
  return { content, to: detail.application.contactEmail };
}

export async function recordFollowUpSent(userId: number, applicationId: number) {
  const db = await requireDb();
  await db
    .update(applications)
    .set({ followUpCount: sql`${applications.followUpCount} + 1`, lastFollowUpAt: new Date() })
    .where(and(eq(applications.id, applicationId), eq(applications.userId, userId)));
  return { ok: true };
}

// ---------- Daily digest ----------

/** One notification a day listing what needs the member, only when something does. */
export async function sendDailyDigests() {
  const db = await requireDb();
  const userRows = await db.selectDistinct({ userId: applications.userId }).from(applications).where(inArray(applications.stage, ACTIVE_STAGES));
  const today = new Date().toISOString().slice(0, 10);
  let sent = 0;
  for (const { userId } of userRows) {
    const marker = `[digest:${today}]`;
    const already = await db.select({ id: notifications.id }).from(notifications).where(and(eq(notifications.userId, userId), eq(notifications.type, "digest"), like(notifications.body, `%${marker}%`))).limit(1);
    if (already.length) continue;
    const actions = computeNextActions(await assistantApplications(userId)).filter(action => action.group !== "waiting");
    if (!actions.length) continue;
    const lines = actions.slice(0, 5).map(action => `• ${action.title}`);
    await db.insert(notifications).values({
      userId,
      type: "digest",
      title: `${actions.length} application step${actions.length === 1 ? "" : "s"} for today`,
      body: `${lines.join("\n")}${actions.length > 5 ? `\n…and ${actions.length - 5} more on your Today page.` : ""}\n${marker}`,
    });
    sent += 1;
  }
  return { sent };
}

