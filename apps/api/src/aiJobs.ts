import { resolve } from "node:path";

import type { SessionState } from "@kytlab/shared";
import { type AiSuggestion, Prisma } from "@prisma/client";

import { env } from "./env";
import type { HazardAdviceTarget } from "./hazardAdvice";
import { PublicError } from "./http";
import {
  AI_PROMPT_VERSION,
  AI_SCHEMA_VERSION,
  improveGoal,
  improveMeasure,
  reviewCompletedSession,
  reviewHazard,
  reviewRound,
  suggestCallouts,
  suggestCommitments,
} from "./openai";
import { prisma } from "./prisma";
import { publishSession } from "./realtime";
import { getStoredFile } from "./storage";

type SuggestionType =
  | "round_review"
  | "hazard_review"
  | "measure_rewrite"
  | "goal_rewrite"
  | "callout_candidates"
  | "commitment_candidates"
  | "session_review";
export type EnqueueInput = {
  sessionId: string;
  round: 1 | 3 | 4;
  type: SuggestionType;
  actorId: string;
  lockKey: string;
  snapshot: Prisma.InputJsonValue;
  expectedV2Round?: 1 | 3 | 4;
};

export type AiSuggestionDecision = "adopted" | "rejected";

export interface AiDecisionTransaction {
  aiSuggestion: {
    findFirst(input: Prisma.AiSuggestionFindFirstArgs): Promise<{ id: string } | null>;
    updateMany(input: Prisma.AiSuggestionUpdateManyArgs): Promise<{ count: number }>;
    findUniqueOrThrow(input: Prisma.AiSuggestionFindUniqueOrThrowArgs): Promise<AiSuggestion>;
  };
}

export async function decideAiSuggestionInTransaction(
  tx: AiDecisionTransaction,
  input: {
    sessionId: string;
    suggestionId: string;
    decision: AiSuggestionDecision;
    actorId: string;
    decidedAt?: Date;
  },
) {
  const exists = await tx.aiSuggestion.findFirst({
    where: { id: input.suggestionId, sessionId: input.sessionId },
    select: { id: true },
  });
  if (!exists) throw new PublicError(404, "AI suggestion not found in this session.");
  const decidedAt = input.decidedAt ?? new Date();
  const decided = await tx.aiSuggestion.updateMany({
    where: {
      id: exists.id,
      status: "pending",
      job: { is: { status: "completed" } },
    },
    data: {
      status: input.decision,
      decidedById: input.actorId,
      decidedAt,
    },
  });
  if (!decided.count)
    throw new PublicError(
      409,
      "Wait for the AI suggestion to finish. A recorded decision cannot be changed.",
    );
  return tx.aiSuggestion.findUniqueOrThrow({ where: { id: exists.id } });
}

export interface AiSuggestionTransaction {
  $queryRaw<Result>(query: Prisma.Sql): Promise<Result>;
  aiJob: {
    findFirst(input: Prisma.AiJobFindFirstArgs): Promise<unknown>;
    create(input: { data: Prisma.AiJobUncheckedCreateInput }): Promise<unknown>;
  };
  aiSuggestion: {
    create(input: { data: Prisma.AiSuggestionUncheckedCreateInput }): Promise<AiSuggestion>;
  };
  participant: {
    findUnique(input: Prisma.ParticipantFindUniqueArgs): Promise<{ role: string } | null>;
  };
}

let processing = false;

export async function enqueueAiSuggestionInTransaction(
  tx: AiSuggestionTransaction,
  input: EnqueueInput,
  requireActiveSession = false,
) {
  if (requireActiveSession) {
    const sessions = await tx.$queryRaw<
      Array<{ status: string; currentRound: number; workflowVersion: number }>
    >(
      Prisma.sql`SELECT "status", "currentRound", "workflowVersion" FROM "KytSession" WHERE "id" = ${input.sessionId} FOR UPDATE`,
    );
    const session = sessions[0];
    if (!session) throw new PublicError(404, "Training session not found.");
    const participant = await tx.participant.findUnique({
      where: { sessionId_userId: { sessionId: input.sessionId, userId: input.actorId } },
      select: { role: true },
    });
    if (!participant) throw new PublicError(403, "Join this training session before contributing.");
    if (session.status !== "active")
      throw new PublicError(409, "This session is complete and read-only.");
    if (
      session.workflowVersion === 2 &&
      input.expectedV2Round !== undefined &&
      session.currentRound !== input.expectedV2Round
    )
      throw new PublicError(409, "Return to this training step before requesting AI advice.");
  }
  await tx.$queryRaw<Array<{ locked: boolean }>>(
    Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${input.lockKey}, 0)) IS NULL AS locked`,
  );
  if (
    await tx.aiJob.findFirst({
      where: { lockKey: input.lockKey, status: { in: ["queued", "running"] } },
    })
  )
    throw new PublicError(409, "This AI review is already running.");
  const suggestion = await tx.aiSuggestion.create({
    data: {
      sessionId: input.sessionId,
      round: input.round,
      suggestionType: input.type,
      inputSnapshot: input.snapshot,
      result: {},
      status: "pending",
      provider: "openai",
      modelId: env.OPENAI_TEXT_MODEL,
      promptVersion: AI_PROMPT_VERSION,
      schemaVersion: AI_SCHEMA_VERSION,
      triggeredById: input.actorId,
    },
  });
  await tx.aiJob.create({ data: { suggestionId: suggestion.id, lockKey: input.lockKey } });
  return suggestion;
}

export async function enqueueAiSuggestion(input: EnqueueInput) {
  return prisma.$transaction((tx) => enqueueAiSuggestionInTransaction(tx, input));
}

export async function enqueueActiveAiSuggestion(input: EnqueueInput) {
  return prisma.$transaction((tx) => enqueueAiSuggestionInTransaction(tx, input, true));
}

const publicImagePath = (imageUrl: string) => {
  if (imageUrl === "/worksite-realistic.webp")
    return resolve(import.meta.dir, "../../web/public/worksite-realistic.webp");
  const curated = /^\/scenarios\/([a-zA-Z0-9][a-zA-Z0-9_-]*\.webp)$/.exec(imageUrl);
  return curated ? resolve(import.meta.dir, "../../web/public/scenarios", curated[1]) : undefined;
};

export async function imageDataUrl(imageUrl: string | undefined) {
  if (!imageUrl) return undefined;
  if (imageUrl.startsWith("/api/files/")) {
    const file = await getStoredFile(imageUrl.split("/").pop()!);
    return file
      ? `data:${file.contentType};base64,${Buffer.from(file.bytes).toString("base64")}`
      : undefined;
  }
  const path = publicImagePath(imageUrl);
  if (path) {
    const file = Bun.file(path);
    if (await file.exists())
      return `data:image/webp;base64,${Buffer.from(await file.arrayBuffer()).toString("base64")}`;
  }
  return undefined;
}

async function runSuggestion(suggestion: AiSuggestion) {
  const input = suggestion.inputSnapshot as Record<string, unknown>;
  const session = input.session as SessionState | undefined;
  switch (suggestion.suggestionType as SuggestionType) {
    case "round_review": {
      const result = await reviewRound(session!);
      return { result: result.raw, meta: result.meta };
    }
    case "hazard_review": {
      const hazard = input.hazard as HazardAdviceTarget | undefined;
      const scenario =
        (input.scenario as SessionState["scenario"] | undefined) ?? session?.scenario;
      if (!hazard || !scenario) throw new Error("The saved danger advice snapshot is incomplete.");
      const result = await reviewHazard(hazard, scenario, await imageDataUrl(scenario.imageUrl));
      return { result: result.result, meta: result.meta };
    }
    case "measure_rewrite": {
      const result = await improveMeasure(input.context);
      return { result: result.result, meta: result.meta };
    }
    case "goal_rewrite": {
      const result = await improveGoal(input.context);
      return { result: result.result, meta: result.meta };
    }
    case "callout_candidates": {
      const result = await suggestCallouts(input.context);
      return { result: result.result, meta: result.meta };
    }
    case "commitment_candidates": {
      const result = await suggestCommitments(input.context);
      return { result: result.result, meta: result.meta };
    }
    case "session_review": {
      const result = await reviewCompletedSession(session!);
      return { result: result.result, meta: result.meta };
    }
  }
}

async function processOne() {
  if (processing) return;
  processing = true;
  try {
    const job = await prisma.aiJob.findFirst({
      where: { status: "queued", runAt: { lte: new Date() } },
      orderBy: { createdAt: "asc" },
      include: { suggestion: true },
    });
    if (!job) return;
    const claimed = await prisma.aiJob.updateMany({
      where: { id: job.id, status: "queued" },
      data: { status: "running", attempts: { increment: 1 } },
    });
    if (!claimed.count) return;
    try {
      const completed = await runSuggestion(job.suggestion);
      const suggestion = await prisma.$transaction(async (tx) => {
        const updated = await tx.aiSuggestion.update({
          where: { id: job.suggestionId },
          data: {
            result: completed.result as Prisma.InputJsonValue,
            provider: completed.meta.provider,
            modelId: completed.meta.modelId,
            promptVersion: completed.meta.promptVersion,
            schemaVersion: completed.meta.schemaVersion,
            latencyMs: completed.meta.latencyMs,
            inputTokens: completed.meta.inputTokens,
            outputTokens: completed.meta.outputTokens,
          },
        });
        await tx.aiJob.update({
          where: { id: job.id },
          data: { status: "completed", error: null },
        });
        if (updated.suggestionType === "session_review")
          await tx.kytSession.update({
            where: { id: updated.sessionId },
            data: { review: updated.result as Prisma.InputJsonValue },
          });
        return updated;
      });
      const eventSuggestion = {
        id: suggestion.id,
        round: suggestion.round,
        suggestionType: suggestion.suggestionType,
        status: suggestion.status,
        result: suggestion.result,
        modelId: suggestion.modelId,
        createdAt: suggestion.createdAt.toISOString(),
      };
      await publishSession(
        suggestion.sessionId,
        suggestion.suggestionType === "session_review" ? "review.created" : "ai.suggestion-created",
        suggestion.suggestionType === "session_review"
          ? { review: suggestion.result }
          : {
              key: job.lockKey,
              round: suggestion.round,
              itemId: (suggestion.inputSnapshot as Record<string, unknown>).itemId,
              suggestion: eventSuggestion,
            },
      );
    } catch (error) {
      const internal = error instanceof Error ? error.message : "AI work failed";
      await prisma.aiJob.update({
        where: { id: job.id },
        data: { status: "failed", error: internal },
      });
      await publishSession(job.suggestion.sessionId, "ai.suggestion-failed", {
        key: job.lockKey,
        round: job.suggestion.round,
        itemId: (job.suggestion.inputSnapshot as Record<string, unknown>).itemId,
        error: "AI assistance could not complete this request. Please retry.",
      });
    }
  } finally {
    processing = false;
  }
}

export function startAiWorker() {
  const reconcile = () =>
    prisma.aiJob
      .updateMany({
        where: {
          status: "running",
          updatedAt: { lt: new Date(Date.now() - env.OPENAI_TIMEOUT_MS - 60_000) },
        },
        data: { status: "queued", runAt: new Date() },
      })
      .catch(console.error);
  reconcile();
  const timer = setInterval(() => processOne().catch(console.error), 1_000);
  const reconcileTimer = setInterval(reconcile, 60_000);
  timer.unref?.();
  reconcileTimer.unref?.();
}
