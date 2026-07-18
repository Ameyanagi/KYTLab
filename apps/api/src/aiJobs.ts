import { resolve } from "node:path";
import type { Prisma, AiSuggestion } from "@prisma/client";
import type { SessionState } from "@kytlab/shared";
import { prisma } from "./prisma";
import { env } from "./env";
import { PublicError } from "./http";
import { getStoredFile } from "./storage";
import { publishSession } from "./realtime";
import {
  improveGoal,
  improveMeasure,
  reviewCompletedSession,
  reviewHazard,
  reviewRound,
  suggestCallouts,
} from "./openai";

type SuggestionType =
  | "round_review"
  | "hazard_review"
  | "measure_rewrite"
  | "goal_rewrite"
  | "callout_candidates"
  | "session_review";
type EnqueueInput = {
  sessionId: string;
  round: 1 | 3 | 4;
  type: SuggestionType;
  actorId: string;
  lockKey: string;
  snapshot: Prisma.InputJsonValue;
};
let processing = false;

export async function enqueueAiSuggestion(input: EnqueueInput) {
  return prisma.$transaction(async (tx) => {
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
        promptVersion: "kyt-en-v2-concise",
        schemaVersion: "2",
        triggeredById: input.actorId,
      },
    });
    await tx.aiJob.create({ data: { suggestionId: suggestion.id, lockKey: input.lockKey } });
    return suggestion;
  });
}

async function imageDataUrl(imageUrl: string | undefined) {
  if (!imageUrl) return undefined;
  if (imageUrl.startsWith("/api/files/")) {
    const file = await getStoredFile(imageUrl.split("/").pop()!);
    return file
      ? `data:${file.contentType};base64,${Buffer.from(file.bytes).toString("base64")}`
      : undefined;
  }
  if (imageUrl === "/worksite-realistic.webp") {
    const file = Bun.file(resolve(import.meta.dir, "../../web/public/worksite-realistic.webp"));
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
      const hazard = input.hazard as { body: string };
      const result = await reviewHazard(
        hazard,
        session!.scenario,
        await imageDataUrl(session?.scenario.imageUrl),
      );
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
