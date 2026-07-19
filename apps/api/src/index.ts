import { cors } from "@elysiajs/cors";
import {
  actionGoalCreateSchema,
  buildCanonicalHazardSentence,
  buildCommitmentText,
  commitmentCreateSchema,
  commitmentUpdateSchema,
  gateForCompletion,
  gateForRound,
  getNextWorkflowRound,
  getWorkflowSequence,
  hazardCreateSchema,
  type ImageGenerationRequest,
  legacyStructuredHazardCreateSchema,
  measureCreateSchema,
  normalizeCheckCall,
  practicalActionCreateSchema,
  practicalActionUpdateSchema,
  type Round,
  ratioSchema,
  type SessionMode,
  sessionCreateSchema,
  sessionJoinSchema,
  structuredHazardCreateSchema,
  type WorkflowVersion,
} from "@kytlab/shared";
import type { Prisma } from "@prisma/client";
import { Elysia, t } from "elysia";
import { z } from "zod";
import {
  lockedSessionAccess,
  requireUser,
  sessionAccess,
  sessionMutation,
  taskAccess,
  teamAccess,
} from "./access";
import {
  decideAiSuggestionInTransaction,
  enqueueActiveAiSuggestion,
  enqueueAiSuggestion,
  startAiWorker,
} from "./aiJobs";
import { auth, repairStarterTeamForUserId } from "./auth";
import { hydrateSession } from "./domain";
import { env } from "./env";
import { createAiAdviceRoutes, hazardAdviceSelect } from "./hazardAdvice";
import { PublicError, requireValue } from "./http";
import { enqueueImage, startImageWorker } from "./jobs";
import { prisma } from "./prisma";
import { rateLimit } from "./rateLimit";
import {
  onlineUsers,
  publishSession,
  publishTypedSession,
  redisReady,
  refreshPresence,
  registerSocket,
  unregisterSocket,
} from "./realtime";
import { deleteStoredFile, getStoredFile, putStoredFile, storageReady } from "./storage";
import { readTaskSourceImageUpload, taskSourceImageObjectKey } from "./taskSourceImage";
import { serializable } from "./transactions";

const origins = env.WEB_ORIGIN;
const safeTitle = (value: string) => value.trim().slice(0, 200);
const shareToken = () =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(18))).toString("base64url");
const markerFields = {
  xRatio: ratioSchema.optional(),
  yRatio: ratioSchema.optional(),
};
const markerRequestIsValid = (value: {
  annotationId?: string | null;
  xRatio?: number;
  yRatio?: number;
}) => {
  const hasX = value.xRatio !== undefined;
  const hasY = value.yRatio !== undefined;
  return hasX === hasY && !(value.annotationId && hasX);
};
const legacyHazardCreateRequestSchema = hazardCreateSchema
  .extend(markerFields)
  .refine(markerRequestIsValid, "Choose an existing marker or provide both marker coordinates.");
const structuredHazardCreateRequestSchema = z
  .union([
    structuredHazardCreateSchema.extend(markerFields),
    legacyStructuredHazardCreateSchema.extend(markerFields),
  ])
  .refine(markerRequestIsValid, "Choose an existing marker or provide both marker coordinates.");
const legacyHazardUpdateRequestSchema = hazardCreateSchema
  .extend({
    ...markerFields,
    expectedUpdatedAt: z.string().datetime().optional(),
    expectedAnnotationUpdatedAt: z.string().datetime().nullish(),
  })
  .strict()
  .partial()
  .refine((value) => Object.keys(value).length > 0, "At least one hazard field is required.")
  .refine(markerRequestIsValid, "Choose an existing marker or provide both marker coordinates.");
const structuredHazardUpdateRequestSchema = z
  .object({
    annotationId: z.string().min(1).nullish(),
    body: z.string().trim().min(1).max(1000).optional(),
    cause: z.string().trim().min(1).max(500).optional(),
    phenomenon: z.string().trim().min(1).max(1000).optional(),
    ...markerFields,
    expectedUpdatedAt: z.string().datetime().optional(),
    expectedAnnotationUpdatedAt: z.string().datetime().nullish(),
  })
  .refine(
    (value) =>
      value.body !== undefined ||
      value.cause !== undefined ||
      value.phenomenon !== undefined ||
      value.annotationId !== undefined ||
      value.xRatio !== undefined,
    "At least one danger field is required.",
  )
  .refine(
    (value) =>
      value.body !== undefined ||
      (value.cause === undefined && value.phenomenon === undefined) ||
      (value.cause !== undefined && value.phenomenon !== undefined),
    "Update the whole danger sentence or both legacy fields.",
  )
  .refine(markerRequestIsValid, "Choose an existing marker or provide both marker coordinates.");
const legacyDateSchema = z
  .string()
  .trim()
  .refine((value) => !Number.isNaN(Date.parse(value)), "Enter a valid date.");
const legacyMeasureCreateRequestSchema = measureCreateSchema.extend({
  title: z.string().trim().min(1).max(300),
  detail: z.string().trim().max(1000).default(""),
  category: z.string().trim().max(30).default("other"),
  owner: z.string().trim().max(200).nullish(),
  dueDate: legacyDateSchema.nullish(),
});
const legacyMeasureUpdateRequestSchema = legacyMeasureCreateRequestSchema
  .omit({ hazardId: true })
  .partial()
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one countermeasure field is required.",
  );
const legacyGoalCreateRequestSchema = actionGoalCreateSchema.extend({
  callout: z.string().trim().max(200).default(""),
  dueDate: legacyDateSchema.nullish(),
});
const legacyGoalUpdateRequestSchema = legacyGoalCreateRequestSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, "At least one goal field is required.");
const publish = (sessionId: string, type: string, payload: unknown) =>
  publishSession(sessionId, type, payload).catch((error) =>
    console.warn("Realtime publish failed", error),
  );
const publishTeamCallReset = (sessionId: string, revision: number) =>
  publishTypedSession(sessionId, "team-call.reset", {
    completedAt: null,
    revision,
  }).catch((error) => console.warn("Realtime publish failed", error));
const sessionSnapshot = async (sessionId: string, userId: string) =>
  hydrateSession(sessionId, userId, await onlineUsers(sessionId));
const transactionSessionSnapshot = (
  tx: Prisma.TransactionClient,
  sessionId: string,
  userId: string,
) => hydrateSession(sessionId, userId, [], tx);
const aiInput = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const safeAiSession = (session: Awaited<ReturnType<typeof sessionSnapshot>>) => {
  const { shareToken: _shareToken, viewer: _viewer, ...safe } = session;
  return safe;
};
const asRecord = (value: unknown): Record<string, unknown> =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
const asRecords = (value: unknown) => (Array.isArray(value) ? value.map(asRecord) : []);
const asStrings = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
const text = (value: unknown) => (typeof value === "string" ? value : "");
function roundReviewUi(round: number, value: unknown) {
  const result = asRecord(value);
  if (round === 1)
    return {
      summary: text(result.summary),
      suggestions: asRecords(result.missing_hazards).map((item) => ({
        title: text(item.title),
        reason: text(item.reason),
        riskLevel: text(item.risk_level),
      })),
      questions: asStrings(result.questions),
    };
  if (round === 3)
    return {
      summary: text(result.improvement_summary),
      suggestions: asRecords(result.additional_measures).map((item) => ({
        title: text(item.title),
        reason: text(item.effect),
        riskLevel: text(item.difficulty),
      })),
      questions: asRecords(result.weak_measures).map(
        (item) => `${text(item.measure)}: ${text(item.reason)}`,
      ),
    };
  return {
    summary: text(result.feedback),
    suggestions: [
      {
        title: "Suggested goal",
        reason: text(result.rewrite),
        riskLevel: result.is_specific === true ? "low" : "medium",
      },
      {
        title: "Suggested callout",
        reason: text(result.pointing_calling_suggestion),
        riskLevel: "low",
      },
    ],
    questions: [],
  };
}

type SessionWorkflow = { mode: SessionMode; workflowVersion: WorkflowVersion };
type SessionStage = SessionWorkflow & { currentRound: number };
const sessionWorkflow = (value: { mode?: string; workflowVersion?: number }): SessionWorkflow => ({
  mode: value.mode === "daily" ? "daily" : "standard",
  workflowVersion: value.workflowVersion === 2 ? 2 : 1,
});
const sessionStage = (value: {
  currentRound: number;
  mode?: string;
  workflowVersion?: number;
}): SessionStage => ({ ...sessionWorkflow(value), currentRound: value.currentRound });
const isDailyV2 = (value: SessionWorkflow) => value.mode === "daily" && value.workflowVersion === 2;
const requireV2Stage = (value: SessionStage, round: Round, message: string) => {
  if (value.workflowVersion === 2 && value.currentRound !== round)
    throw new PublicError(409, message);
};
const requireV2FinalStage = (value: SessionStage) => {
  if (value.workflowVersion === 2 && value.currentRound !== 4)
    throw new PublicError(409, "Reach the team commitment step before continuing.");
};
const resetTeamCall = (tx: Prisma.TransactionClient, sessionId: string) =>
  tx.kytSession.update({
    where: { id: sessionId },
    data: { teamCallCompletedAt: null, teamCallRevision: { increment: 1 } },
    select: { teamCallRevision: true },
  });
const rejectDailyRoute = (workflow: SessionWorkflow, message: string) => {
  if (isDailyV2(workflow)) throw new PublicError(409, message);
};
const workedExampleHazardParts = (value: string) => {
  const separator = value.indexOf(",");
  if (separator < 0)
    return {
      cause: value.trim(),
      phenomenon: "a worker could be injured",
    };
  return {
    cause: value.slice(0, separator).trim(),
    phenomenon: value
      .slice(separator + 1)
      .trim()
      .replace(/^(?:and|causing)\s+/i, ""),
  };
};

async function createTrainingSession(
  userId: string,
  taskId: string,
  teamId: string,
  title: string | undefined,
) {
  await teamAccess(teamId, userId);
  const task = await taskAccess(taskId, userId);
  if (task.imageStatus !== "ready")
    throw new PublicError(
      409,
      "Wait until the worksite illustration is ready before starting a session.",
    );
  return prisma.kytSession.create({
    data: {
      title: safeTitle(title || task.title),
      taskId,
      teamId,
      mode: "standard",
      workflowVersion: 2,
      shareToken: shareToken(),
      participants: { create: { userId, role: "facilitator" } },
    },
  });
}

async function hazardPayload(sessionId: string, hazardId: string) {
  const hazard = await prisma.hazard.findFirstOrThrow({
    where: { id: hazardId, sessionId },
    include: { votes: true, hazardPoint: true },
  });
  return {
    id: hazard.id,
    annotationId: hazard.annotationId,
    body: hazard.body,
    cause: hazard.cause,
    phenomenon: hazard.phenomenon,
    hazardFactor: hazard.hazardFactor,
    accidentType: hazard.accidentType || hazard.incidentType,
    unsafeState: hazard.unsafeCondition,
    unsafeAction: hazard.unsafeAction,
    authorId: hazard.authorId,
    voterIds: hazard.votes.map((vote) => vote.voterId),
    isKey: Boolean(hazard.hazardPoint),
    severity: hazard.hazardPoint?.severity ?? null,
    likelihood: hazard.hazardPoint?.likelihood ?? null,
    createdAt: hazard.createdAt.toISOString(),
    updatedAt: hazard.updatedAt.toISOString(),
  };
}

const app = new Elysia()
  .use(
    cors({
      origin: origins,
      credentials: true,
      methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization"],
    }),
  )
  .onError(({ code, error, set }) => {
    if (error instanceof PublicError) {
      set.status = error.status;
      return { error: error.message };
    }
    if (code === "VALIDATION") {
      set.status = 400;
      return {
        error: "Please check the submitted information.",
        issues: "all" in error ? error.all : undefined,
      };
    }
    if (code === "NOT_FOUND") {
      set.status = 404;
      return { error: "Route not found." };
    }
    const correlationId = crypto.randomUUID().slice(0, 8);
    console.error(`[${correlationId}]`, error);
    set.status = 500;
    return { error: "Something went wrong. Please try again.", correlationId };
  })
  .all("/api/auth/*", ({ request }) => auth.handler(request))
  .get("/healthz", () => ({ ok: true, service: "kytlab-api" }))
  .get("/readyz", async ({ set }) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      const [redis, storage] = await Promise.all([redisReady(), storageReady()]);
      if (!redis || !storage) set.status = 503;
      return { ok: redis && storage, postgres: true, redis, storage };
    } catch {
      set.status = 503;
      return { ok: false, postgres: false, redis: false, storage: false };
    }
  })
  .get("/api/me", async ({ request }) => ({ user: await requireUser(request) }))
  .get("/api/dashboard", async ({ request }) => {
    const user = await requireUser(request);
    await repairStarterTeamForUserId(user.id);
    const [memberships, tasks, sessions] = await Promise.all([
      prisma.teamMember.findMany({
        where: { userId: user.id },
        include: { team: { include: { _count: { select: { members: true } } } } },
        orderBy: { createdAt: "asc" },
      }),
      prisma.task.findMany({
        where: { creatorId: user.id, deletedAt: null },
        select: {
          id: true,
          title: true,
          situation: true,
          imageUrl: true,
          imageStatus: true,
          imageVersion: true,
          sourceImageUrl: true,
          sourceImageName: true,
          sourceImageVersion: true,
          imageGenerationMode: true,
          visualStyle: true,
          createdAt: true,
          updatedAt: true,
          _count: { select: { sessions: true } },
        },
        orderBy: { updatedAt: "desc" },
        take: 10,
      }),
      prisma.kytSession.findMany({
        where: { team: { members: { some: { userId: user.id } } } },
        include: { team: true, task: true, _count: { select: { participants: true } } },
        orderBy: { updatedAt: "desc" },
        take: 10,
      }),
    ]);
    return {
      user: { id: user.id, name: user.name, email: user.email },
      teams: memberships.map((item) => ({
        id: item.teamId,
        name: item.team.name,
        role: item.role,
        memberCount: item.team._count.members,
      })),
      tasks: tasks.map((task) => ({
        id: task.id,
        title: task.title,
        situation: task.situation,
        imageUrl: task.imageUrl,
        imageStatus: task.imageStatus,
        imageVersion: task.imageVersion,
        sourceImageUrl: task.sourceImageUrl,
        sourceImageName: task.sourceImageName,
        sourceImageVersion: task.sourceImageVersion,
        imageGenerationMode: task.imageGenerationMode,
        visualStyle: task.visualStyle,
        sessionCount: task._count.sessions,
        createdAt: task.createdAt.toISOString(),
        updatedAt: task.updatedAt.toISOString(),
      })),
      sessions: sessions.map((session) => ({
        id: session.id,
        title: session.title,
        teamName: session.team.name,
        taskTitle: session.task.title,
        currentRound: session.currentRound,
        mode: session.mode === "daily" ? "daily" : "standard",
        workflowVersion: session.workflowVersion === 2 ? 2 : 1,
        status: session.status,
        participantCount: session._count.participants,
        completedAt: session.completedAt?.toISOString() ?? null,
        teamCallCompletedAt: session.teamCallCompletedAt?.toISOString() ?? null,
        updatedAt: session.updatedAt.toISOString(),
      })),
    };
  })
  .get("/api/teams", async ({ request }) => {
    const user = await requireUser(request);
    await repairStarterTeamForUserId(user.id);
    return prisma.team.findMany({
      where: { members: { some: { userId: user.id } } },
      include: {
        members: { include: { user: { select: { id: true, name: true, email: true } } } },
      },
      orderBy: { name: "asc" },
    });
  })
  .post(
    "/api/teams",
    async ({ request, body }) => {
      const user = await requireUser(request);
      return prisma.team.create({
        data: { name: body.name.trim(), members: { create: { userId: user.id, role: "owner" } } },
        include: { members: true },
      });
    },
    { body: t.Object({ name: t.String({ minLength: 1, maxLength: 100 }) }) },
  )
  .post(
    "/api/teams/:id/members",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      await teamAccess(params.id, user.id, true);
      await rateLimit(`team-member:${user.id}`, 10);
      const invited = requireValue(
        await prisma.user.findUnique({ where: { email: body.email.toLowerCase().trim() } }),
        404,
        "No registered user has that email address.",
      );
      const existing = await prisma.teamMember.findUnique({
        where: { teamId_userId: { teamId: params.id, userId: invited.id } },
      });
      const member = await prisma.teamMember.upsert({
        where: { teamId_userId: { teamId: params.id, userId: invited.id } },
        update: {},
        create: { teamId: params.id, userId: invited.id, role: "member" },
      });
      return { added: !existing, member };
    },
    { body: t.Object({ email: t.String({ format: "email", maxLength: 320 }) }) },
  )
  .get("/api/teams/:id/members", async ({ request, params }) => {
    const user = await requireUser(request);
    await teamAccess(params.id, user.id);
    const team = requireValue(
      await prisma.team.findUnique({
        where: { id: params.id },
        select: {
          id: true,
          name: true,
          members: {
            select: {
              role: true,
              createdAt: true,
              user: { select: { id: true, name: true } },
            },
            orderBy: [{ role: "asc" }, { createdAt: "asc" }],
          },
        },
      }),
      404,
      "Team not found.",
    );
    const viewerMembership = await prisma.teamMember.findUniqueOrThrow({
      where: { teamId_userId: { teamId: team.id, userId: user.id } },
      select: { role: true },
    });
    return {
      id: team.id,
      name: team.name,
      viewerRole: viewerMembership.role,
      members: team.members.map((member) => ({
        id: member.user.id,
        name: member.user.name,
        role: member.role,
        isViewer: member.user.id === user.id,
      })),
    };
  })
  .delete("/api/teams/:id/members/:userId", async ({ request, params }) => {
    const user = await requireUser(request);
    await teamAccess(params.id, user.id, true);
    const membership = requireValue(
      await prisma.teamMember.findUnique({
        where: { teamId_userId: { teamId: params.id, userId: params.userId } },
      }),
      404,
      "Team member not found.",
    );
    if (membership.role === "owner")
      throw new PublicError(409, "An owner cannot be removed. Transfer ownership first.");
    await prisma.teamMember.delete({
      where: { teamId_userId: { teamId: params.id, userId: params.userId } },
    });
    return { removed: true };
  })
  .get("/api/tasks", async ({ request, query }) => {
    const user = await requireUser(request);
    const limit = Math.min(Number(query.limit ?? 10), 100);
    const offset = Math.max(Number(query.offset ?? 0), 0);
    const [items, total] = await Promise.all([
      prisma.task.findMany({
        where: { creatorId: user.id, deletedAt: null },
        select: {
          id: true,
          title: true,
          situation: true,
          background: true,
          location: true,
          people: true,
          tools: true,
          notes: true,
          imagePrompt: true,
          imageUrl: true,
          imageStatus: true,
          imageError: true,
          imageVersion: true,
          sourceImageUrl: true,
          sourceImageName: true,
          sourceImageVersion: true,
          imageGenerationMode: true,
          visualStyle: true,
          createdAt: true,
          updatedAt: true,
        },
        orderBy: { updatedAt: "desc" },
        take: limit,
        skip: offset,
      }),
      prisma.task.count({ where: { creatorId: user.id, deletedAt: null } }),
    ]);
    return { items, total, limit, offset };
  })
  .post(
    "/api/tasks",
    async ({ request, body, set }) => {
      const user = await requireUser(request);
      if (!body.deferImageGeneration) await rateLimit(`image:${user.id}`, 3);
      const task = await prisma.task.create({
        data: {
          title: body.title.trim(),
          situation: body.situation.trim(),
          background: body.background?.trim() ?? "",
          location: body.location?.trim() ?? "",
          people: body.people?.trim() ?? "",
          tools: body.tools?.trim() ?? "",
          notes: body.notes?.trim() ?? "",
          visualStyle: body.visualStyle ?? "illustration",
          imagePrompt: "",
          imageStatus: body.deferImageGeneration ? "failed" : "pending",
          imageError: body.deferImageGeneration
            ? "Scenario saved, but image preparation did not finish. Retry image generation."
            : null,
          shareToken: shareToken(),
          creatorId: user.id,
        },
      });
      if (!body.deferImageGeneration) {
        await enqueueImage(task.id);
        set.status = 202;
      } else set.status = 201;
      return task;
    },
    {
      body: t.Object({
        title: t.String({ minLength: 1, maxLength: 200 }),
        situation: t.String({ minLength: 1, maxLength: 3000 }),
        background: t.Optional(t.String({ maxLength: 3000 })),
        location: t.Optional(t.String({ maxLength: 500 })),
        people: t.Optional(t.String({ maxLength: 500 })),
        tools: t.Optional(t.String({ maxLength: 1000 })),
        notes: t.Optional(t.String({ maxLength: 2000 })),
        deferImageGeneration: t.Optional(t.Boolean()),
        visualStyle: t.Optional(
          t.Union([
            t.Literal("illustration"),
            t.Literal("photorealistic"),
            t.Literal("training_render"),
          ]),
        ),
      }),
    },
  )
  .get("/api/tasks/:id", async ({ request, params }) => {
    const user = await requireUser(request);
    const task = await taskAccess(params.id, user.id);
    const { sourceImageKey: _sourceImageKey, ...safeTask } = task;
    return {
      ...safeTask,
      sessions: await prisma.kytSession.findMany({
        where: { taskId: task.id },
        include: { team: true },
        orderBy: { createdAt: "desc" },
      }),
    };
  })
  .get(
    "/api/tasks/:id/shared",
    async ({ request, params, query }) => {
      await requireUser(request);
      const task = requireValue(
        await prisma.task.findFirst({
          where: { id: params.id, shareToken: query.token, deletedAt: null },
        }),
        404,
        "Shared training scenario not found.",
      );
      const {
        shareToken: _shareToken,
        creatorId: _creatorId,
        sourceImageKey: _sourceImageKey,
        sourceImageUrl: _sourceImageUrl,
        sourceImageName: _sourceImageName,
        sourceImageMimeType: _sourceImageMimeType,
        sourceImageSizeBytes: _sourceImageSizeBytes,
        sourceImageVersion: _sourceImageVersion,
        ...shared
      } = task;
      return {
        ...shared,
        imageUrl: shared.imageUrl
          ? `${shared.imageUrl}?t=${encodeURIComponent(query.token)}`
          : null,
        shared: true,
      };
    },
    { query: t.Object({ token: t.String({ minLength: 8, maxLength: 200 }) }) },
  )
  .patch(
    "/api/tasks/:id",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      await taskAccess(params.id, user.id);
      return prisma.task.update({
        where: { id: params.id },
        data: Object.fromEntries(
          Object.entries(body)
            .filter(([, value]) => value !== undefined)
            .map(([key, value]) => [key, typeof value === "string" ? value.trim() : value]),
        ),
      });
    },
    {
      body: t.Partial(
        t.Object({
          title: t.String({ minLength: 1, maxLength: 200 }),
          situation: t.String({ minLength: 1, maxLength: 3000 }),
          background: t.String({ maxLength: 3000 }),
          location: t.String({ maxLength: 500 }),
          people: t.String({ maxLength: 500 }),
          tools: t.String({ maxLength: 1000 }),
          notes: t.String({ maxLength: 2000 }),
          visualStyle: t.Union([
            t.Literal("illustration"),
            t.Literal("photorealistic"),
            t.Literal("training_render"),
          ]),
        }),
      ),
    },
  )
  .delete("/api/tasks/:id", async ({ request, params }) => {
    const user = await requireUser(request);
    await taskAccess(params.id, user.id);
    if (await prisma.kytSession.count({ where: { taskId: params.id } }))
      return prisma.task.update({ where: { id: params.id }, data: { deletedAt: new Date() } });
    return prisma.task.delete({ where: { id: params.id } });
  })
  .post(
    "/api/tasks/:id/duplicate",
    async ({ request, params, query }) => {
      const user = await requireUser(request);
      const source = query.token
        ? requireValue(
            await prisma.task.findFirst({
              where: { id: params.id, shareToken: query.token, deletedAt: null },
            }),
            404,
            "Shared training scenario not found.",
          )
        : await taskAccess(params.id, user.id);
      const storedImageKey = source.imageUrl?.startsWith("/api/files/")
        ? source.imageUrl.slice("/api/files/".length).split("?", 1)[0]
        : null;
      const duplicate = await prisma.task.create({
        data: {
          title: `${source.title} (copy)`,
          situation: source.situation,
          background: source.background,
          location: source.location,
          people: source.people,
          tools: source.tools,
          notes: source.notes,
          imagePrompt: source.imagePrompt,
          imageUrl: storedImageKey ? null : source.imageUrl,
          imageStatus: storedImageKey ? "pending" : source.imageStatus,
          imageVersion: storedImageKey ? 0 : source.imageVersion,
          imageGenerationMode: "prompt",
          visualStyle: source.visualStyle,
          shareToken: shareToken(),
          creatorId: user.id,
        },
      });
      if (!storedImageKey) return duplicate;
      try {
        const storedImage = await getStoredFile(storedImageKey);
        if (!storedImage) throw new Error("The source illustration file is unavailable.");
        const imageVersion = 1;
        const duplicateImageKey = `task-${duplicate.id}-v${imageVersion}.png`;
        await putStoredFile(
          duplicateImageKey,
          storedImage.bytes,
          storedImage.contentType || "image/png",
        );
        return prisma.task.update({
          where: { id: duplicate.id },
          data: {
            imageUrl: `/api/files/${duplicateImageKey}`,
            imageStatus: "ready",
            imageError: null,
            imageVersion,
          },
        });
      } catch (error) {
        console.warn("Could not copy task illustration", error);
        return prisma.task.update({
          where: { id: duplicate.id },
          data: {
            imageStatus: "failed",
            imageError: "The illustration could not be copied. Generate a new illustration.",
          },
        });
      }
    },
    { query: t.Object({ token: t.Optional(t.String({ minLength: 8, maxLength: 200 })) }) },
  )
  .post("/api/tasks/:id/source-image", async ({ request, params, set }) => {
    const user = await requireUser(request);
    await taskAccess(params.id, user.id);
    await rateLimit(`source-image-upload:${user.id}`, 10);
    const earlyActive = await prisma.imageJob.findFirst({
      where: { taskId: params.id, status: { in: ["queued", "running"] } },
      select: { id: true },
    });
    if (earlyActive)
      throw new PublicError(409, "Wait for the current illustration generation to finish.");
    const uploaded = await readTaskSourceImageUpload(request);
    const sourceImageKey = taskSourceImageObjectKey(params.id, uploaded.extension);
    const sourceImageUrl = `/api/files/${sourceImageKey}`;
    await putStoredFile(sourceImageKey, uploaded.bytes, uploaded.contentType);
    let previousSourceImageKey: string | null = null;
    try {
      const updated = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "Task" WHERE "id" = ${params.id} FOR UPDATE`;
        const task = requireValue(
          await tx.task.findFirst({
            where: { id: params.id, creatorId: user.id, deletedAt: null },
          }),
          404,
          "Training scenario not found.",
        );
        const active = await tx.imageJob.findFirst({
          where: { taskId: params.id, status: { in: ["queued", "running"] } },
          select: { id: true },
        });
        if (active)
          throw new PublicError(409, "Wait for the current illustration generation to finish.");
        previousSourceImageKey = task.sourceImageKey;
        const sourceImageVersion = task.sourceImageVersion + 1;
        return tx.task.update({
          where: { id: task.id },
          data: {
            sourceImageKey,
            sourceImageUrl,
            sourceImageName: uploaded.fileName,
            sourceImageMimeType: uploaded.contentType,
            sourceImageSizeBytes: uploaded.bytes.byteLength,
            sourceImageVersion,
            imageGenerationMode: "source_image",
          },
          select: {
            id: true,
            imageUrl: true,
            imageStatus: true,
            imageError: true,
            imageVersion: true,
            sourceImageUrl: true,
            sourceImageName: true,
            sourceImageMimeType: true,
            sourceImageSizeBytes: true,
            sourceImageVersion: true,
            imageGenerationMode: true,
            updatedAt: true,
          },
        });
      });
      if (previousSourceImageKey && previousSourceImageKey !== sourceImageKey)
        deleteStoredFile(previousSourceImageKey).catch((error) =>
          console.warn("Could not remove replaced task source image", error),
        );
      set.status = 201;
      return updated;
    } catch (error) {
      await deleteStoredFile(sourceImageKey).catch(() => undefined);
      throw error;
    }
  })
  .delete("/api/tasks/:id/source-image", async ({ request, params }) => {
    const user = await requireUser(request);
    await taskAccess(params.id, user.id);
    const sourceImageKey = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Task" WHERE "id" = ${params.id} FOR UPDATE`;
      const task = requireValue(
        await tx.task.findFirst({
          where: { id: params.id, creatorId: user.id, deletedAt: null },
        }),
        404,
        "Training scenario not found.",
      );
      const active = await tx.imageJob.findFirst({
        where: { taskId: params.id, status: { in: ["queued", "running"] } },
        select: { id: true },
      });
      if (active)
        throw new PublicError(409, "Wait for the current illustration generation to finish.");
      await tx.task.update({
        where: { id: task.id },
        data: {
          sourceImageKey: null,
          sourceImageUrl: null,
          sourceImageName: null,
          sourceImageMimeType: null,
          sourceImageSizeBytes: null,
          sourceImageVersion: 0,
          imageGenerationMode: "prompt",
        },
      });
      return task.sourceImageKey;
    });
    if (sourceImageKey)
      await deleteStoredFile(sourceImageKey).catch((error) =>
        console.warn("Could not remove task source image", error),
      );
    return {
      id: params.id,
      sourceImageUrl: null,
      sourceImageName: null,
      sourceImageVersion: 0,
      imageGenerationMode: "prompt",
    };
  })
  .post(
    "/api/tasks/:id/generate-image",
    async ({ request, params, body, set }) => {
      const user = await requireUser(request);
      await taskAccess(params.id, user.id);
      await rateLimit(`image:${user.id}`, 3);
      const job = await enqueueImage(
        params.id,
        body?.mode ? (body as ImageGenerationRequest) : undefined,
      );
      set.status = 202;
      return { status: job.status, mode: job.generationMode, imageVersion: job.imageVersion };
    },
    {
      body: t.Optional(
        t.Union([
          t.Object({ mode: t.Literal("prompt") }),
          t.Object({
            mode: t.Literal("source_image"),
            sourceTaskId: t.String({ minLength: 1, maxLength: 200 }),
            sourceImageVersion: t.Integer({ minimum: 1 }),
          }),
        ]),
      ),
    },
  )
  .get("/api/sessions", async ({ request, query }) => {
    const user = await requireUser(request);
    const limit = Math.min(Number(query.limit ?? 10), 100);
    const offset = Math.max(Number(query.offset ?? 0), 0);
    const where = { team: { members: { some: { userId: user.id } } } };
    const [rows, total] = await Promise.all([
      prisma.kytSession.findMany({
        where,
        include: { team: true, task: true, _count: { select: { participants: true } } },
        orderBy: { updatedAt: "desc" },
        take: limit,
        skip: offset,
      }),
      prisma.kytSession.count({ where }),
    ]);
    const items = rows.map((session) => ({
      id: session.id,
      title: session.title,
      teamName: session.team.name,
      taskTitle: session.task.title,
      currentRound: session.currentRound,
      mode: session.mode === "daily" ? "daily" : "standard",
      workflowVersion: session.workflowVersion === 2 ? 2 : 1,
      status: session.status,
      participantCount: session._count.participants,
      completedAt: session.completedAt?.toISOString() ?? null,
      teamCallCompletedAt: session.teamCallCompletedAt?.toISOString() ?? null,
      updatedAt: session.updatedAt.toISOString(),
    }));
    return { items, total, limit, offset };
  })
  .post(
    "/api/sessions",
    async ({ request, body }) => {
      const parsed = sessionCreateSchema.safeParse(body);
      if (!parsed.success) throw new PublicError(400, "Please check the training session details.");
      const user = await requireUser(request);
      const created = await createTrainingSession(
        user.id,
        parsed.data.taskId,
        parsed.data.teamId,
        parsed.data.title,
      );
      return sessionSnapshot(created.id, user.id);
    },
    { body: t.Any() },
  )
  .get("/api/sessions/:id", async ({ request, params }) => {
    const user = await requireUser(request);
    await sessionAccess(params.id, user.id, "read");
    return sessionSnapshot(params.id, user.id);
  })
  .post(
    "/api/sessions/:id/join",
    async ({ request, params, body }) => {
      const parsed = sessionJoinSchema.safeParse(body);
      if (!parsed.success)
        throw new PublicError(400, "Only a valid invitation token may be submitted.");
      const user = await requireUser(request);
      const session = await serializable(async (tx) => {
        const rows = await tx.$queryRaw<
          Array<{ id: string; teamId: string; shareToken: string; status: string }>
        >`SELECT "id", "teamId", "shareToken", "status" FROM "KytSession" WHERE "id" = ${params.id} FOR UPDATE`;
        const locked = requireValue(rows[0], 404, "Training session not found.");
        if (locked.shareToken !== parsed.data.token)
          throw new PublicError(403, "This invitation link is invalid or expired.");
        if (locked.status !== "active")
          throw new PublicError(
            409,
            "This session is complete and no longer accepts participants.",
          );
        await tx.$executeRaw`INSERT INTO "TeamMember" ("id", "teamId", "userId", "role", "createdAt") VALUES (${crypto.randomUUID()}, ${locked.teamId}, ${user.id}, 'member', NOW()) ON CONFLICT ("teamId", "userId") DO NOTHING`;
        await tx.$executeRaw`INSERT INTO "Participant" ("id", "sessionId", "userId", "role", "createdAt") VALUES (${crypto.randomUUID()}, ${locked.id}, ${user.id}, 'member', NOW()) ON CONFLICT ("sessionId", "userId") DO NOTHING`;
        return locked;
      });
      await publish(session.id, "participant.joined", { userId: user.id });
      return sessionSnapshot(session.id, user.id);
    },
    { body: t.Any() },
  )
  .patch(
    "/api/sessions/:id/preparation/image",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const updated = await sessionMutation(
        params.id,
        user.id,
        "facilitate",
        {
          v2Rounds: [0],
          stageMessage: "Return to preparation before changing the illustration confirmation.",
        },
        async (tx) => {
          const session = requireValue(
            await tx.kytSession.findUnique({ where: { id: params.id }, include: { task: true } }),
            404,
            "Training session not found.",
          );
          if (body.confirmed && session.task.imageStatus !== "ready")
            throw new PublicError(
              409,
              "The illustration must be ready before it can be confirmed.",
            );
          return tx.kytSession.update({
            where: { id: params.id },
            data: { imageConfirmedAt: body.confirmed ? new Date() : null },
          });
        },
      );
      await publish(params.id, "preparation.image-confirmed", {
        confirmed: body.confirmed,
        confirmedAt: updated.imageConfirmedAt?.toISOString() ?? null,
      });
      return { imageConfirmedAt: updated.imageConfirmedAt };
    },
    { body: t.Object({ confirmed: t.Boolean() }) },
  )
  .put(
    "/api/sessions/:id/preparation/health/:userId",
    async ({ request, params, body }) => {
      const actor = await requireUser(request);
      const check = await sessionMutation(
        params.id,
        actor.id,
        "facilitate",
        { v2Rounds: [0], stageMessage: "Return to preparation before changing readiness." },
        async (tx) => {
          requireValue(
            await tx.participant.findUnique({
              where: { sessionId_userId: { sessionId: params.id, userId: params.userId } },
            }),
            404,
            "Participant not found in this session.",
          );
          return tx.participantHealthCheck.upsert({
            where: { sessionId_userId: { sessionId: params.id, userId: params.userId } },
            update: {
              fitForWork: body.fitForWork,
              ready: body.ready,
              note: body.note?.trim() ?? "",
              recordedById: actor.id,
              checkedAt: new Date(),
            },
            create: {
              sessionId: params.id,
              userId: params.userId,
              fitForWork: body.fitForWork,
              ready: body.ready,
              note: body.note?.trim() ?? "",
              recordedById: actor.id,
            },
          });
        },
      );
      await publish(params.id, "participant.health-changed", {
        userId: check.userId,
        fitForWork: check.fitForWork,
        ready: check.ready,
        note: check.note,
        checkedAt: check.checkedAt.toISOString(),
      });
      return check;
    },
    {
      body: t.Object({
        fitForWork: t.Boolean(),
        ready: t.Boolean(),
        note: t.Optional(t.String({ maxLength: 500 })),
      }),
    },
  )
  .post("/api/sessions/:id/start", async ({ request, params }) => {
    const user = await requireUser(request);
    const result = await sessionMutation(
      params.id,
      user.id,
      "facilitate",
      { v2Rounds: [0], stageMessage: "This training session has already started." },
      async (tx) => {
        const snapshot = await transactionSessionSnapshot(tx, params.id, user.id);
        const nextRound =
          (snapshot.workflowVersion ?? 1) === 2
            ? getNextWorkflowRound(
                snapshot.round,
                snapshot.mode ?? "standard",
                snapshot.workflowVersion ?? 1,
              )
            : 1;
        if (nextRound !== 1)
          throw new PublicError(409, "This training session has already started.");
        const gate = gateForRound(snapshot, nextRound);
        if (!gate.allowed) throw new PublicError(409, gate.reason);
        const updated = await tx.kytSession.update({
          where: { id: params.id },
          data: { currentRound: nextRound, startedAt: new Date() },
        });
        return { round: nextRound, startedAt: updated.startedAt };
      },
    );
    await publish(params.id, "round.changed", { round: result.round });
    return result;
  })
  .patch(
    "/api/sessions/:id/round",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const targetRound = body.round as Round;
      const result = await sessionMutation(params.id, user.id, "facilitate", {}, async (tx) => {
        const snapshot = await transactionSessionSnapshot(tx, params.id, user.id);
        let movedBackward = false;
        if ((snapshot.workflowVersion ?? 1) === 2) {
          const sequence = getWorkflowSequence(
            snapshot.mode ?? "standard",
            snapshot.workflowVersion ?? 1,
          );
          const currentIndex = sequence.indexOf(snapshot.round);
          const targetIndex = sequence.indexOf(targetRound);
          if (targetIndex < 0)
            throw new PublicError(
              409,
              snapshot.mode === "daily" && targetRound === 2
                ? "Daily one-danger practice skips the voting and rating step."
                : "Choose a step in this training workflow.",
            );
          movedBackward = targetIndex < currentIndex;
          if (targetIndex > currentIndex + 1)
            throw new PublicError(409, "Complete the current training step before moving forward.");
          if (targetIndex === currentIndex) return { round: targetRound, revision: null };
          if (!movedBackward) {
            const gate = gateForRound(snapshot, targetRound);
            if (!gate.allowed) throw new PublicError(409, gate.reason);
          }
        } else {
          const gate = gateForRound(snapshot, targetRound);
          if (!gate.allowed) throw new PublicError(409, gate.reason);
        }
        const updated = await tx.kytSession.update({
          where: { id: params.id },
          data: {
            currentRound: targetRound,
            ...(movedBackward
              ? { teamCallCompletedAt: null, teamCallRevision: { increment: 1 } }
              : {}),
          },
          select: { teamCallRevision: true },
        });
        return {
          round: targetRound,
          revision: movedBackward ? updated.teamCallRevision : null,
        };
      });
      await publish(params.id, "round.changed", { round: result.round });
      if (result.revision) await publishTeamCallReset(params.id, result.revision);
      return { round: result.round };
    },
    { body: t.Object({ round: t.Integer({ minimum: 0, maximum: 4 }) }) },
  )
  .patch(
    "/api/sessions/:id/status",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const updated = await sessionMutation(
        params.id,
        user.id,
        "manage",
        { requireActive: false },
        async (tx, access) => {
          if (access.session.status === body.status)
            return tx.kytSession.findUniqueOrThrow({ where: { id: params.id } });
          if (body.status === "completed") {
            if (access.session.status !== "active")
              throw new PublicError(409, "Reopen the training session before completing it again.");
            const snapshot = await transactionSessionSnapshot(tx, params.id, user.id);
            requireV2FinalStage(
              sessionStage({
                currentRound: snapshot.round,
                mode: snapshot.mode,
                workflowVersion: snapshot.workflowVersion,
              }),
            );
            const gate = gateForCompletion(snapshot);
            if (!gate.allowed) throw new PublicError(409, gate.reason);
          }
          return tx.kytSession.update({
            where: { id: params.id },
            data: {
              status: body.status,
              completedAt:
                body.status === "completed"
                  ? new Date()
                  : body.status === "active"
                    ? null
                    : undefined,
            },
          });
        },
      );
      await publish(params.id, "session.status-changed", {
        status: updated.status,
        completedAt: updated.completedAt?.toISOString() ?? null,
      });
      return updated;
    },
    {
      body: t.Object({
        status: t.Union([t.Literal("active"), t.Literal("completed"), t.Literal("archived")]),
      }),
    },
  )
  .post("/api/sessions/:id/review", async ({ request, params }) => {
    const user = await requireUser(request);
    await sessionAccess(params.id, user.id, "manage");
    await rateLimit(`ai:${user.id}`, 10);
    if (!env.OPENAI_API_KEY)
      throw new PublicError(503, "AI assistance is unavailable because OpenAI is not configured.");
    const snapshot = await sessionSnapshot(params.id, user.id);
    const suggestion = await enqueueAiSuggestion({
      sessionId: params.id,
      round: 4,
      type: "session_review",
      actorId: user.id,
      lockKey: `review:${params.id}:final`,
      snapshot: aiInput({ session: safeAiSession(snapshot) }),
    });
    await publish(params.id, "ai.suggestion-pending", {
      key: `review:${params.id}:final`,
      round: 4,
    });
    return { suggestionId: suggestion.id, status: "pending" };
  })
  .delete("/api/sessions/:id", async ({ request, params }) => {
    const user = await requireUser(request);
    await sessionMutation(params.id, user.id, "manage", { requireActive: false }, (tx) =>
      tx.kytSession.delete({ where: { id: params.id } }),
    );
    await publish(params.id, "session.deleted", { id: params.id });
    return { ok: true };
  })
  .post(
    "/api/sessions/:id/annotations",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const result = await sessionMutation(
        params.id,
        user.id,
        "write",
        { v2Rounds: [1], stageMessage: "Return to the danger step before changing markers." },
        async (tx, access) => {
          const annotation = await tx.annotation.create({
            data: {
              sessionId: params.id,
              round: 1,
              xRatio: body.xRatio,
              yRatio: body.yRatio,
              label: body.label?.trim() ?? "",
              authorId: user.id,
            },
          });
          const revision =
            access.session.workflowVersion === 2
              ? (await resetTeamCall(tx, params.id)).teamCallRevision
              : null;
          return { annotation, revision };
        },
      );
      const { annotation } = result;
      await publish(params.id, "annotation.created", {
        ...annotation,
        createdAt: annotation.createdAt.toISOString(),
        updatedAt: annotation.updatedAt.toISOString(),
      });
      if (result.revision) await publishTeamCallReset(params.id, result.revision);
      return annotation;
    },
    {
      body: t.Object({
        xRatio: t.Number({ minimum: 0, maximum: 1 }),
        yRatio: t.Number({ minimum: 0, maximum: 1 }),
        label: t.Optional(t.String({ maxLength: 40 })),
      }),
    },
  )
  .patch(
    "/api/sessions/:id/annotations/:annotationId",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const result = await sessionMutation(
        params.id,
        user.id,
        "write",
        { v2Rounds: [1], stageMessage: "Return to the danger step before changing markers." },
        async (tx, access) => {
          const annotation = requireValue(
            await tx.annotation.findFirst({
              where: { id: params.annotationId, sessionId: params.id },
            }),
            404,
            "Marker not found in this session.",
          );
          const updated = await tx.annotation.update({
            where: { id: annotation.id },
            data: { xRatio: body.xRatio, yRatio: body.yRatio, label: body.label?.trim() },
          });
          const revision =
            access.session.workflowVersion === 2
              ? (await resetTeamCall(tx, params.id)).teamCallRevision
              : null;
          return { updated, revision };
        },
      );
      const { updated } = result;
      await publish(params.id, "annotation.updated", {
        ...updated,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      });
      if (result.revision) await publishTeamCallReset(params.id, result.revision);
      return updated;
    },
    {
      body: t.Partial(
        t.Object({
          xRatio: t.Number({ minimum: 0, maximum: 1 }),
          yRatio: t.Number({ minimum: 0, maximum: 1 }),
          label: t.String({ maxLength: 40 }),
        }),
      ),
    },
  )
  .delete("/api/sessions/:id/annotations/:annotationId", async ({ request, params }) => {
    const user = await requireUser(request);
    const result = await sessionMutation(
      params.id,
      user.id,
      "write",
      { v2Rounds: [1], stageMessage: "Return to the danger step before changing markers." },
      async (tx, access) => {
        const annotation = requireValue(
          await tx.annotation.findFirst({
            where: { id: params.annotationId, sessionId: params.id },
          }),
          404,
          "Marker not found in this session.",
        );
        await tx.annotation.delete({ where: { id: annotation.id } });
        const revision =
          access.session.workflowVersion === 2
            ? (await resetTeamCall(tx, params.id)).teamCallRevision
            : null;
        return { annotation, revision };
      },
    );
    await publish(params.id, "annotation.deleted", { id: result.annotation.id });
    if (result.revision) await publishTeamCallReset(params.id, result.revision);
    return { ok: true };
  })
  .post(
    "/api/sessions/:id/hazards",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const access = await sessionAccess(params.id, user.id, "write");
      const workflow = sessionWorkflow(access.session);
      requireV2Stage(
        sessionStage(access.session),
        1,
        "Start the training before adding or changing dangers.",
      );
      if (workflow.workflowVersion === 2) {
        const parsed = structuredHazardCreateRequestSchema.safeParse(body);
        if (!parsed.success) throw new PublicError(400, "Write one clear danger sentence.");
        const input = parsed.data;
        const createHazard = async (tx: Prisma.TransactionClient) => {
          if (isDailyV2(workflow) && (await tx.hazard.count({ where: { sessionId: params.id } })))
            throw new PublicError(409, "Daily one-danger practice allows exactly one danger.");
          let annotationId = input.annotationId ?? null;
          let createdAnnotation = null;
          if (annotationId)
            requireValue(
              await tx.annotation.findFirst({ where: { id: annotationId, sessionId: params.id } }),
              400,
              "Choose a marker from this session.",
            );
          if (input.xRatio !== undefined && input.yRatio !== undefined) {
            createdAnnotation = await tx.annotation.create({
              data: {
                sessionId: params.id,
                round: 1,
                xRatio: input.xRatio,
                yRatio: input.yRatio,
                authorId: user.id,
              },
            });
            annotationId = createdAnnotation.id;
          }
          const hazard = await tx.hazard.create({
            data: {
              sessionId: params.id,
              annotationId,
              cause: "cause" in input ? input.cause : null,
              phenomenon: "phenomenon" in input ? input.phenomenon : null,
              body:
                "body" in input
                  ? input.body
                  : buildCanonicalHazardSentence(input.cause, input.phenomenon),
              authorId: user.id,
            },
          });
          if (isDailyV2(workflow))
            await tx.hazardPoint.create({
              data: {
                sessionId: params.id,
                hazardId: hazard.id,
                createdById: user.id,
              },
            });
          const revision = (await resetTeamCall(tx, params.id)).teamCallRevision;
          return { hazard, createdAnnotation, revision };
        };
        const created = await sessionMutation(
          params.id,
          user.id,
          "write",
          {
            v2Rounds: [1],
            stageMessage: "Return to the danger step before adding or changing dangers.",
          },
          async (tx, locked) => {
            if (locked.session.workflowVersion !== 2)
              throw new PublicError(409, "Use the legacy danger form for this session.");
            return createHazard(tx);
          },
        );
        if (created.createdAnnotation)
          await publish(params.id, "annotation.created", {
            ...created.createdAnnotation,
            createdAt: created.createdAnnotation.createdAt.toISOString(),
            updatedAt: created.createdAnnotation.updatedAt.toISOString(),
          });
        const result = await hazardPayload(params.id, created.hazard.id);
        await publish(params.id, "hazard.created", result);
        await publishTeamCallReset(params.id, created.revision);
        return result;
      }

      const parsed = legacyHazardCreateRequestSchema.safeParse(body);
      if (!parsed.success) throw new PublicError(400, "Please check the hazard statement fields.");
      const input = parsed.data;
      const created = await sessionMutation(params.id, user.id, "write", {}, async (tx, locked) => {
        if (locked.session.workflowVersion === 2)
          throw new PublicError(409, "Use the structured danger form for this session.");
        let annotationId = input.annotationId ?? null;
        let createdAnnotation = null;
        if (annotationId)
          requireValue(
            await tx.annotation.findFirst({ where: { id: annotationId, sessionId: params.id } }),
            400,
            "Choose a marker from this session.",
          );
        if (input.xRatio !== undefined && input.yRatio !== undefined) {
          createdAnnotation = await tx.annotation.create({
            data: {
              sessionId: params.id,
              round: 1,
              xRatio: input.xRatio,
              yRatio: input.yRatio,
              authorId: user.id,
            },
          });
          annotationId = createdAnnotation.id;
        }
        const hazard = await tx.hazard.create({
          data: {
            sessionId: params.id,
            annotationId,
            body: input.body,
            cause: input.cause,
            phenomenon: input.phenomenon,
            hazardFactor: input.hazardFactor,
            accidentType: input.accidentType,
            unsafeCondition: input.unsafeState,
            unsafeAction: input.unsafeAction,
            incidentType: input.accidentType,
            authorId: user.id,
          },
        });
        return { hazard, createdAnnotation };
      });
      if (created.createdAnnotation)
        await publish(params.id, "annotation.created", {
          ...created.createdAnnotation,
          createdAt: created.createdAnnotation.createdAt.toISOString(),
          updatedAt: created.createdAnnotation.updatedAt.toISOString(),
        });
      const result = await hazardPayload(params.id, created.hazard.id);
      await publish(params.id, "hazard.created", result);
      return result;
    },
    { body: t.Any() },
  )
  .patch(
    "/api/sessions/:id/hazards/:hazardId",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const access = await sessionAccess(params.id, user.id, "write");
      const workflow = sessionWorkflow(access.session);
      requireV2Stage(
        sessionStage(access.session),
        1,
        "Start the training before adding or changing dangers.",
      );
      if (workflow.workflowVersion === 2) {
        const parsed = structuredHazardUpdateRequestSchema.safeParse(body);
        if (!parsed.success) throw new PublicError(400, "Please check the danger sentence fields.");
        const input = parsed.data;
        const result = await sessionMutation(
          params.id,
          user.id,
          "write",
          {
            v2Rounds: [1],
            stageMessage: "Return to the danger step before adding or changing dangers.",
          },
          async (tx, locked) => {
            if (locked.session.workflowVersion !== 2)
              throw new PublicError(409, "Use the legacy danger form for this session.");
            const hazard = requireValue(
              await tx.hazard.findFirst({
                where: { id: params.hazardId, sessionId: params.id },
                include: { annotation: { select: { updatedAt: true } } },
              }),
              404,
              "Danger not found in this session.",
            );
            if (
              input.expectedUpdatedAt &&
              hazard.updatedAt.toISOString() !== input.expectedUpdatedAt
            )
              throw new PublicError(
                409,
                "This danger changed after the AI advice was created. Review the latest version before applying it.",
              );
            if (
              input.expectedAnnotationUpdatedAt !== undefined &&
              (hazard.annotation?.updatedAt.toISOString() ?? null) !==
                input.expectedAnnotationUpdatedAt
            )
              throw new PublicError(
                409,
                "The scene marker changed after the AI advice was created. Review the latest version before applying it.",
              );
            const sentenceUpdate = input.body?.trim();
            const cause = sentenceUpdate ? null : (input.cause ?? hazard.cause);
            const phenomenon = sentenceUpdate ? null : (input.phenomenon ?? hazard.phenomenon);
            const bodyText =
              sentenceUpdate ??
              (cause?.trim() && phenomenon?.trim()
                ? buildCanonicalHazardSentence(cause, phenomenon)
                : hazard.body);
            let annotationId = input.annotationId;
            let createdAnnotation = null;
            if (annotationId)
              requireValue(
                await tx.annotation.findFirst({
                  where: { id: annotationId, sessionId: params.id },
                }),
                400,
                "Choose a marker from this session.",
              );
            if (input.xRatio !== undefined && input.yRatio !== undefined) {
              createdAnnotation = await tx.annotation.create({
                data: {
                  sessionId: params.id,
                  round: 1,
                  xRatio: input.xRatio,
                  yRatio: input.yRatio,
                  authorId: user.id,
                },
              });
              annotationId = createdAnnotation.id;
            }
            await tx.hazard.update({
              where: { id: hazard.id },
              data: {
                cause,
                phenomenon,
                body: bodyText,
                annotationId,
              },
            });
            const revision = (await resetTeamCall(tx, params.id)).teamCallRevision;
            return { hazardId: hazard.id, createdAnnotation, revision };
          },
        );
        if (result.createdAnnotation)
          await publish(params.id, "annotation.created", {
            ...result.createdAnnotation,
            createdAt: result.createdAnnotation.createdAt.toISOString(),
            updatedAt: result.createdAnnotation.updatedAt.toISOString(),
          });
        const updated = await hazardPayload(params.id, result.hazardId);
        await publish(params.id, "hazard.updated", updated);
        await publishTeamCallReset(params.id, result.revision);
        return updated;
      }

      const parsed = legacyHazardUpdateRequestSchema.safeParse(body);
      if (!parsed.success) throw new PublicError(400, "Please check the hazard statement fields.");
      const input = parsed.data;
      const result = await sessionMutation(params.id, user.id, "write", {}, async (tx, locked) => {
        if (locked.session.workflowVersion === 2)
          throw new PublicError(409, "Use the structured danger form for this session.");
        const hazard = requireValue(
          await tx.hazard.findFirst({
            where: { id: params.hazardId, sessionId: params.id },
            include: { annotation: { select: { updatedAt: true } } },
          }),
          404,
          "Hazard not found in this session.",
        );
        if (input.expectedUpdatedAt && hazard.updatedAt.toISOString() !== input.expectedUpdatedAt)
          throw new PublicError(
            409,
            "This hazard changed after the AI advice was created. Review the latest version before applying it.",
          );
        if (
          input.expectedAnnotationUpdatedAt !== undefined &&
          (hazard.annotation?.updatedAt.toISOString() ?? null) !== input.expectedAnnotationUpdatedAt
        )
          throw new PublicError(
            409,
            "The scene marker changed after the AI advice was created. Review the latest version before applying it.",
          );
        let annotationId = input.annotationId;
        let createdAnnotation = null;
        if (annotationId)
          requireValue(
            await tx.annotation.findFirst({ where: { id: annotationId, sessionId: params.id } }),
            400,
            "Choose a marker from this session.",
          );
        if (input.xRatio !== undefined && input.yRatio !== undefined) {
          createdAnnotation = await tx.annotation.create({
            data: {
              sessionId: params.id,
              round: 1,
              xRatio: input.xRatio,
              yRatio: input.yRatio,
              authorId: user.id,
            },
          });
          annotationId = createdAnnotation.id;
        }
        await tx.hazard.update({
          where: { id: hazard.id },
          data: {
            body: input.body,
            cause: input.cause,
            phenomenon: input.phenomenon,
            annotationId,
            hazardFactor: input.hazardFactor,
            accidentType: input.accidentType,
            unsafeCondition: input.unsafeState,
            unsafeAction: input.unsafeAction,
            incidentType: input.accidentType,
          },
        });
        return { hazardId: hazard.id, createdAnnotation };
      });
      if (result.createdAnnotation)
        await publish(params.id, "annotation.created", {
          ...result.createdAnnotation,
          createdAt: result.createdAnnotation.createdAt.toISOString(),
          updatedAt: result.createdAnnotation.updatedAt.toISOString(),
        });
      const updated = await hazardPayload(params.id, result.hazardId);
      await publish(params.id, "hazard.updated", updated);
      return updated;
    },
    { body: t.Any() },
  )
  .delete("/api/sessions/:id/hazards/:hazardId", async ({ request, params }) => {
    const user = await requireUser(request);
    const access = await sessionAccess(params.id, user.id, "write");
    requireV2Stage(sessionStage(access.session), 1, "Start the training before changing dangers.");
    const result = await sessionMutation(
      params.id,
      user.id,
      "write",
      { v2Rounds: [1], stageMessage: "Return to the danger step before changing dangers." },
      async (tx, locked) => {
        const hazard = requireValue(
          await tx.hazard.findFirst({ where: { id: params.hazardId, sessionId: params.id } }),
          404,
          "Hazard not found in this session.",
        );
        await tx.hazard.delete({ where: { id: hazard.id } });
        let deletedAnnotationId: string | null = null;
        if (
          hazard.annotationId &&
          (await tx.hazard.count({
            where: { sessionId: params.id, annotationId: hazard.annotationId },
          })) === 0
        ) {
          await tx.annotation.delete({ where: { id: hazard.annotationId } });
          deletedAnnotationId = hazard.annotationId;
        }
        const revision =
          locked.session.workflowVersion === 2
            ? (await resetTeamCall(tx, params.id)).teamCallRevision
            : null;
        return { hazard, deletedAnnotationId, revision };
      },
    );
    await publish(params.id, "hazard.deleted", { id: result.hazard.id });
    if (result.deletedAnnotationId)
      await publish(params.id, "annotation.deleted", { id: result.deletedAnnotationId });
    if (result.revision) await publishTeamCallReset(params.id, result.revision);
    return { ok: true };
  })
  .post("/api/sessions/:id/hazards/:hazardId/vote", async ({ request, params }) => {
    const user = await requireUser(request);
    const access = await sessionAccess(params.id, user.id, "write");
    requireV2Stage(
      sessionStage(access.session),
      2,
      "Reach the priority hazard step before voting.",
    );
    rejectDailyRoute(sessionWorkflow(access.session), "Daily one-danger practice skips voting.");
    const result = await serializable(async (tx) => {
      const locked = await lockedSessionAccess(tx, params.id, user.id, "write", {
        v2Rounds: [2],
        stageMessage: "Return to the priority hazard step before voting.",
      });
      rejectDailyRoute(sessionWorkflow(locked.session), "Daily one-danger practice skips voting.");
      const hazard = requireValue(
        await tx.hazard.findFirst({ where: { id: params.hazardId, sessionId: params.id } }),
        404,
        "Hazard not found in this session.",
      );
      const existing = await tx.vote.findUnique({
        where: { hazardId_voterId: { hazardId: hazard.id, voterId: user.id } },
      });
      if (existing) {
        await tx.vote.delete({ where: { id: existing.id } });
        return { removed: existing.id };
      }
      if ((await tx.vote.count({ where: { sessionId: params.id, voterId: user.id } })) >= 3)
        throw new PublicError(409, "You have used all three votes.");
      return tx.vote.create({
        data: { sessionId: params.id, hazardId: hazard.id, voterId: user.id },
      });
    });
    const active = !("removed" in result);
    await publish(params.id, "vote.changed", {
      hazardId: params.hazardId,
      voterId: user.id,
      active,
    });
    return { ...result, active };
  })
  .patch(
    "/api/sessions/:id/hazards/:hazardId/key",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const access = await sessionAccess(params.id, user.id, "facilitate");
      const workflow = sessionWorkflow(access.session);
      requireV2Stage(
        sessionStage(access.session),
        2,
        "Reach the priority hazard step before choosing it.",
      );
      rejectDailyRoute(
        workflow,
        "Daily one-danger practice automatically uses its single danger as the focus.",
      );
      const change = await sessionMutation(
        params.id,
        user.id,
        "facilitate",
        {
          v2Rounds: [2],
          stageMessage: "Return to the priority hazard step before choosing it.",
        },
        async (tx, locked) => {
          const currentWorkflow = sessionWorkflow(locked.session);
          rejectDailyRoute(
            currentWorkflow,
            "Daily one-danger practice automatically uses its single danger as the focus.",
          );
          const hazard = requireValue(
            await tx.hazard.findFirst({
              where: { id: params.hazardId, sessionId: params.id },
              include: { hazardPoint: true },
            }),
            404,
            currentWorkflow.workflowVersion === 2
              ? "Danger not found in this session."
              : "Hazard not found in this session.",
          );
          if (currentWorkflow.workflowVersion === 2) {
            const changedIds = [hazard.id];
            let removedMeasureIds: string[] = [];
            let removedGoalIds: string[] = [];
            if (body.isKey) {
              const previous = await tx.hazardPoint.findMany({
                where: { sessionId: params.id, hazardId: { not: hazard.id } },
                select: { hazardId: true },
              });
              changedIds.push(...previous.map((point) => point.hazardId));
              const previousHazardIds = previous.map((point) => point.hazardId);
              if (previousHazardIds.length) {
                const oldMeasures = await tx.measure.findMany({
                  where: { sessionId: params.id, hazardId: { in: previousHazardIds } },
                  select: { id: true },
                });
                removedMeasureIds = oldMeasures.map((measure) => measure.id);
                const oldGoals = await tx.actionGoal.findMany({
                  where: { sessionId: params.id },
                  select: { id: true },
                });
                removedGoalIds = oldGoals.map((goal) => goal.id);
                await tx.actionGoal.deleteMany({ where: { sessionId: params.id } });
                await tx.measure.deleteMany({
                  where: { sessionId: params.id, hazardId: { in: previousHazardIds } },
                });
              }
              await tx.hazardPoint.deleteMany({
                where: { sessionId: params.id, hazardId: { not: hazard.id } },
              });
              await tx.hazardPoint.upsert({
                where: { hazardId: hazard.id },
                update: {},
                create: { sessionId: params.id, hazardId: hazard.id, createdById: user.id },
              });
            } else {
              const oldMeasures = await tx.measure.findMany({
                where: { sessionId: params.id, hazardId: hazard.id },
                select: { id: true },
              });
              removedMeasureIds = oldMeasures.map((measure) => measure.id);
              const oldGoals = await tx.actionGoal.findMany({
                where: { sessionId: params.id },
                select: { id: true },
              });
              removedGoalIds = oldGoals.map((goal) => goal.id);
              await tx.actionGoal.deleteMany({ where: { sessionId: params.id } });
              await tx.measure.deleteMany({ where: { sessionId: params.id, hazardId: hazard.id } });
              await tx.hazardPoint.deleteMany({
                where: { sessionId: params.id, hazardId: hazard.id },
              });
            }
            const revision = (await resetTeamCall(tx, params.id)).teamCallRevision;
            return { ids: changedIds, revision, removedMeasureIds, removedGoalIds };
          }
          if (
            body.isKey &&
            !hazard.hazardPoint &&
            (await tx.hazardPoint.count({ where: { sessionId: params.id } })) >= 2 &&
            !body.override
          )
            throw new PublicError(
              409,
              "Select one or two key hazards. Use the explicit override only when the facilitator decides more are required.",
            );
          if (body.isKey)
            await tx.hazardPoint.upsert({
              where: { hazardId: hazard.id },
              update: {},
              create: { sessionId: params.id, hazardId: hazard.id, createdById: user.id },
            });
          else if (hazard.hazardPoint)
            await tx.hazardPoint.delete({ where: { hazardId: hazard.id } });
          return {
            ids: [hazard.id],
            revision: null,
            removedMeasureIds: [],
            removedGoalIds: [],
          };
        },
      );
      const changedHazardIds = change.ids;
      const changedHazards = await Promise.all(
        [...new Set(changedHazardIds)].map((hazardId) => hazardPayload(params.id, hazardId)),
      );
      for (const hazard of changedHazards) await publish(params.id, "hazard.key-changed", hazard);
      for (const id of change.removedGoalIds) await publish(params.id, "goal.deleted", { id });
      for (const id of change.removedMeasureIds)
        await publish(params.id, "measure.deleted", { id });
      if (change.revision) await publishTeamCallReset(params.id, change.revision);
      return requireValue(
        changedHazards.find((hazard) => hazard.id === params.hazardId),
        404,
        "Hazard not found in this session.",
      );
    },
    { body: t.Object({ isKey: t.Boolean(), override: t.Optional(t.Boolean()) }) },
  )
  .patch(
    "/api/sessions/:id/hazards/:hazardId/risk",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const access = await sessionAccess(params.id, user.id, "facilitate");
      requireV2Stage(
        sessionStage(access.session),
        2,
        "Reach the priority hazard step before rating risk.",
      );
      rejectDailyRoute(
        sessionWorkflow(access.session),
        "Daily one-danger practice skips risk rating.",
      );
      const result = await sessionMutation(
        params.id,
        user.id,
        "facilitate",
        { v2Rounds: [2], stageMessage: "Return to the priority hazard step before rating risk." },
        async (tx, locked) => {
          rejectDailyRoute(
            sessionWorkflow(locked.session),
            "Daily one-danger practice skips risk rating.",
          );
          const point = requireValue(
            await tx.hazardPoint.findFirst({
              where: { hazardId: params.hazardId, sessionId: params.id },
            }),
            404,
            "Confirmed key hazard not found in this session.",
          );
          await tx.hazardPoint.update({
            where: { id: point.id },
            data: { severity: body.severity, likelihood: body.likelihood },
          });
          const revision =
            locked.session.workflowVersion === 2
              ? (await resetTeamCall(tx, params.id)).teamCallRevision
              : null;
          return { revision };
        },
      );
      const updated = await hazardPayload(params.id, params.hazardId);
      await publish(params.id, "hazard.risk-changed", updated);
      if (result.revision) await publishTeamCallReset(params.id, result.revision);
      return updated;
    },
    {
      body: t.Object({
        severity: t.Nullable(t.Integer({ minimum: 1, maximum: 3 })),
        likelihood: t.Nullable(t.Integer({ minimum: 1, maximum: 3 })),
      }),
    },
  )
  .post(
    "/api/sessions/:id/measures",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const access = await sessionAccess(params.id, user.id, "write");
      const workflow = sessionWorkflow(access.session);
      requireV2Stage(
        sessionStage(access.session),
        3,
        "Reach the practical action step before changing practical actions.",
      );
      const parsed = (
        workflow.workflowVersion === 2
          ? practicalActionCreateSchema
          : legacyMeasureCreateRequestSchema
      ).safeParse(body);
      if (!parsed.success)
        throw new PublicError(
          400,
          workflow.workflowVersion === 2
            ? "Complete who, what, when, and check."
            : "Please check the countermeasure fields.",
        );
      const input = parsed.data;
      const createMeasure = async (tx: Prisma.TransactionClient) => {
        requireValue(
          await tx.hazard.findFirst({
            where: { id: input.hazardId, sessionId: params.id, hazardPoint: { isNot: null } },
          }),
          400,
          workflow.workflowVersion === 2
            ? "Choose the priority hazard from this session."
            : "Choose a key hazard from this session.",
        );
        if (isDailyV2(workflow) && (await tx.measure.count({ where: { sessionId: params.id } })))
          throw new PublicError(
            409,
            "Daily one-danger practice allows exactly one practical action.",
          );
        if (
          workflow.workflowVersion === 2 &&
          !isDailyV2(workflow) &&
          (await tx.measure.count({ where: { sessionId: params.id, hazardId: input.hazardId } })) >=
            3
        )
          throw new PublicError(409, "Basic Four-Round KYT allows 2–3 control actions.");
        const measure = await tx.measure.create({
          data: {
            sessionId: params.id,
            hazardId: input.hazardId,
            title: input.title,
            detail: input.detail,
            category: input.category,
            owner: input.owner || null,
            timing: input.timing || null,
            verification: input.verification || null,
            dueDate: input.dueDate ? new Date(input.dueDate) : null,
            adopted: isDailyV2(workflow),
            authorId: user.id,
          },
        });
        const revision =
          workflow.workflowVersion === 2
            ? (await resetTeamCall(tx, params.id)).teamCallRevision
            : null;
        return { measure, revision };
      };
      const result = await sessionMutation(
        params.id,
        user.id,
        "write",
        {
          v2Rounds: [3],
          stageMessage: "Return to the practical action step before changing practical actions.",
        },
        async (tx, locked) => {
          if (sessionWorkflow(locked.session).workflowVersion !== workflow.workflowVersion)
            throw new PublicError(409, "The workflow changed. Refresh and try again.");
          return createMeasure(tx);
        },
      );
      await publish(params.id, "measure.created", result.measure);
      if (result.revision) await publishTeamCallReset(params.id, result.revision);
      return result.measure;
    },
    { body: t.Any() },
  )
  .patch(
    "/api/sessions/:id/measures/:measureId",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const access = await sessionAccess(params.id, user.id, "write");
      const workflow = sessionWorkflow(access.session);
      requireV2Stage(
        sessionStage(access.session),
        3,
        "Reach the practical action step before changing practical actions.",
      );
      const parsed = (
        workflow.workflowVersion === 2
          ? practicalActionUpdateSchema
          : legacyMeasureUpdateRequestSchema
      ).safeParse(body);
      if (!parsed.success)
        throw new PublicError(
          400,
          workflow.workflowVersion === 2
            ? "Please check the practical action fields."
            : "Please check the countermeasure fields.",
        );
      const input = parsed.data;
      const updateMeasure = async (tx: Prisma.TransactionClient) => {
        const measure = requireValue(
          await tx.measure.findFirst({ where: { id: params.measureId, sessionId: params.id } }),
          404,
          workflow.workflowVersion === 2
            ? "Practical action not found in this session."
            : "Countermeasure not found in this session.",
        );
        const updated = await tx.measure.update({
          where: { id: measure.id },
          data: {
            title: input.title,
            detail: input.detail,
            category: input.category,
            owner: input.owner,
            timing: input.timing,
            verification: input.verification,
            dueDate:
              input.dueDate === undefined
                ? undefined
                : input.dueDate
                  ? new Date(input.dueDate)
                  : null,
            ...(isDailyV2(workflow) ? { adopted: true } : {}),
          },
        });
        const linkedGoals = [];
        if (workflow.workflowVersion === 2) {
          await tx.actionGoal.updateMany({
            where: { sessionId: params.id, measureId: updated.id },
            data: { owner: updated.owner, dueDate: updated.dueDate },
          });
          linkedGoals.push(
            ...(await tx.actionGoal.findMany({
              where: { sessionId: params.id, measureId: updated.id },
            })),
          );
        }
        const revision =
          workflow.workflowVersion === 2
            ? (await resetTeamCall(tx, params.id)).teamCallRevision
            : null;
        return { measure: updated, linkedGoals, revision };
      };
      const result = await sessionMutation(
        params.id,
        user.id,
        "write",
        {
          v2Rounds: [3],
          stageMessage: "Return to the practical action step before changing practical actions.",
        },
        async (tx) => updateMeasure(tx),
      );
      await publish(params.id, "measure.updated", result.measure);
      for (const goal of result.linkedGoals) await publish(params.id, "goal.updated", goal);
      if (result.revision) await publishTeamCallReset(params.id, result.revision);
      return result.measure;
    },
    { body: t.Any() },
  )
  .patch("/api/sessions/:id/measures/:measureId/adopt", async ({ request, params }) => {
    const user = await requireUser(request);
    const access = await sessionAccess(params.id, user.id, "write");
    requireV2Stage(
      sessionStage(access.session),
      3,
      "Reach the practical action step before choosing the priority action.",
    );
    const result = await sessionMutation(
      params.id,
      user.id,
      "write",
      {
        v2Rounds: [3],
        stageMessage: "Return to the practical action step before choosing the priority action.",
      },
      async (tx, locked) => {
        const currentWorkflow = sessionWorkflow(locked.session);
        const measure = requireValue(
          await tx.measure.findFirst({ where: { id: params.measureId, sessionId: params.id } }),
          404,
          currentWorkflow.workflowVersion === 2
            ? "Practical action not found in this session."
            : "Countermeasure not found in this session.",
        );
        if (isDailyV2(currentWorkflow))
          return { updated: measure, changed: [measure], revision: null };
        if (currentWorkflow.workflowVersion === 2) {
          const previouslyAdopted = await tx.measure.findMany({
            where: {
              sessionId: params.id,
              hazardId: measure.hazardId,
              adopted: true,
              id: { not: measure.id },
            },
          });
          await tx.measure.updateMany({
            where: { sessionId: params.id, hazardId: measure.hazardId, id: { not: measure.id } },
            data: { adopted: false },
          });
          const updated = await tx.measure.update({
            where: { id: measure.id },
            data: { adopted: true },
          });
          const revision = (await resetTeamCall(tx, params.id)).teamCallRevision;
          return {
            updated,
            changed: [...previouslyAdopted.map((item) => ({ ...item, adopted: false })), updated],
            revision,
          };
        }
        const updated = await tx.measure.update({
          where: { id: measure.id },
          data: { adopted: !measure.adopted },
        });
        return { updated, changed: [updated], revision: null };
      },
    );
    for (const measure of result.changed)
      await publish(params.id, "measure.adoption-changed", measure);
    if (result.revision) await publishTeamCallReset(params.id, result.revision);
    return result.updated;
  })
  .delete("/api/sessions/:id/measures/:measureId", async ({ request, params }) => {
    const user = await requireUser(request);
    const access = await sessionAccess(params.id, user.id, "write");
    requireV2Stage(
      sessionStage(access.session),
      3,
      "Reach the practical action step before changing practical actions.",
    );
    const result = await sessionMutation(
      params.id,
      user.id,
      "write",
      {
        v2Rounds: [3],
        stageMessage: "Return to the practical action step before changing practical actions.",
      },
      async (tx, locked) => {
        const value = requireValue(
          await tx.measure.findFirst({ where: { id: params.measureId, sessionId: params.id } }),
          404,
          "Practical action not found in this session.",
        );
        await tx.actionGoal.updateMany({
          where: { sessionId: params.id, measureId: value.id },
          data: { measureId: null },
        });
        await tx.measure.delete({ where: { id: value.id } });
        const revision =
          locked.session.workflowVersion === 2
            ? (await resetTeamCall(tx, params.id)).teamCallRevision
            : null;
        return { measure: value, revision };
      },
    );
    await publish(params.id, "measure.deleted", { id: result.measure.id });
    if (result.revision) await publishTeamCallReset(params.id, result.revision);
    return { ok: true };
  })
  .post(
    "/api/sessions/:id/goals",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const access = await sessionAccess(params.id, user.id, "write");
      const workflow = sessionWorkflow(access.session);
      requireV2Stage(
        sessionStage(access.session),
        4,
        "Reach the team commitment step before changing the commitment.",
      );
      if (workflow.workflowVersion === 2) {
        const parsed = commitmentCreateSchema.safeParse(body);
        if (!parsed.success)
          throw new PublicError(400, "Choose the priority action and enter a clear CHECK! call.");
        const input = parsed.data;
        const callout = normalizeCheckCall(input.callout);
        if (!callout)
          throw new PublicError(400, "Enter a meaningful point-and-say phrase, not CHECK! alone.");
        const createGoal = async (tx: Prisma.TransactionClient) => {
          const measure = requireValue(
            await tx.measure.findFirst({
              where: {
                id: input.measureId,
                sessionId: params.id,
                adopted: true,
                hazard: { hazardPoint: { isNot: null } },
              },
            }),
            400,
            "Choose a control action for the priority hazard.",
          );
          const bodyText = input.body ?? buildCommitmentText(measure);
          if (!bodyText)
            throw new PublicError(409, "Write the practical action before making the commitment.");
          const existingGoals = await tx.actionGoal.findMany({
            where: { sessionId: params.id },
            orderBy: [{ primary: "desc" }, { position: "asc" }],
          });
          const existing = existingGoals[0];
          const duplicateIds = existingGoals.slice(1).map((goal) => goal.id);
          if (duplicateIds.length)
            await tx.actionGoal.deleteMany({ where: { id: { in: duplicateIds } } });
          const goal = existing
            ? await tx.actionGoal.update({
                where: { id: existing.id },
                data: {
                  body: bodyText,
                  callout,
                  measureId: measure.id,
                  primary: true,
                  owner: measure.owner,
                  dueDate: measure.dueDate,
                  position: 0,
                  authorId: user.id,
                },
              })
            : await tx.actionGoal.create({
                data: {
                  sessionId: params.id,
                  body: bodyText,
                  callout,
                  measureId: measure.id,
                  primary: true,
                  owner: measure.owner,
                  dueDate: measure.dueDate,
                  position: 0,
                  authorId: user.id,
                },
              });
          const revision = (await resetTeamCall(tx, params.id)).teamCallRevision;
          return { goal, created: !existing, duplicateIds, revision };
        };
        const result = await sessionMutation(
          params.id,
          user.id,
          "write",
          { v2Rounds: [4], stageMessage: "Return to the team commitment step before changing it." },
          async (tx, locked) => {
            if (locked.session.workflowVersion !== 2)
              throw new PublicError(409, "Use the legacy team goal form for this session.");
            return createGoal(tx);
          },
        );
        for (const id of result.duplicateIds) await publish(params.id, "goal.deleted", { id });
        await publish(params.id, result.created ? "goal.created" : "goal.updated", result.goal);
        await publishTeamCallReset(params.id, result.revision);
        return result.goal;
      }

      const parsed = legacyGoalCreateRequestSchema.safeParse(body);
      if (!parsed.success) throw new PublicError(400, "Please check the team goal fields.");
      const input = parsed.data;
      const goal = await sessionMutation(params.id, user.id, "write", {}, async (tx, locked) => {
        if (locked.session.workflowVersion === 2)
          throw new PublicError(409, "Use the structured commitment form for this session.");
        if (input.measureId)
          requireValue(
            await tx.measure.findFirst({
              where: { id: input.measureId, sessionId: params.id, adopted: true },
            }),
            400,
            "Choose an adopted priority control from this session.",
          );
        if (input.primary)
          await tx.actionGoal.updateMany({
            where: { sessionId: params.id },
            data: { primary: false },
          });
        const aggregate = await tx.actionGoal.aggregate({
          where: { sessionId: params.id },
          _max: { position: true },
        });
        return tx.actionGoal.create({
          data: {
            sessionId: params.id,
            body: input.body,
            callout: input.callout,
            measureId: input.measureId || null,
            primary: input.primary,
            owner: input.owner || null,
            dueDate: input.dueDate ? new Date(input.dueDate) : null,
            position: (aggregate._max.position ?? -1) + 1,
            authorId: user.id,
          },
        });
      });
      await publish(params.id, "goal.created", goal);
      return goal;
    },
    { body: t.Any() },
  )
  .patch(
    "/api/sessions/:id/goals/:goalId",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const access = await sessionAccess(params.id, user.id, "write");
      const workflow = sessionWorkflow(access.session);
      requireV2Stage(
        sessionStage(access.session),
        4,
        "Reach the team commitment step before changing the commitment.",
      );
      if (workflow.workflowVersion === 2) {
        const parsed = commitmentUpdateSchema.safeParse(body);
        if (!parsed.success) throw new PublicError(400, "Please check the team commitment fields.");
        const input = parsed.data;
        const result = await sessionMutation(
          params.id,
          user.id,
          "write",
          { v2Rounds: [4], stageMessage: "Return to the team commitment step before changing it." },
          async (tx, locked) => {
            if (locked.session.workflowVersion !== 2)
              throw new PublicError(409, "Use the legacy team goal form for this session.");
            const goal = requireValue(
              await tx.actionGoal.findFirst({ where: { id: params.goalId, sessionId: params.id } }),
              404,
              "Team commitment not found in this session.",
            );
            const measureId = input.measureId ?? goal.measureId;
            if (!measureId) throw new PublicError(400, "Choose one action for the team goal.");
            const measure = requireValue(
              await tx.measure.findFirst({
                where: {
                  id: measureId,
                  sessionId: params.id,
                  adopted: true,
                  hazard: { hazardPoint: { isNot: null } },
                },
              }),
              400,
              "Choose a control action for the priority hazard.",
            );
            const bodyText = input.body ?? goal.body ?? buildCommitmentText(measure);
            if (!bodyText)
              throw new PublicError(
                409,
                "Write the practical action before updating the commitment.",
              );
            const callout = normalizeCheckCall(input.callout ?? goal.callout);
            if (!callout)
              throw new PublicError(
                400,
                "Enter a meaningful point-and-say phrase, not CHECK! alone.",
              );
            const duplicateGoals = await tx.actionGoal.findMany({
              where: { sessionId: params.id, id: { not: goal.id } },
              select: { id: true },
            });
            if (duplicateGoals.length)
              await tx.actionGoal.deleteMany({
                where: { id: { in: duplicateGoals.map((item) => item.id) } },
              });
            const value = await tx.actionGoal.update({
              where: { id: goal.id },
              data: {
                body: bodyText,
                callout,
                measureId: measure.id,
                primary: true,
                owner: measure.owner,
                dueDate: measure.dueDate,
              },
            });
            const revision = (await resetTeamCall(tx, params.id)).teamCallRevision;
            return { goal: value, duplicateIds: duplicateGoals.map((item) => item.id), revision };
          },
        );
        for (const id of result.duplicateIds) await publish(params.id, "goal.deleted", { id });
        await publish(params.id, "goal.updated", result.goal);
        await publishTeamCallReset(params.id, result.revision);
        return result.goal;
      }

      const parsed = legacyGoalUpdateRequestSchema.safeParse(body);
      if (!parsed.success) throw new PublicError(400, "Please check the team goal fields.");
      const input = parsed.data;
      const updated = await sessionMutation(params.id, user.id, "write", {}, async (tx, locked) => {
        if (locked.session.workflowVersion === 2)
          throw new PublicError(409, "Use the structured commitment form for this session.");
        const goal = requireValue(
          await tx.actionGoal.findFirst({ where: { id: params.goalId, sessionId: params.id } }),
          404,
          "Team goal not found in this session.",
        );
        if (input.measureId)
          requireValue(
            await tx.measure.findFirst({
              where: { id: input.measureId, sessionId: params.id, adopted: true },
            }),
            400,
            "Choose an adopted priority control from this session.",
          );
        if (input.primary)
          await tx.actionGoal.updateMany({
            where: { sessionId: params.id, id: { not: goal.id } },
            data: { primary: false },
          });
        return tx.actionGoal.update({
          where: { id: goal.id },
          data: {
            body: input.body,
            callout: input.callout,
            measureId: input.measureId === "" ? null : input.measureId,
            primary: input.primary,
            owner: input.owner,
            dueDate:
              input.dueDate === undefined
                ? undefined
                : input.dueDate
                  ? new Date(input.dueDate)
                  : null,
          },
        });
      });
      await publish(params.id, "goal.updated", updated);
      return updated;
    },
    { body: t.Any() },
  )
  .delete("/api/sessions/:id/goals/:goalId", async ({ request, params }) => {
    const user = await requireUser(request);
    const access = await sessionAccess(params.id, user.id, "write");
    requireV2Stage(
      sessionStage(access.session),
      4,
      "Reach the team commitment step before changing the commitment.",
    );
    const result = await sessionMutation(
      params.id,
      user.id,
      "write",
      { v2Rounds: [4], stageMessage: "Return to the team commitment step before changing it." },
      async (tx, locked) => {
        const value = requireValue(
          await tx.actionGoal.findFirst({ where: { id: params.goalId, sessionId: params.id } }),
          404,
          "Team commitment not found in this session.",
        );
        await tx.actionGoal.delete({ where: { id: value.id } });
        const revision =
          locked.session.workflowVersion === 2
            ? (await resetTeamCall(tx, params.id)).teamCallRevision
            : null;
        return { goal: value, revision };
      },
    );
    await publish(params.id, "goal.deleted", { id: result.goal.id });
    if (result.revision) await publishTeamCallReset(params.id, result.revision);
    return { ok: true };
  })
  .post(
    "/api/sessions/:id/notes",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const note = await sessionMutation(params.id, user.id, "write", {}, (tx) =>
        tx.sessionNote.create({
          data: { sessionId: params.id, body: body.body.trim(), authorId: user.id },
        }),
      );
      const payload = {
        id: note.id,
        body: note.body,
        authorId: user.id,
        authorName: user.name,
        createdAt: note.createdAt.toISOString(),
      };
      await publish(params.id, "note.created", payload);
      return payload;
    },
    { body: t.Object({ body: t.String({ minLength: 1, maxLength: 2000 }) }) },
  )
  .delete("/api/sessions/:id/notes/:noteId", async ({ request, params }) => {
    const user = await requireUser(request);
    const note = await sessionMutation(params.id, user.id, "write", {}, async (tx) => {
      const value = requireValue(
        await tx.sessionNote.findFirst({
          where: { id: params.noteId, sessionId: params.id, authorId: user.id },
        }),
        404,
        "You can delete only your own note.",
      );
      await tx.sessionNote.delete({ where: { id: value.id } });
      return value;
    });
    await publish(params.id, "note.deleted", { id: note.id });
    return { ok: true };
  })
  .use(
    createAiAdviceRoutes({
      requireUser,
      sessionAccess,
      rateLimit,
      aiAvailable: Boolean(env.OPENAI_API_KEY),
      getRoundSnapshot: async (sessionId, userId) => {
        const snapshot = await sessionSnapshot(sessionId, userId);
        return {
          round: snapshot.round,
          snapshot: aiInput({ session: safeAiSession(snapshot) }),
        };
      },
      findHazard: (sessionId, hazardId) =>
        prisma.hazard.findFirst({
          where: { id: hazardId, sessionId },
          select: hazardAdviceSelect,
        }),
      enqueueRound: enqueueActiveAiSuggestion,
      enqueueDanger: enqueueActiveAiSuggestion,
      publish,
    }),
  )
  .post("/api/sessions/:id/ai/measures/:measureId", async ({ request, params }) => {
    const user = await requireUser(request);
    const access = await sessionAccess(params.id, user.id, "write");
    await rateLimit(`ai:${user.id}`, 10);
    if (!env.OPENAI_API_KEY)
      throw new PublicError(503, "AI assistance is unavailable because OpenAI is not configured.");
    const measure = requireValue(
      await prisma.measure.findFirst({
        where: { id: params.measureId, sessionId: params.id },
        include: { hazard: true },
      }),
      404,
      "Countermeasure not found in this session.",
    );
    const lockKey = `review:${params.id}:measure:${measure.id}`;
    const suggestion = await enqueueActiveAiSuggestion({
      sessionId: params.id,
      round: 3,
      type: "measure_rewrite",
      actorId: user.id,
      lockKey,
      snapshot: aiInput({
        workflow: sessionWorkflow(access.session),
        context: { hazard: measure.hazard.body, measure },
        itemId: measure.id,
      }),
      expectedV2Round: 3,
    });
    await publish(params.id, "ai.suggestion-pending", {
      key: lockKey,
      round: 3,
      itemId: measure.id,
    });
    return { suggestionId: suggestion.id, status: "pending" };
  })
  .post("/api/sessions/:id/ai/goals/:goalId", async ({ request, params }) => {
    const user = await requireUser(request);
    const access = await sessionAccess(params.id, user.id, "write");
    await rateLimit(`ai:${user.id}`, 10);
    if (!env.OPENAI_API_KEY)
      throw new PublicError(503, "AI assistance is unavailable because OpenAI is not configured.");
    const goal = requireValue(
      await prisma.actionGoal.findFirst({
        where: { id: params.goalId, sessionId: params.id },
        include: { measure: { include: { hazard: true } } },
      }),
      404,
      "Team goal not found in this session.",
    );
    const lockKey = `review:${params.id}:goal:${goal.id}`;
    const suggestion = await enqueueActiveAiSuggestion({
      sessionId: params.id,
      round: 4,
      type: "goal_rewrite",
      actorId: user.id,
      lockKey,
      snapshot: aiInput({
        workflow: sessionWorkflow(access.session),
        context: goal,
        itemId: goal.id,
      }),
      expectedV2Round: 4,
    });
    await publish(params.id, "ai.suggestion-pending", { key: lockKey, round: 4, itemId: goal.id });
    return { suggestionId: suggestion.id, status: "pending" };
  })
  .post(
    "/api/sessions/:id/ai/commitments",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const access = await sessionAccess(params.id, user.id, "write");
      await rateLimit(`ai:${user.id}`, 10);
      if (!env.OPENAI_API_KEY)
        throw new PublicError(
          503,
          "AI assistance is unavailable because OpenAI is not configured.",
        );
      const measure = requireValue(
        await prisma.measure.findFirst({
          where: { id: body.measureId, sessionId: params.id, adopted: true },
          include: { hazard: true },
        }),
        404,
        "Chosen control action not found in this session.",
      );
      const lockKey = `review:${params.id}:commitments:${measure.id}`;
      const suggestion = await enqueueActiveAiSuggestion({
        sessionId: params.id,
        round: 4,
        type: "commitment_candidates",
        actorId: user.id,
        lockKey,
        snapshot: aiInput({
          workflow: sessionWorkflow(access.session),
          context: {
            priorityHazard: measure.hazard,
            chosenAction: measure,
            currentDraft: { body: body.goal ?? "", callout: body.callout ?? "" },
          },
        }),
        expectedV2Round: 4,
      });
      await publish(params.id, "ai.suggestion-pending", { key: lockKey, round: 4 });
      return { suggestionId: suggestion.id, status: "pending" };
    },
    {
      body: t.Object({
        measureId: t.String(),
        goal: t.Optional(t.String({ maxLength: 1000 })),
        callout: t.Optional(t.String({ maxLength: 300 })),
      }),
    },
  )
  .post(
    "/api/sessions/:id/ai/callouts",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const access = await sessionAccess(params.id, user.id, "write");
      await rateLimit(`ai:${user.id}`, 10);
      if (!env.OPENAI_API_KEY)
        throw new PublicError(
          503,
          "AI assistance is unavailable because OpenAI is not configured.",
        );
      const lockKey = `review:${params.id}:callouts:${Buffer.from(body.goal).toString("base64url").slice(0, 32)}`;
      const suggestion = await enqueueActiveAiSuggestion({
        sessionId: params.id,
        round: 4,
        type: "callout_candidates",
        actorId: user.id,
        lockKey,
        snapshot: aiInput({ workflow: sessionWorkflow(access.session), context: body }),
        expectedV2Round: 4,
      });
      await publish(params.id, "ai.suggestion-pending", { key: lockKey, round: 4 });
      return { suggestionId: suggestion.id, status: "pending" };
    },
    { body: t.Object({ goal: t.String({ minLength: 1, maxLength: 1000 }) }) },
  )
  .get("/api/sessions/:id/ai/suggestions/:suggestionId", async ({ request, params }) => {
    const user = await requireUser(request);
    await sessionAccess(params.id, user.id, "read");
    const suggestion = requireValue(
      await prisma.aiSuggestion.findFirst({
        where: { id: params.suggestionId, sessionId: params.id },
        include: { job: true },
      }),
      404,
      "AI suggestion not found in this session.",
    );
    const generationStatus = suggestion.job?.status ?? "completed";
    return {
      suggestionId: suggestion.id,
      status: generationStatus,
      suggestionType: suggestion.suggestionType,
      result: generationStatus === "completed" ? suggestion.result : null,
      ...(generationStatus === "completed" && suggestion.suggestionType === "round_review"
        ? { review: roundReviewUi(suggestion.round, suggestion.result) }
        : {}),
      ...(generationStatus === "failed"
        ? { error: "AI assistance could not complete this request. Please retry." }
        : {}),
    };
  })
  .patch(
    "/api/sessions/:id/ai/suggestions/:suggestionId/:decision",
    async ({ request, params }) => {
      const user = await requireUser(request);
      if (!(["adopted", "rejected"] as string[]).includes(params.decision))
        throw new PublicError(400, "Choose adopted or rejected.");
      const decision = params.decision as "adopted" | "rejected";
      const updated = await sessionMutation(params.id, user.id, "write", {}, (tx) =>
        decideAiSuggestionInTransaction(tx, {
          sessionId: params.id,
          suggestionId: params.suggestionId,
          decision,
          actorId: user.id,
        }),
      );
      await publish(params.id, `ai.suggestion-${params.decision}`, { id: updated.id });
      return updated;
    },
  )
  .post("/api/sessions/:id/chant", async ({ request, params }) => {
    const user = await requireUser(request);
    const goal = await sessionMutation(
      params.id,
      user.id,
      "facilitate",
      {
        v2Rounds: [4],
        stageMessage: "Return to the team commitment step before starting the call.",
      },
      async (tx) => {
        const snapshot = await transactionSessionSnapshot(tx, params.id, user.id);
        requireV2FinalStage(
          sessionStage({
            currentRound: snapshot.round,
            mode: snapshot.mode,
            workflowVersion: snapshot.workflowVersion,
          }),
        );
        const primary = snapshot.goals.find((item) => item.primary) ?? snapshot.goals[0];
        if (!primary)
          throw new PublicError(409, "Save a team commitment before starting the team call.");
        if ((snapshot.workflowVersion ?? 1) === 2) {
          const gate = gateForCompletion({
            ...snapshot,
            teamCallCompletedAt: new Date().toISOString(),
          });
          if (!gate.allowed) throw new PublicError(409, gate.reason);
        }
        return primary;
      },
    );
    await publish(params.id, "closing-call.started", {
      goalId: goal.id,
      goal: goal.body,
      callout: goal.callout,
    });
    return { ok: true };
  })
  .post(
    "/api/sessions/:id/team-call/complete",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      const result = await sessionMutation(
        params.id,
        user.id,
        "facilitate",
        {
          v2Rounds: [4],
          stageMessage: "Return to the team commitment step before completing the call.",
        },
        async (tx, access) => {
          if (
            access.session.workflowVersion === 2 &&
            body.revision !== access.session.teamCallRevision
          )
            throw new PublicError(
              409,
              "The team commitment changed. Repeat the current CHECK! call three times before confirming it.",
            );
          if (access.session.teamCallCompletedAt)
            return {
              completedAt: access.session.teamCallCompletedAt,
              revision: access.session.teamCallRevision,
              changed: false,
            };
          const completedAt = new Date();
          const snapshot = await transactionSessionSnapshot(tx, params.id, user.id);
          requireV2FinalStage(
            sessionStage({
              currentRound: snapshot.round,
              mode: snapshot.mode,
              workflowVersion: snapshot.workflowVersion,
            }),
          );
          const gate = gateForCompletion({
            ...snapshot,
            teamCallCompletedAt: completedAt.toISOString(),
          });
          if (!gate.allowed) throw new PublicError(409, gate.reason);
          const updated = await tx.kytSession.update({
            where: { id: params.id },
            data: { teamCallCompletedAt: completedAt },
            select: { teamCallCompletedAt: true, teamCallRevision: true },
          });
          return {
            completedAt: updated.teamCallCompletedAt ?? completedAt,
            revision: updated.teamCallRevision,
            changed: true,
          };
        },
      );
      if (result.changed)
        await publishTypedSession(params.id, "team-call.completed", {
          completedAt: result.completedAt.toISOString(),
          revision: result.revision,
        }).catch((error) => console.warn("Realtime publish failed", error));
      return {
        teamCallCompletedAt: result.completedAt.toISOString(),
        teamCallRevision: result.revision,
      };
    },
    {
      body: t.Object({ revision: t.Optional(t.Integer({ minimum: 0 })) }),
    },
  )
  .get("/api/scenarios", async ({ request }) => {
    await requireUser(request);
    return prisma.scenario.findMany({ orderBy: [{ industry: "asc" }, { title: "asc" }] });
  })
  .post("/api/scenarios/:id/use", async ({ request, params }) => {
    const user = await requireUser(request);
    const source = requireValue(
      await prisma.scenario.findUnique({ where: { id: params.id } }),
      404,
      "Practice scenario not found.",
    );
    const task = await prisma.task.create({
      data: {
        title: source.title,
        situation: source.situation,
        background: source.background,
        location: source.location,
        people: source.people,
        tools: source.tools,
        notes: source.notes,
        imagePrompt: source.imagePrompt,
        imageUrl: source.imageUrl,
        imageStatus: source.imageUrl ? "ready" : "pending",
        visualStyle: source.visualStyle,
        shareToken: shareToken(),
        creatorId: user.id,
      },
    });
    if (!source.imageUrl) await enqueueImage(task.id);
    return task;
  })
  .post(
    "/api/scenarios/:id/example",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      await teamAccess(body.teamId, user.id);
      const source = requireValue(
        await prisma.scenario.findUnique({ where: { id: params.id } }),
        404,
        "Practice scenario not found.",
      );
      if (!source.imageUrl)
        throw new PublicError(409, "This worked example is waiting for its curated illustration.");
      const task = await prisma.task.create({
        data: {
          title: `${source.title} — worked example`,
          situation: source.situation,
          background: source.background,
          location: source.location,
          people: source.people,
          tools: source.tools,
          notes: source.notes,
          imagePrompt: source.imagePrompt,
          imageUrl: source.imageUrl,
          imageStatus: "ready",
          visualStyle: source.visualStyle,
          shareToken: shareToken(),
          creatorId: user.id,
        },
      });
      const session = await createTrainingSession(
        user.id,
        task.id,
        body.teamId,
        `${source.title} — worked example`,
      );
      const answers = source.modelAnswers as {
        hazards: string[];
        keyHazard: string;
        controls: string[];
        goal: string;
        callout: string;
      };
      const hazards = await Promise.all(
        answers.hazards.map(async (sourceText, index) => {
          const annotation =
            index < 3
              ? await prisma.annotation.create({
                  data: {
                    sessionId: session.id,
                    round: 1,
                    xRatio: 0.3 + index * 0.2,
                    yRatio: 0.4 + index * 0.08,
                    authorId: user.id,
                  },
                })
              : null;
          const { cause, phenomenon } = workedExampleHazardParts(sourceText);
          const hazard = await prisma.hazard.create({
            data: {
              sessionId: session.id,
              cause,
              phenomenon,
              body: buildCanonicalHazardSentence(cause, phenomenon),
              annotationId: annotation?.id,
              authorId: user.id,
            },
          });
          return { hazard, sourceText };
        }),
      );
      const key =
        hazards.find((item) => item.sourceText === answers.keyHazard)?.hazard ?? hazards[0]?.hazard;
      if (!key) throw new PublicError(409, "This worked example has no danger statements.");
      await prisma.hazardPoint.create({
        data: {
          sessionId: session.id,
          hazardId: key.id,
          severity: 3,
          likelihood: 3,
          createdById: user.id,
        },
      });
      const measures = await Promise.all(
        answers.controls.map((control, index) =>
          prisma.measure.create({
            data: {
              sessionId: session.id,
              hazardId: key.id,
              title: control,
              detail: control,
              category: "procedure",
              owner: "The team",
              timing: "before the task starts",
              verification: "the facilitator confirms the action is in place",
              adopted: index === 0,
              authorId: user.id,
            },
          }),
        ),
      );
      const primaryMeasure = measures[0];
      if (!primaryMeasure)
        throw new PublicError(409, "This worked example has no practical actions.");
      const commitment = buildCommitmentText(primaryMeasure);
      const callout = normalizeCheckCall(answers.callout);
      if (!commitment || !callout)
        throw new PublicError(409, "This worked example has incomplete commitment material.");
      await prisma.actionGoal.create({
        data: {
          sessionId: session.id,
          body: commitment,
          callout,
          measureId: primaryMeasure.id,
          owner: primaryMeasure.owner,
          position: 0,
          primary: true,
          authorId: user.id,
        },
      });
      await prisma.kytSession.update({
        where: { id: session.id },
        data: { currentRound: 4, imageConfirmedAt: new Date(), startedAt: new Date() },
      });
      return sessionSnapshot(session.id, user.id);
    },
    { body: t.Object({ teamId: t.String() }) },
  )
  .get(
    "/api/files/:name",
    async ({ request, params, query }) => {
      const user = await requireUser(request);
      if (
        !/^(?:task-[a-zA-Z0-9_-]+-v\d+\.png|task-[a-zA-Z0-9_-]+-source-[a-zA-Z0-9-]+\.(?:png|jpg|webp)|scenario-[a-zA-Z0-9_-]+\.png)$/.test(
          params.name,
        )
      )
        throw new PublicError(404, "File not found.");
      const sourceTask = params.name.includes("-source-")
        ? await prisma.task.findFirst({
            where: { sourceImageKey: params.name, creatorId: user.id, deletedAt: null },
            select: { id: true },
          })
        : null;
      if (params.name.includes("-source-") && !sourceTask)
        throw new PublicError(404, "File not found.");
      const taskMatch = params.name.match(/^task-(.+)-v\d+\.png$/);
      if (taskMatch) {
        const allowed = await prisma.task.findFirst({
          where: {
            id: taskMatch[1],
            OR: [
              { creatorId: user.id },
              { shareToken: query.t || "__none__" },
              { sessions: { some: { team: { members: { some: { userId: user.id } } } } } },
            ],
          },
          select: { id: true },
        });
        if (!allowed) throw new PublicError(404, "File not found.");
      }
      const file = await getStoredFile(params.name);
      if (!file) throw new PublicError(404, "File not found.");
      if (file.etag && request.headers.get("if-none-match") === file.etag)
        return new Response(null, { status: 304, headers: { etag: file.etag } });
      const cacheControl = params.name.startsWith("scenario-")
        ? "private, max-age=31536000, immutable"
        : "private, max-age=60, stale-while-revalidate=3600";
      return new Response(file.bytes.buffer as ArrayBuffer, {
        headers: {
          "content-type": file.contentType,
          "content-length": String(file.size),
          "cache-control": cacheControl,
          ...(file.etag ? { etag: file.etag } : {}),
        },
      });
    },
    { query: t.Object({ t: t.Optional(t.String({ minLength: 8, maxLength: 200 })) }) },
  )
  .ws("/api/ws/sessions/:id", {
    beforeHandle: async ({ request, params, set }) => {
      const current = await auth.api.getSession({ headers: request.headers });
      if (!current) {
        set.status = 401;
        return { error: "Sign in to connect." };
      }
      const participant = await prisma.participant.findUnique({
        where: { sessionId_userId: { sessionId: params.id, userId: current.user.id } },
      });
      if (!participant) {
        set.status = 403;
        return { error: "Join this training session before connecting." };
      }
    },
    open: async (ws) => {
      try {
        const current = await auth.api.getSession({
          headers: (ws.data as { request: Request }).request.headers,
        });
        if (!current) return ws.close();
        const access = await sessionAccess(ws.data.params.id, current.user.id, "read");
        if (access.role === "readonly") return ws.close();
        const socket = await registerSocket(ws.data.params.id, current.user.id, (message) =>
          ws.send(message),
        );
        (ws.data as unknown as { kytSocket: typeof socket }).kytSocket = socket;
      } catch {
        ws.close();
      }
    },
    close: async (ws) => {
      const socket = (ws.data as unknown as { kytSocket?: Parameters<typeof unregisterSocket>[1] })
        .kytSocket;
      if (socket) await unregisterSocket(ws.data.params.id, socket);
    },
    message: async (ws, message) => {
      const socket = (ws.data as unknown as { kytSocket?: Parameters<typeof refreshPresence>[1] })
        .kytSocket;
      if (message === "ping" && socket) {
        await refreshPresence(ws.data.params.id, socket);
        ws.send(JSON.stringify({ type: "pong" }));
      }
    },
  })
  .listen({ port: env.API_PORT, hostname: env.API_HOST });

startImageWorker();
startAiWorker();
console.log(`KYTLab API listening on http://${env.API_HOST}:${app.server?.port}`);
export type App = typeof app;
