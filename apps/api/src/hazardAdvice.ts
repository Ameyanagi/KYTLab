import type { SessionState } from "@kytlab/shared";
import type { Prisma } from "@prisma/client";
import { Elysia } from "elysia";

import type { EnqueueInput } from "./aiJobs";
import { PublicError } from "./http";

export type AiAdviceScope = "danger" | "round";

type Workflow = {
  mode?: string;
  workflowVersion?: number;
};

export function requireAiAdviceScope(workflow: Workflow, scope: AiAdviceScope) {
  if (workflow.mode === "daily" && workflow.workflowVersion === 2 && scope === "round")
    throw new PublicError(
      409,
      "Round-wide optional AI advice is not available for Daily one-danger practice. Ask for advice on the saved danger instead.",
    );
}

export const hazardAdviceSelect = {
  id: true,
  body: true,
  cause: true,
  phenomenon: true,
  updatedAt: true,
  hazardFactor: true,
  accidentType: true,
  incidentType: true,
  unsafeCondition: true,
  unsafeAction: true,
  annotation: {
    select: {
      id: true,
      round: true,
      xRatio: true,
      yRatio: true,
      label: true,
      updatedAt: true,
    },
  },
  session: {
    select: {
      mode: true,
      workflowVersion: true,
      task: {
        select: {
          id: true,
          title: true,
          situation: true,
          background: true,
          location: true,
          people: true,
          tools: true,
          notes: true,
          imageUrl: true,
          imageStatus: true,
          imageError: true,
          imageVersion: true,
        },
      },
    },
  },
} satisfies Prisma.HazardSelect;

export type HazardAdviceRecord = Prisma.HazardGetPayload<{
  select: typeof hazardAdviceSelect;
}>;

export type HazardAdviceTarget = {
  id: string;
  body: string;
  cause: string | null;
  phenomenon: string | null;
  updatedAt: string;
  incidentType: string | null;
  hazardFactor: string;
  unsafeState: string;
  unsafeAction: string;
  annotation: {
    id: string;
    round: number;
    xRatio: number;
    yRatio: number;
    label: string;
    updatedAt: string;
  } | null;
};

export type HazardAdviceSnapshot = {
  itemId: string;
  workflow: {
    mode: "standard" | "daily";
    workflowVersion: 1 | 2;
  };
  scenario: SessionState["scenario"];
  hazard: HazardAdviceTarget;
};

const imageStatus = (value: string): SessionState["scenario"]["imageStatus"] => {
  if (value === "generating" || value === "ready" || value === "failed") return value;
  return "pending";
};

export function buildHazardAdviceSnapshot(record: HazardAdviceRecord): HazardAdviceSnapshot {
  const task = record.session.task;
  return {
    itemId: record.id,
    workflow: {
      mode: record.session.mode === "daily" ? "daily" : "standard",
      workflowVersion: record.session.workflowVersion === 2 ? 2 : 1,
    },
    scenario: {
      id: task.id,
      title: task.title,
      situation: task.situation,
      background: task.background,
      location: task.location,
      people: task.people,
      tools: task.tools,
      notes: task.notes,
      imageUrl: task.imageUrl ?? "/worksite-realistic.webp",
      imageStatus: imageStatus(task.imageStatus),
      imageError: task.imageError,
      imageVersion: task.imageVersion,
    },
    hazard: {
      id: record.id,
      body: record.body,
      cause: record.cause,
      phenomenon: record.phenomenon,
      updatedAt: record.updatedAt.toISOString(),
      incidentType: record.accidentType || record.incidentType || null,
      hazardFactor: record.hazardFactor,
      unsafeState: record.unsafeCondition,
      unsafeAction: record.unsafeAction,
      annotation: record.annotation
        ? {
            id: record.annotation.id,
            round: record.annotation.round,
            xRatio: record.annotation.xRatio,
            yRatio: record.annotation.yRatio,
            label: record.annotation.label,
            updatedAt: record.annotation.updatedAt.toISOString(),
          }
        : null,
    },
  };
}

type AdviceAccess = { session: Workflow };
type AdviceUser = { id: string };

export interface AiAdviceRouteDependencies {
  requireUser(request: Request): Promise<AdviceUser>;
  sessionAccess(sessionId: string, userId: string, mode: "write"): Promise<AdviceAccess>;
  rateLimit(key: string, limit: number): Promise<unknown>;
  aiAvailable: boolean;
  getRoundSnapshot(
    sessionId: string,
    userId: string,
  ): Promise<{ round: number; snapshot: Prisma.InputJsonValue }>;
  findHazard(sessionId: string, hazardId: string): Promise<HazardAdviceRecord | null>;
  enqueueRound(input: EnqueueInput): Promise<{ id: string }>;
  enqueueDanger(input: EnqueueInput): Promise<{ id: string }>;
  publish(sessionId: string, type: string, payload: unknown): Promise<unknown>;
}

const aiInput = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;

export function createAiAdviceRoutes(dependencies: AiAdviceRouteDependencies) {
  return new Elysia({ name: "ai-advice-routes" })
    .post("/api/sessions/:id/ai/review", async ({ request, params }) => {
      const user = await dependencies.requireUser(request);
      const access = await dependencies.sessionAccess(params.id, user.id, "write");
      requireAiAdviceScope(access.session, "round");
      await dependencies.rateLimit(`ai:${user.id}`, 10);
      if (!dependencies.aiAvailable)
        throw new PublicError(
          503,
          "AI assistance is unavailable because OpenAI is not configured.",
        );
      const { round, snapshot } = await dependencies.getRoundSnapshot(params.id, user.id);
      if (![1, 3, 4].includes(round))
        throw new PublicError(400, "AI round review is available in Rounds 1, 3, and 4.");
      const lockKey = `review:${params.id}:round:${round}`;
      const suggestion = await dependencies.enqueueRound({
        sessionId: params.id,
        round: round as 1 | 3 | 4,
        type: "round_review",
        actorId: user.id,
        lockKey,
        snapshot,
        expectedV2Round: round as 1 | 3 | 4,
      });
      await dependencies.publish(params.id, "ai.suggestion-pending", { key: lockKey, round });
      return { suggestionId: suggestion.id, status: "pending" };
    })
    .post("/api/sessions/:id/ai/hazards/:hazardId", async ({ request, params }) => {
      const user = await dependencies.requireUser(request);
      const access = await dependencies.sessionAccess(params.id, user.id, "write");
      requireAiAdviceScope(access.session, "danger");
      await dependencies.rateLimit(`ai:${user.id}`, 10);
      if (!dependencies.aiAvailable)
        throw new PublicError(
          503,
          "AI assistance is unavailable because OpenAI is not configured.",
        );
      const hazard = await dependencies.findHazard(params.id, params.hazardId);
      if (!hazard) throw new PublicError(404, "Saved danger not found in this training session.");
      const lockKey = `review:${params.id}:hazard:${hazard.id}`;
      const suggestion = await dependencies.enqueueDanger({
        sessionId: params.id,
        round: 1,
        type: "hazard_review",
        actorId: user.id,
        lockKey,
        snapshot: aiInput(buildHazardAdviceSnapshot(hazard)),
      });
      await dependencies.publish(params.id, "ai.suggestion-pending", {
        key: lockKey,
        round: 1,
        itemId: hazard.id,
      });
      return { suggestionId: suggestion.id, status: "pending" };
    });
}
