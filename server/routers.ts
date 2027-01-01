import { COOKIE_NAME } from "@shared/const";
import { ENV } from "./_core/env";
import { TRPCError } from "@trpc/server";
import { getSessionCookieOptions } from "./_core/cookies";
import { invokeLLM } from "./_core/llm";
import { systemRouter } from "./_core/systemRouter";
import { adminProcedure, limitedProcedure, protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { storagePut } from "./storage";
import * as db from "./db";
import * as access from "./access";
import { ensureBuiltInSources, runSourceCollection } from "./opportunityEngine";
import { inferSourceType, publicSourceUrlError } from "./sourceUtils";
import { extractDocumentTextSafely } from "./documentText";
import {
  applicationStages,
  documentTypes,
  draftTypes,
  opportunityTypes,
  sourceTypes,
} from "../drizzle/schema";
import { z } from "zod";
import { MAX_IMPORT_ROWS } from "@shared/trackerImport";
import { importTrackerRows } from "./trackerImport";
import * as automation from "./automation";
import { disconnectGmail, gmailAvailable, syncMailForUser } from "./gmail";
import { splitQuestions } from "@shared/assistant";
import { replyStatuses } from "../drizzle/schema";

const profileInput = z.object({
  cvText: z.string().max(60_000).nullable().optional(),
  skills: z.array(z.string().max(100)).max(80).optional(),
  domains: z.array(z.string().max(120)).max(30).optional(),
  careerStage: z.string().max(120).nullable().optional(),
  languages: z.array(z.string().max(80)).max(30).optional(),
  locations: z.array(z.string().max(120)).max(30).optional(),
  educationLevel: z.string().max(120).nullable().optional(),
  voiceNotes: z.string().max(6_000).nullable().optional(),
  interests: z.array(z.string().max(120)).max(30).optional(),
  transitionInterests: z.array(z.string().max(120)).max(20).optional(),
  preferredOpportunityTypes: z.array(z.enum(opportunityTypes)).max(12).optional(),
  excludedKeywords: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
  excludedSourceIds: z.array(z.number().int().positive()).max(100).optional(),
  excludedOpportunityTypes: z.array(z.enum(opportunityTypes)).max(12).optional(),
  inboxCheckFrequency: z.enum(["daily", "weekly", "off"]).optional(),
  onboardingCompleted: z.boolean().optional(),
  suitabilityWeight: z.number().int().min(0).max(100).optional(),
  urgencyWeight: z.number().int().min(0).max(100).optional(),
  efficiencyWeight: z.number().int().min(0).max(100).optional(),
});

function assertWeightTotal(input: { suitabilityWeight?: number; urgencyWeight?: number; efficiencyWeight?: number }) {
  const values = [input.suitabilityWeight, input.urgencyWeight, input.efficiencyWeight];
  if (values.every(value => value !== undefined) && values.reduce((total, value) => total + (value ?? 0), 0) !== 100) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Score weights must total 100." });
  }
}

function assertPublicSourceUrl(url: string) {
  const message = publicSourceUrlError(url);
  if (message) throw new TRPCError({ code: "BAD_REQUEST", message });
}

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      ctx.res.clearCookie(COOKIE_NAME, { ...getSessionCookieOptions(ctx.req), maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  profile: router({
    me: protectedProcedure.query(({ ctx }) => db.getProfile(ctx.user.id)),
    save: protectedProcedure.input(profileInput).mutation(async ({ ctx, input }) => {
      assertWeightTotal(input);
      const profile = await db.saveProfile(ctx.user.id, input);
      if (input.inboxCheckFrequency) await db.syncInboxCheckReminder(ctx.user.id, input.inboxCheckFrequency);
      return profile;
    }),
    parseCv: limitedProcedure("parseCv", 20, 86400000)
      .input(z.object({ cvText: z.string().min(80).max(60_000) }))
      .mutation(async ({ ctx, input }) => {
        const response = await invokeLLM({
          model: "gpt-5-mini",
          messages: [
            {
              role: "system",
              content:
                "Extract only explicit or strongly supported career facts. Never infer protected traits, personal contact data, or achievements not present. Use concise normalized terms.",
            },
            { role: "user", content: `CV text:\n${input.cvText}` },
          ],
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "career_profile",
              strict: true,
              schema: {
                type: "object",
                properties: {
                  skills: { type: "array", items: { type: "string" } },
                  domains: { type: "array", items: { type: "string" } },
                  careerStage: { type: "string" },
                  languages: { type: "array", items: { type: "string" } },
                  locations: { type: "array", items: { type: "string" } },
                  educationLevel: { type: "string" },
                },
                required: ["skills", "domains", "careerStage", "languages", "locations", "educationLevel"],
                additionalProperties: false,
              },
            },
          },
        });
        const responseContent = response.choices[0]?.message?.content;
        const parsed = JSON.parse(typeof responseContent === "string" ? responseContent : "{}") as Omit<z.infer<typeof profileInput>, "cvText">;
        return db.saveProfile(ctx.user.id, { cvText: input.cvText, ...parsed });
      }),
  }),
  access: router({
    /** Public: lets the landing page say whether sign-ups are open. */
    status: publicProcedure.query(() => ({ registrationMode: ENV.registrationMode, authMode: ENV.authMode })),
    list: adminProcedure.query(() => access.listAccess()),
    invite: adminProcedure
      .input(z.object({ email: z.string().email().max(320), note: z.string().max(200).optional() }))
      .mutation(async ({ ctx, input }) => ({ email: await access.addInvite(input.email, ctx.user.id, input.note ?? null) })),
    removeInvite: adminProcedure.input(z.object({ id: z.number().int().positive() })).mutation(async ({ input }) => {
      await access.removeInvite(input.id);
      return { ok: true };
    }),
    decide: adminProcedure
      .input(z.object({ id: z.number().int().positive(), approve: z.boolean() }))
      .mutation(async ({ ctx, input }) => {
        await access.decideAccessRequest(input.id, input.approve, ctx.user.id);
        return { ok: true };
      }),
    reviewSource: adminProcedure
      .input(z.object({ id: z.number().int().positive(), approve: z.boolean() }))
      .mutation(async ({ input }) => {
        await access.reviewSource(input.id, input.approve);
        return { ok: true };
      }),
  }),
  sources: router({
    list: protectedProcedure.query(async ({ ctx }) => {
      await ensureBuiltInSources();
      return db.listSources(ctx.user.id);
    }),
    create: limitedProcedure("sourceCreate", 10, 86400000)
      .input(
        z.object({
          name: z.string().min(2).max(255),
          url: z.string().url().max(2_000),
          type: z.enum(sourceTypes),
          category: z.enum(opportunityTypes).nullable().optional(),
          shareRequested: z.boolean().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        assertPublicSourceUrl(input.url);
        const source = await db.addSource(ctx.user.id, {
          ...input,
          type: inferSourceType(input.url, input.type),
          category: input.category ?? null,
          shareRequested: input.shareRequested ?? false,
        });
        const refresh = await runSourceCollection(source.id);
        return { source, refresh };
      }),
    run: limitedProcedure("sourceRun", 20, 3600000)
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const source = await db.getSourceForUser(ctx.user.id, input.id);
        if (!source) throw new TRPCError({ code: "NOT_FOUND", message: "Source not found." });
        if (source.url.startsWith("import://")) throw new TRPCError({ code: "BAD_REQUEST", message: "Imported rows aren't a website, so there's nothing to refresh." });
        return runSourceCollection(source.id);
      }),
    refreshCatalog: limitedProcedure("refreshCatalog", 3, 3600000).mutation(async () => {
      await ensureBuiltInSources();
      return runSourceCollection();
    }),
  }),
  opportunities: router({
    list: protectedProcedure
      .input(
        z
          .object({
            type: z.enum(opportunityTypes).optional(),
            minScore: z.number().int().min(0).max(100).optional(),
            deadlineBefore: z.date().optional(),
            mode: z.enum(["tailored", "open"]).optional(),
            search: z.string().max(120).optional(),
          })
          .optional()
      )
      .query(({ ctx, input }) => db.listOpportunityFeed(ctx.user.id, input ?? {})),
    get: protectedProcedure.input(z.object({ id: z.number().int().positive() })).query(({ ctx, input }) => db.getVisibleOpportunity(ctx.user.id, input.id)),
    feedback: protectedProcedure
      .input(z.object({ opportunityId: z.number().int().positive(), feedback: z.enum(["up", "down"]) }))
      .mutation(async ({ ctx, input }) => {
        if (!(await db.getVisibleOpportunity(ctx.user.id, input.opportunityId))) throw new TRPCError({ code: "NOT_FOUND", message: "Opportunity not found." });
        return db.setMatchFeedback(ctx.user.id, input.opportunityId, input.feedback);
      }),
  }),
  savedSearches: router({
    list: protectedProcedure.query(({ ctx }) => db.listSavedSearches(ctx.user.id)),
    create: protectedProcedure
      .input(
        z.object({
          name: z.string().trim().min(2).max(120),
          mode: z.enum(["tailored", "open"]).default("tailored"),
          query: z.string().trim().max(120).nullable().optional(),
          opportunityType: z.enum(opportunityTypes).nullable().optional(),
          minimumScore: z.number().int().min(0).max(100).default(0),
          deadlineWindowDays: z.number().int().positive().max(365).nullable().optional(),
        })
      )
      .mutation(({ ctx, input }) =>
        db.createSavedSearch(ctx.user.id, {
          ...input,
          query: input.query || null,
          opportunityType: input.opportunityType ?? null,
          deadlineWindowDays: input.deadlineWindowDays ?? null,
        })
      ),
    delete: protectedProcedure.input(z.object({ id: z.number().int().positive() })).mutation(({ ctx, input }) => db.deleteSavedSearch(ctx.user.id, input.id)),
  }),
  applications: router({
    list: protectedProcedure.query(({ ctx }) => db.listApplications(ctx.user.id)),
    save: protectedProcedure
      .input(
        z.object({
          opportunityId: z.number().int().positive(),
          stage: z.enum(applicationStages).optional(),
          deadlineAt: z.date().nullable().optional(),
          requiredDocuments: z.array(z.string().max(180)).max(30).optional(),
          notes: z.string().max(12_000).nullable().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const { opportunityId, ...values } = input;
        if (!(await db.getVisibleOpportunity(ctx.user.id, opportunityId))) throw new TRPCError({ code: "NOT_FOUND", message: "Opportunity not found." });
        return db.saveApplication(ctx.user.id, opportunityId, values);
      }),
    importRows: limitedProcedure("applications.import", 10, 86_400_000)
      .input(
        z.object({
          rows: z
            .array(
              z.object({
                title: z.string().trim().min(1).max(500),
                url: z.string().max(2000).nullable(),
                type: z.enum(opportunityTypes),
                stage: z.enum(applicationStages),
                deadline: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
                notes: z.string().max(12_000).nullable(),
              })
            )
            .min(1)
            .max(MAX_IMPORT_ROWS),
        })
      )
      .mutation(({ ctx, input }) => importTrackerRows(ctx.user.id, input.rows)),
    create: limitedProcedure("applications.create", 100, 86_400_000)
      .input(
        z.object({
          title: z.string().trim().min(2).max(500),
          organization: z.string().trim().max(320).nullable().optional(),
          type: z.enum(opportunityTypes),
          url: z.string().trim().max(2000).nullable().optional(),
          contactEmail: z.string().trim().email().max(320).nullable().optional().or(z.literal("")),
          deadline: z.date().nullable().optional(),
          stage: z.enum(applicationStages).default("preparing"),
          notes: z.string().max(12_000).nullable().optional(),
        })
      )
      .mutation(({ ctx, input }) => automation.createManualApplication(ctx.user.id, { ...input, contactEmail: input.contactEmail || null })),
    detail: protectedProcedure.input(z.object({ id: z.number().int().positive() })).query(async ({ ctx, input }) => {
      const detail = await automation.getApplicationDetail(ctx.user.id, input.id);
      if (!detail) throw new TRPCError({ code: "NOT_FOUND", message: "Application not found." });
      return detail;
    }),
    updateDetails: protectedProcedure
      .input(
        z.object({
          id: z.number().int().positive(),
          stage: z.enum(applicationStages).optional(),
          deadlineAt: z.date().nullable().optional(),
          appliedAt: z.date().nullable().optional(),
          portalUrl: z.string().trim().max(2000).nullable().optional(),
          contactEmail: z.string().trim().email().max(320).nullable().optional().or(z.literal("")),
          notes: z.string().max(12_000).nullable().optional(),
          requiredDocuments: z.array(z.string().trim().min(1).max(180)).max(30).optional(),
          replyStatus: z.enum(replyStatuses).optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const { id, ...values } = input;
        const updated = await automation.updateApplicationDetails(ctx.user.id, id, { ...values, contactEmail: values.contactEmail === "" ? null : values.contactEmail });
        if (!updated) throw new TRPCError({ code: "NOT_FOUND", message: "Application not found." });
        return updated;
      }),
    addQuestions: protectedProcedure
      .input(z.object({ id: z.number().int().positive(), text: z.string().max(60_000).optional(), questions: z.array(z.string().trim().min(3).max(1000)).max(60).optional() }))
      .mutation(async ({ ctx, input }) => {
        const questions = [...(input.questions ?? []), ...(input.text ? splitQuestions(input.text) : [])];
        if (!questions.length) throw new TRPCError({ code: "BAD_REQUEST", message: "No questions found. Put each question on its own line." });
        const result = await automation.addQuestions(ctx.user.id, input.id, questions).catch(error => {
          throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Could not add the questions." });
        });
        if (!result) throw new TRPCError({ code: "NOT_FOUND", message: "Application not found." });
        return result;
      }),
    questionsFromFile: limitedProcedure("questionsFromFile", 40, 86_400_000)
      .input(z.object({ filename: z.string().min(1).max(500), mimeType: z.string().min(1).max(180), base64: z.string().min(1).max(7_000_000) }))
      .mutation(async ({ input }) => {
        const body = Buffer.from(input.base64, "base64");
        if (body.byteLength > 5_000_000) throw new TRPCError({ code: "PAYLOAD_TOO_LARGE", message: "Files must be 5 MB or smaller." });
        const text = input.mimeType.startsWith("text/") ? body.toString("utf8") : (await extractDocumentTextSafely(body, input.mimeType, input.filename)).text;
        if (!text) throw new TRPCError({ code: "BAD_REQUEST", message: "Couldn't read text from that file. Try a PDF, Word or text file." });
        return { questions: splitQuestions(text) };
      }),
    updateQuestion: protectedProcedure
      .input(z.object({ id: z.number().int().positive(), answer: z.string().max(20_000).nullable().optional(), question: z.string().trim().min(3).max(1000).optional(), wordLimit: z.number().int().min(10).max(5000).nullable().optional() }))
      .mutation(({ ctx, input }) => {
        const { id, ...values } = input;
        return automation.updateQuestion(ctx.user.id, id, values);
      }),
    deleteQuestion: protectedProcedure.input(z.object({ id: z.number().int().positive() })).mutation(({ ctx, input }) => automation.deleteQuestion(ctx.user.id, input.id)),
    saveQuestionToBank: protectedProcedure.input(z.object({ id: z.number().int().positive() })).mutation(({ ctx, input }) =>
      automation.saveQuestionToBank(ctx.user.id, input.id).catch(error => {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Could not save the answer." });
      })
    ),
    autofill: limitedProcedure("autofill", 40, 86_400_000)
      .input(z.object({ id: z.number().int().positive(), useAi: z.boolean().default(true) }))
      .mutation(async ({ ctx, input }) => {
        const result = await automation.autofillAnswers(ctx.user.id, input.id, { useAi: input.useAi });
        if (!result) throw new TRPCError({ code: "NOT_FOUND", message: "Application not found." });
        return result;
      }),
    draftFollowUp: limitedProcedure("draftFollowUp", 30, 86_400_000)
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const result = await automation.draftFollowUp(ctx.user.id, input.id, ctx.user.name ?? null);
        if (!result) throw new TRPCError({ code: "NOT_FOUND", message: "Application not found." });
        return result;
      }),
    followUpSent: protectedProcedure.input(z.object({ id: z.number().int().positive() })).mutation(({ ctx, input }) => automation.recordFollowUpSent(ctx.user.id, input.id)),
  }),
  answers: router({
    list: protectedProcedure.query(({ ctx }) => automation.listBank(ctx.user.id)),
    save: protectedProcedure
      .input(z.object({ id: z.number().int().positive().optional(), question: z.string().trim().min(3).max(500), answer: z.string().max(20_000), tags: z.array(z.string().trim().min(1).max(40)).max(12).optional() }))
      .mutation(({ ctx, input }) =>
        automation.saveBankEntry(ctx.user.id, input).catch(error => {
          throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "Could not save the answer." });
        })
      ),
    delete: protectedProcedure.input(z.object({ id: z.number().int().positive() })).mutation(({ ctx, input }) => automation.deleteBankEntry(ctx.user.id, input.id)),
    addStarters: protectedProcedure.mutation(({ ctx }) => automation.addStarterQuestions(ctx.user.id)),
  }),
  assistant: router({
    today: protectedProcedure.query(async ({ ctx }) => ({ ...(await automation.assistantToday(ctx.user.id)), gmailAvailable: gmailAvailable() })),
    checkMail: limitedProcedure("checkMail", 12, 3_600_000).mutation(async ({ ctx }) => {
      try {
        return await syncMailForUser(ctx.user.id);
      } catch (error) {
        throw new TRPCError({ code: "BAD_GATEWAY", message: error instanceof Error ? error.message : "Couldn't check your mail." });
      }
    }),
    disconnectMail: protectedProcedure.mutation(({ ctx }) => disconnectGmail(ctx.user.id)),
  }),
  notifications: router({
    list: protectedProcedure.query(({ ctx }) => db.listNotifications(ctx.user.id)),
  }),
  reminders: router({
    list: protectedProcedure.query(({ ctx }) => db.listReminders(ctx.user.id)),
    create: protectedProcedure
      .input(z.object({ applicationId: z.number().int().positive().nullable().optional(), type: z.enum(["deadline", "follow_up", "preparation", "inbox_check"]), title: z.string().min(2).max(300), dueAt: z.date() }))
      .mutation(async ({ ctx, input }) => {
        if (input.applicationId && !(await db.getOwnApplication(ctx.user.id, input.applicationId))) throw new TRPCError({ code: "NOT_FOUND", message: "Application not found." });
        return db.createReminder(ctx.user.id, { ...input, applicationId: input.applicationId ?? null });
      }),
    complete: protectedProcedure.input(z.object({ id: z.number().int().positive() })).mutation(({ ctx, input }) => db.completeReminder(ctx.user.id, input.id)),
  }),
  preparation: router({
    plan: protectedProcedure.query(async ({ ctx }) => {
      const [profile, documents] = await Promise.all([db.getProfile(ctx.user.id), db.listDocuments(ctx.user.id)]);
      const available = new Set(documents.map(document => document.type));
      const focus = profile?.preferredOpportunityTypes ?? [];
      const rows = [
        { key: "cv", title: "Current CV", reason: "Needed for almost every opportunity and application.", done: available.has("CV") || Boolean(profile?.cvText), type: "CV" },
        { key: "transcript", title: "Official transcript", reason: "Frequently requested for scholarships, grants, and academic opportunities.", done: available.has("transcript"), type: "transcript" },
        { key: "certificate", title: "Certificates & credentials", reason: "Supports technical, professional, and eligibility claims.", done: available.has("certificate"), type: "certificate" },
        { key: "essay", title: "Reusable story bank", reason: "Keep core examples ready for motivation letters and statements of purpose.", done: available.has("essay"), type: "essay" },
      ];
      if (focus.includes("job")) rows.push({ key: "portfolio", title: "Portfolio or work samples", reason: "Recommended for role-based job applications.", done: false, type: "task" });
      if (focus.some(type => type === "scholarship" || type === "grant")) rows.push({ key: "referees", title: "Referee shortlist", reason: "Confirm potential referees before application deadlines approach.", done: false, type: "task" });
      if (focus.some(type => type === "conference" || type === "seminar")) rows.push({ key: "bio", title: "Short professional bio", reason: "Useful for registration, speaker, and abstract submissions.", done: false, type: "task" });
      return rows;
    }),
  }),
  documents: router({
    list: protectedProcedure.query(({ ctx }) => db.listDocuments(ctx.user.id)),
    upload: limitedProcedure("upload", 60, 86400000)
      .input(
        z.object({
          filename: z.string().min(1).max(500),
          mimeType: z.string().min(1).max(180),
          type: z.enum(documentTypes),
          base64: z.string().min(1).max(10_500_000),
          tags: z.array(z.string().max(80)).max(20).optional(),
          expiresAt: z.date().nullable().optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const body = Buffer.from(input.base64, "base64");
        if (body.byteLength > 7_500_000) throw new TRPCError({ code: "PAYLOAD_TOO_LARGE", message: "Documents must be 7.5 MB or smaller." });
        const safeName = input.filename.replace(/[^a-zA-Z0-9._-]/g, "-");
        const { key, url } = await storagePut(`${ctx.user.id}/vault/${Date.now()}-${safeName}`, body, input.mimeType);
        const document = await db.addDocument(ctx.user.id, {
          fileKey: key,
          fileUrl: url,
          filename: input.filename,
          mimeType: input.mimeType,
          type: input.type,
          tags: input.tags ?? [],
          expiresAt: input.expiresAt ?? null,
        });
        const extraction = input.type === "CV"
          ? await extractDocumentTextSafely(body, input.mimeType, input.filename)
          : { text: null, warning: null };
        if (extraction.text) await db.saveProfile(ctx.user.id, { cvText: extraction.text });
        return { document, extractedText: extraction.text, extractionWarning: extraction.warning };
      }),
  }),
  drafts: router({
    list: protectedProcedure.query(({ ctx }) => db.listDrafts(ctx.user.id)),
    generate: limitedProcedure("draftGenerate", 30, 86400000)
      .input(
        z.object({
          type: z.enum(draftTypes),
          opportunityId: z.number().int().positive().nullable().optional(),
          applicationId: z.number().int().positive().nullable().optional(),
          brief: z.string().max(4_000).optional(),
        })
      )
      .mutation(async ({ ctx, input }) => {
        const profile = await db.getProfile(ctx.user.id);
        const opportunity = input.opportunityId ? await db.getVisibleOpportunity(ctx.user.id, input.opportunityId) : undefined;
        if (input.opportunityId && !opportunity) throw new TRPCError({ code: "NOT_FOUND", message: "Opportunity not found." });
        if (input.applicationId && !(await db.getOwnApplication(ctx.user.id, input.applicationId))) throw new TRPCError({ code: "NOT_FOUND", message: "Application not found." });
        if (!profile?.cvText && !input.brief) throw new TRPCError({ code: "BAD_REQUEST", message: "Add a profile or provide a brief before drafting." });
        const response = await invokeLLM({
          model: "gpt-5-mini",
          messages: [
            { role: "system", content: "Write a truthful, polished first draft. Do not invent credentials, results, people, dates, or contact details. Use placeholders where information is missing. Return only the draft text." },
            {
              role: "user",
              content: JSON.stringify({
                requestedOutput: input.type,
                personalVoiceNotes: profile?.voiceNotes ?? "",
                structuredProfile: profile
                  ? { skills: profile.skills, domains: profile.domains, careerStage: profile.careerStage, educationLevel: profile.educationLevel }
                  : null,
                opportunity: opportunity
                  ? { title: opportunity.title, organization: opportunity.organization, description: opportunity.description, requirements: opportunity.requirements }
                  : null,
                instructions: input.brief ?? "",
              }),
            },
          ],
          maxTokens: 1_800,
        });
        const responseContent = response.choices[0]?.message?.content;
        const content = typeof responseContent === "string" ? responseContent.trim() : "";
        if (!content) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The drafting service returned no content." });
        return db.saveDraft(ctx.user.id, {
          type: input.type,
          title: `${input.type.slice(0, 1).toUpperCase()}${input.type.slice(1)}`,
          content,
          opportunityId: input.opportunityId ?? null,
          applicationId: input.applicationId ?? null,
        });
      }),
    update: protectedProcedure
      .input(z.object({ id: z.number().int().positive(), content: z.string().min(1).max(40_000) }))
      .mutation(({ ctx, input }) => db.updateDraft(ctx.user.id, input.id, input.content)),
  }),
});

export type AppRouter = typeof appRouter;
