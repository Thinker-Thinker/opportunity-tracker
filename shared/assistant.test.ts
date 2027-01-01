import { describe, expect, it } from "vitest";
import {
  bestBankMatch,
  classifyReply,
  computeNextActions,
  matchMailToApplication,
  splitQuestions,
  stageAfterReply,
  wordLimitFrom,
  type AssistantApplication,
} from "./assistant";

const now = new Date("2026-12-14T12:00:00Z");
const day = 86_400_000;

function app(overrides: Partial<AssistantApplication>): AssistantApplication {
  return {
    applicationId: 1,
    opportunityId: 1,
    title: "Graduate Engineer Programme",
    organization: "Schneider Electric",
    type: "job",
    stage: "preparing",
    deadlineAt: null,
    appliedAt: null,
    replyStatus: "none",
    lastReplyAt: null,
    lastReplySummary: null,
    followUpCount: 0,
    lastFollowUpAt: null,
    requiredDocuments: [],
    missingDocuments: [],
    questionCount: 0,
    unansweredCount: 0,
    contactEmail: null,
    portalUrl: null,
    ...overrides,
  };
}

describe("questions and answer bank", () => {
  it("splits pasted application questions", () => {
    const text = "Application form\n1. Tell us about yourself (max 200 words)\n2) Why do you want to join this programme?\nName:\n- Describe a project you led and its outcome\nThank you.";
    expect(splitQuestions(text)).toEqual([
      "Tell us about yourself (max 200 words)",
      "Why do you want to join this programme?",
      "Describe a project you led and its outcome",
    ]);
  });

  it("reads word limits", () => {
    expect(wordLimitFrom("Tell us about yourself (max 200 words)")).toBe(200);
    expect(wordLimitFrom("Statement of purpose, 500-word limit")).toBe(500);
    expect(wordLimitFrom("In no more than 300 words, describe…")).toBe(300);
    expect(wordLimitFrom("Why this role?")).toBeNull();
  });

  it("reuses a close saved answer and ignores unrelated ones", () => {
    const bank = [
      { id: 1, question: "Tell us about yourself.", answer: "I am an engineer…" },
      { id: 2, question: "Why are you interested in this programme or role?", answer: "Because…" },
    ];
    expect(bestBankMatch("Please tell us a little about yourself", bank)?.entry.id).toBe(1);
    expect(bestBankMatch("Why are you interested in this role?", bank)?.entry.id).toBe(2);
    expect(bestBankMatch("List your publications", bank)).toBeNull();
  });
});

describe("replies", () => {
  it("classifies common replies", () => {
    expect(classifyReply("Your application", "Unfortunately, we will not be moving forward")).toBe("rejected");
    expect(classifyReply("Interview invitation", "We would like to invite you to an interview")).toBe("interview");
    expect(classifyReply("Application received", "Thank you for applying to")).toBe("acknowledged");
    expect(classifyReply("Missing documents", "Please send your transcript")).toBe("request");
    expect(classifyReply("Offer of admission", "Congratulations! You have been admitted")).toBe("offer");
    expect(classifyReply("Newsletter", "Our latest updates")).toBe("other");
  });

  it("matches mail to the right application", () => {
    const apps = [
      { applicationId: 1, title: "Graduate Engineer Programme", organization: "Schneider Electric", contactEmail: null, portalUrl: "https://careers.se.com/jobs/1" },
      { applicationId: 2, title: "PhD in Power Systems", organization: "University of Bristol", contactEmail: "pgr-admissions@bristol.ac.uk", portalUrl: null },
    ];
    expect(matchMailToApplication({ from: "Talent <no-reply@se.com>", subject: "Your application", snippet: "" }, apps)?.applicationId).toBe(1);
    expect(matchMailToApplication({ from: "PGR Office <pgr-admissions@bristol.ac.uk>", subject: "Update", snippet: "" }, apps)).toEqual({ applicationId: 2, confidence: 1 });
    expect(matchMailToApplication({ from: "Info <info@eng.bristol.ac.uk>", subject: "Hello", snippet: "" }, apps)?.applicationId).toBe(2);
    expect(matchMailToApplication({ from: "friend@gmail.com", subject: "Lunch?", snippet: "" }, apps)).toBeNull();
  });

  it("moves the stage forward only", () => {
    expect(stageAfterReply("applied", "acknowledged")).toBe("under_review");
    expect(stageAfterReply("interview", "acknowledged")).toBeNull();
    expect(stageAfterReply("applied", "rejected")).toBe("rejected");
    expect(stageAfterReply("won", "rejected")).toBeNull();
    expect(stageAfterReply("under_review", "interview")).toBe("interview");
  });
});

describe("next actions", () => {
  it("puts replies first, then urgent work, then follow-ups, then waiting", () => {
    const actions = computeNextActions(
      [
        app({ applicationId: 1, stage: "applied", appliedAt: new Date(now.getTime() - 3 * day) }),
        app({ applicationId: 2, stage: "applied", appliedAt: new Date(now.getTime() - 12 * day) }),
        app({ applicationId: 3, stage: "preparing", deadlineAt: new Date(now.getTime() + 2 * day), missingDocuments: ["transcript"], requiredDocuments: ["transcript"] }),
        app({ applicationId: 4, stage: "under_review", replyStatus: "request", lastReplySummary: "Please send your transcript", appliedAt: new Date(now.getTime() - 5 * day) }),
      ],
      now
    );
    expect(actions.map(action => [action.applicationId, action.kind])).toEqual([
      [4, "reply_needed"],
      [3, "missing_documents"],
      [2, "follow_up"],
      [1, "waiting"],
    ]);
  });

  it("marks a complete application as ready to submit and skips passed deadlines", () => {
    const actions = computeNextActions(
      [
        app({ applicationId: 1, stage: "preparing", questionCount: 3, deadlineAt: new Date(now.getTime() + 10 * day) }),
        app({ applicationId: 2, stage: "shortlisted", deadlineAt: new Date(now.getTime() - 2 * day) }),
      ],
      now
    );
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({ applicationId: 1, kind: "submit", group: "ready" });
  });

  it("stops suggesting follow-ups after two", () => {
    const [action] = computeNextActions([app({ stage: "applied", appliedAt: new Date(now.getTime() - 60 * day), followUpCount: 2, lastFollowUpAt: new Date(now.getTime() - 20 * day) })], now);
    expect(action.kind).toBe("waiting");
  });
});
