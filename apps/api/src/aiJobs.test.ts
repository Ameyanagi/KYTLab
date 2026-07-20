import { describe, expect, test } from "bun:test";

import type { AiSuggestion, Prisma } from "@prisma/client";

Object.assign(process.env, {
  DATABASE_URL: "postgresql://kytlab:secret@localhost:5432/kytlab",
  REDIS_URL: "redis://localhost:6379",
  WEB_ORIGIN: "https://kyt.example.com",
  BETTER_AUTH_SECRET: "a-development-secret-that-is-long-enough",
  BETTER_AUTH_URL: "https://api.kyt.example.com",
});

const { decideAiSuggestionInTransaction, enqueueAiSuggestionInTransaction, imageDataUrl } =
  await import("./aiJobs");
type AiDecisionTransaction = import("./aiJobs").AiDecisionTransaction;
type AiSuggestionTransaction = import("./aiJobs").AiSuggestionTransaction;
type EnqueueInput = import("./aiJobs").EnqueueInput;

const input: EnqueueInput = {
  sessionId: "session-1",
  round: 1,
  type: "hazard_review",
  actorId: "user-1",
  lockKey: "review:session-1:hazard:danger-1",
  snapshot: { itemId: "danger-1" },
  expectedV2Round: 1,
};

function suggestion(
  data: Parameters<AiSuggestionTransaction["aiSuggestion"]["create"]>[0]["data"],
): AiSuggestion {
  const now = new Date();
  return {
    id: "suggestion-1",
    sessionId: data.sessionId,
    round: data.round,
    suggestionType: data.suggestionType,
    inputSnapshot: data.inputSnapshot as AiSuggestion["inputSnapshot"],
    result: data.result as AiSuggestion["result"],
    status: data.status ?? "pending",
    provider: data.provider ?? "openai",
    modelId: data.modelId,
    promptVersion: data.promptVersion,
    schemaVersion: data.schemaVersion,
    latencyMs: null,
    inputTokens: null,
    outputTokens: null,
    triggeredById: data.triggeredById,
    decidedById: data.decidedById ?? null,
    decidedAt:
      data.decidedAt instanceof Date
        ? data.decidedAt
        : data.decidedAt
          ? new Date(data.decidedAt)
          : null,
    createdAt: now,
    updatedAt: now,
  };
}

function createTransaction(status: string, duplicate = false, currentRound = 1) {
  const calls: string[] = [];
  const queries: string[] = [];
  let queryCount = 0;
  const transaction: AiSuggestionTransaction = {
    async $queryRaw<Result>(query: Prisma.Sql) {
      queries.push(query.sql);
      queryCount += 1;
      if (queryCount === 1) {
        calls.push("lock-session");
        return [{ status, currentRound, workflowVersion: 2 }] as unknown as Result;
      }
      calls.push("lock-key");
      return [{ locked: true }] as unknown as Result;
    },
    aiJob: {
      async findFirst() {
        calls.push("check-lock-key");
        return duplicate ? { id: "job-1" } : null;
      },
      async create() {
        calls.push("create-job");
        return { id: "job-1" };
      },
    },
    aiSuggestion: {
      async create({ data }) {
        calls.push("create-suggestion");
        return suggestion(data);
      },
    },
    participant: {
      async findUnique() {
        calls.push("check-participant");
        return { role: "member" };
      },
    },
  };
  return { calls, queries, transaction };
}

describe("AI suggestion decisions", () => {
  const decidedAt = new Date("2026-07-19T09:00:00.000Z");

  function decisionTransaction(updated: boolean) {
    let updateInput: Prisma.AiSuggestionUpdateManyArgs | null = null;
    const value = suggestion({
      sessionId: input.sessionId,
      round: input.round,
      suggestionType: input.type,
      inputSnapshot: input.snapshot,
      result: {},
      status: "adopted",
      provider: "openai",
      modelId: "model",
      promptVersion: "prompt",
      schemaVersion: "schema",
      triggeredById: input.actorId,
      decidedById: input.actorId,
      decidedAt,
    });
    const transaction: AiDecisionTransaction = {
      aiSuggestion: {
        async findFirst() {
          return { id: value.id };
        },
        async updateMany(update) {
          updateInput = update;
          return { count: updated ? 1 : 0 };
        },
        async findUniqueOrThrow() {
          return value;
        },
      },
    };
    return { transaction, updateInput: () => updateInput };
  }

  test("records one pending completed decision with actor and time", async () => {
    const { transaction, updateInput } = decisionTransaction(true);

    await expect(
      decideAiSuggestionInTransaction(transaction, {
        sessionId: input.sessionId,
        suggestionId: "suggestion-1",
        decision: "adopted",
        actorId: input.actorId,
        decidedAt,
      }),
    ).resolves.toMatchObject({ id: "suggestion-1" });
    expect(updateInput()).toMatchObject({
      where: { status: "pending", job: { is: { status: "completed" } } },
      data: { status: "adopted", decidedById: input.actorId, decidedAt },
    });
  });

  test("rejects queued or already-decided suggestions", async () => {
    const { transaction } = decisionTransaction(false);

    await expect(
      decideAiSuggestionInTransaction(transaction, {
        sessionId: input.sessionId,
        suggestionId: "suggestion-1",
        decision: "rejected",
        actorId: input.actorId,
      }),
    ).rejects.toThrow("cannot be changed");
  });
});

describe("active-session AI enqueue", () => {
  test("locks and freshly checks the session before creating either record", async () => {
    const { calls, transaction } = createTransaction("completed");

    await expect(enqueueAiSuggestionInTransaction(transaction, input, true)).rejects.toThrow(
      "complete and read-only",
    );
    expect(calls).toEqual(["lock-session", "check-participant"]);
  });

  test("preserves lock-key deduplication after the active-session guard", async () => {
    const { calls, transaction } = createTransaction("active", true);

    await expect(enqueueAiSuggestionInTransaction(transaction, input, true)).rejects.toThrow(
      "already running",
    );
    expect(calls).toEqual(["lock-session", "check-participant", "lock-key", "check-lock-key"]);
  });

  test("creates the suggestion and job only after both guards pass", async () => {
    const { calls, queries, transaction } = createTransaction("active");

    await expect(enqueueAiSuggestionInTransaction(transaction, input, true)).resolves.toMatchObject(
      { id: "suggestion-1", sessionId: "session-1" },
    );
    expect(calls).toEqual([
      "lock-session",
      "check-participant",
      "lock-key",
      "check-lock-key",
      "create-suggestion",
      "create-job",
    ]);
    expect(queries[1]).toContain("pg_advisory_xact_lock");
    expect(queries[1]).toContain("IS NULL AS locked");
  });

  test("allows an active V2 hazard review after Round 1 when no exact round is required", async () => {
    const { transaction } = createTransaction("active", false, 4);

    await expect(
      enqueueAiSuggestionInTransaction(transaction, { ...input, expectedV2Round: undefined }, true),
    ).resolves.toMatchObject({ id: "suggestion-1" });
  });
});

describe("AI multimodal image loading", () => {
  test("loads a curated scenario WebP as an image data URL", async () => {
    const value = await imageDataUrl("/scenarios/logistics-forklift.webp");

    expect(value).toStartWith("data:image/webp;base64,");
    expect(value!.length).toBeGreaterThan("data:image/webp;base64,".length);
  });

  test("rejects traversal and non-WebP public paths", async () => {
    await expect(imageDataUrl("/scenarios/../worksite-realistic.webp")).resolves.toBeUndefined();
    await expect(
      imageDataUrl("/scenarios/%2e%2e%2fworksite-realistic.webp"),
    ).resolves.toBeUndefined();
    await expect(imageDataUrl("/scenarios/logistics-forklift.png")).resolves.toBeUndefined();
  });
});
