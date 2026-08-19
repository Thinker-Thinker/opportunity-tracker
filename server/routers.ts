import { COOKIE_NAME } from "@shared/const";
import { TRPCError } from "@trpc/server";
import { getSessionCookieOptions } from "./_core/cookies";
import { invokeLLM } from "./_core/llm";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import { storagePut } from "./storage";
import * as db from "./db";
import { runSourceCollection } from "./opportunityEngine";
import {
  applicationStages,
  documentTypes,
  draftTypes,
  opportunityTypes,
  sourceTypes,
} from "../drizzle/schema";
import { z } from "zod";

const profileInput = z.object({
  cvText: z.string().max(60_000).nullable().optional(),
  skills: z.array(z.string().max(100)).max(80).optional(),
  domains: z.array(z.string().max(120)).max(30).optional(),
  careerStage: z.string().max(120).nullable().optional(),
  languages: z.array(z.string().max(80)).max(30).optional(),
  locations: z.array(z.string().max(120)).max(30).optional(),
  educationLevel: z.string().max(120).nullable().optional(),
  voiceNotes: z.string().max(6_000).nullable().optional(),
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
      return db.saveProfile(ctx.user.id, input);
    }),
    parseCv: protectedProcedure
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
  sources: router({
    list: protectedProcedure.query(({ ctx }) => db.listSources(ctx.user.id)),
    create: protectedProcedure
      .input(
        z.object({
          name: z.string().min(2).max(255),
          url: z.string().url().max(2_000),
          type: z.enum(sourceTypes),
          category: z.enum(opportunityTypes).nullable().optional(),
        })
      )
      .mutation(({ ctx, input }) => db.addSource(ctx.user.id, { ...input, category: input.category ?? null })),
    run: protectedProcedure
      .input(z.object({ id: z.number().int().positive() }))
      .mutation(async ({ ctx, input }) => {
        const source = await db.getSourceForUser(ctx.user.id, input.id);
        if (!source) throw new TRPCError({ code: "NOT_FOUND", message: "Source not found." });
        return runSourceCollection(source.id);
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
          })
          .optional()
      )
      .query(({ ctx, input }) => db.listOpportunityFeed(ctx.user.id, input ?? {})),
    get: protectedProcedure.input(z.object({ id: z.number().int().positive() })).query(({ input }) => db.getOpportunity(input.id)),
    feedback: protectedProcedure
      .input(z.object({ opportunityId: z.number().int().positive(), feedback: z.enum(["up", "down"]) }))
      .mutation(({ ctx, input }) => db.setMatchFeedback(ctx.user.id, input.opportunityId, input.feedback)),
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
      .mutation(({ ctx, input }) => {
        const { opportunityId, ...values } = input;
        return db.saveApplication(ctx.user.id, opportunityId, values);
      }),
  }),
  notifications: router({
    list: protectedProcedure.query(({ ctx }) => db.listNotifications(ctx.user.id)),
  }),
  documents: router({
    list: protectedProcedure.query(({ ctx }) => db.listDocuments(ctx.user.id)),
    upload: protectedProcedure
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
        return db.addDocument(ctx.user.id, {
          fileKey: key,
          fileUrl: url,
          filename: input.filename,
          mimeType: input.mimeType,
          type: input.type,
          tags: input.tags ?? [],
          expiresAt: input.expiresAt ?? null,
        });
      }),
  }),
  drafts: router({
    list: protectedProcedure.query(({ ctx }) => db.listDrafts(ctx.user.id)),
    generate: protectedProcedure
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
        const opportunity = input.opportunityId ? await db.getOpportunity(input.opportunityId) : undefined;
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
