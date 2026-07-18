import { cors } from "@elysiajs/cors";
import {
  gateForCompletion,
  gateForRound,
  hazardCreateSchema,
  type ImageGenerationRequest,
  type Round,
  ratioSchema,
  sessionJoinSchema,
} from "@kytlab/shared";
import type { Prisma } from "@prisma/client";
import { Elysia, t } from "elysia";
import { requireUser, sessionAccess, taskAccess, teamAccess } from "./access";
import { enqueueAiSuggestion, startAiWorker } from "./aiJobs";
import { auth } from "./auth";
import { hydrateSession } from "./domain";
import { env } from "./env";
import { PublicError, requireValue } from "./http";
import { enqueueImage, startImageWorker } from "./jobs";
import { prisma } from "./prisma";
import { rateLimit } from "./rateLimit";
import {
  onlineUsers,
  publishSession,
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
const hazardRequestSchema = hazardCreateSchema.extend({
  xRatio: ratioSchema.optional(),
  yRatio: ratioSchema.optional(),
});
const publish = (sessionId: string, type: string, payload: unknown) =>
  publishSession(sessionId, type, payload).catch((error) =>
    console.warn("Realtime publish failed", error),
  );
const sessionSnapshot = async (sessionId: string, userId: string) =>
  hydrateSession(sessionId, userId, await onlineUsers(sessionId));
const aiInput = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const safeAiSession = (session: Awaited<ReturnType<typeof sessionSnapshot>>) => {
  const { shareToken: _shareToken, viewer: _viewer, ...safe } = session;
  return safe;
};
function roundReviewUi(round: number, value: unknown) {
  const result = value as Record<string, any>;
  if (round === 1)
    return {
      summary: result.summary ?? "",
      suggestions: (result.missing_hazards ?? []).map((item: any) => ({
        title: item.title,
        reason: item.reason,
        riskLevel: item.risk_level,
      })),
      questions: result.questions ?? [],
    };
  if (round === 3)
    return {
      summary: result.improvement_summary ?? "",
      suggestions: (result.additional_measures ?? []).map((item: any) => ({
        title: item.title,
        reason: item.effect,
        riskLevel: item.difficulty,
      })),
      questions: (result.weak_measures ?? []).map((item: any) => `${item.measure}: ${item.reason}`),
    };
  return {
    summary: result.feedback ?? "",
    suggestions: [
      {
        title: "Suggested goal",
        reason: result.rewrite ?? "",
        riskLevel: result.is_specific ? "low" : "medium",
      },
      {
        title: "Suggested callout",
        reason: result.pointing_calling_suggestion ?? "",
        riskLevel: "low",
      },
    ],
    questions: [],
  };
}

async function createTrainingSession(
  userId: string,
  taskId: string,
  teamId: string,
  title?: string,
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
        status: session.status,
        participantCount: session._count.participants,
        updatedAt: session.updatedAt.toISOString(),
      })),
    };
  })
  .get("/api/teams", async ({ request }) => {
    const user = await requireUser(request);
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
      const invited = requireValue(
        await prisma.user.findUnique({ where: { email: body.email.toLowerCase().trim() } }),
        404,
        "No registered user has that email address.",
      );
      return prisma.teamMember.upsert({
        where: { teamId_userId: { teamId: params.id, userId: invited.id } },
        update: {},
        create: { teamId: params.id, userId: invited.id, role: "member" },
      });
    },
    { body: t.Object({ email: t.String({ format: "email", maxLength: 320 }) }) },
  )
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
          imageStatus: "pending",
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
      status: session.status,
      participantCount: session._count.participants,
      completedAt: session.completedAt?.toISOString() ?? null,
      updatedAt: session.updatedAt.toISOString(),
    }));
    return { items, total, limit, offset };
  })
  .post(
    "/api/sessions",
    async ({ request, body }) => {
      const user = await requireUser(request);
      const created = await createTrainingSession(user.id, body.taskId, body.teamId, body.title);
      return sessionSnapshot(created.id, user.id);
    },
    {
      body: t.Object({
        taskId: t.String(),
        teamId: t.String(),
        title: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
      }),
    },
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
      const session = requireValue(
        await prisma.kytSession.findUnique({ where: { id: params.id } }),
        404,
        "Training session not found.",
      );
      if (session.shareToken !== parsed.data.token)
        throw new PublicError(403, "This invitation link is invalid or expired.");
      await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`INSERT INTO "TeamMember" ("id", "teamId", "userId", "role", "createdAt") VALUES (${crypto.randomUUID()}, ${session.teamId}, ${user.id}, 'member', NOW()) ON CONFLICT ("teamId", "userId") DO NOTHING`;
        await tx.$executeRaw`INSERT INTO "Participant" ("id", "sessionId", "userId", "role", "createdAt") VALUES (${crypto.randomUUID()}, ${session.id}, ${user.id}, 'member', NOW()) ON CONFLICT ("sessionId", "userId") DO NOTHING`;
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
      await sessionAccess(params.id, user.id, "facilitate");
      const session = requireValue(
        await prisma.kytSession.findUnique({ where: { id: params.id }, include: { task: true } }),
        404,
        "Training session not found.",
      );
      if (body.confirmed && session.task.imageStatus !== "ready")
        throw new PublicError(409, "The illustration must be ready before it can be confirmed.");
      const updated = await prisma.kytSession.update({
        where: { id: params.id },
        data: { imageConfirmedAt: body.confirmed ? new Date() : null },
      });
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
      await sessionAccess(params.id, actor.id, "facilitate");
      requireValue(
        await prisma.participant.findUnique({
          where: { sessionId_userId: { sessionId: params.id, userId: params.userId } },
        }),
        404,
        "Participant not found in this session.",
      );
      const check = await prisma.participantHealthCheck.upsert({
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
    await sessionAccess(params.id, user.id, "facilitate");
    const snapshot = await sessionSnapshot(params.id, user.id);
    const gate = gateForRound(snapshot, 1);
    if (!gate.allowed) throw new PublicError(409, gate.reason);
    const updated = await prisma.kytSession.update({
      where: { id: params.id },
      data: { currentRound: 1, startedAt: new Date() },
    });
    await publish(params.id, "round.changed", { round: 1 });
    return { round: 1, startedAt: updated.startedAt };
  })
  .patch(
    "/api/sessions/:id/round",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      await sessionAccess(params.id, user.id, "facilitate");
      const snapshot = await sessionSnapshot(params.id, user.id);
      const gate = gateForRound(snapshot, body.round as Round);
      if (!gate.allowed) throw new PublicError(409, gate.reason);
      await prisma.kytSession.update({
        where: { id: params.id },
        data: { currentRound: body.round },
      });
      await publish(params.id, "round.changed", { round: body.round });
      return { round: body.round };
    },
    { body: t.Object({ round: t.Integer({ minimum: 0, maximum: 4 }) }) },
  )
  .patch(
    "/api/sessions/:id/status",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      await sessionAccess(params.id, user.id, "manage");
      if (body.status === "completed") {
        const gate = gateForCompletion(await sessionSnapshot(params.id, user.id));
        if (!gate.allowed) throw new PublicError(409, gate.reason);
      }
      const updated = await prisma.kytSession.update({
        where: { id: params.id },
        data: {
          status: body.status,
          completedAt:
            body.status === "completed" ? new Date() : body.status === "active" ? null : undefined,
        },
      });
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
    await sessionAccess(params.id, user.id, "manage");
    await prisma.kytSession.delete({ where: { id: params.id } });
    await publish(params.id, "session.deleted", { id: params.id });
    return { ok: true };
  })
  .post(
    "/api/sessions/:id/annotations",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      await sessionAccess(params.id, user.id, "write");
      const annotation = await prisma.annotation.create({
        data: {
          sessionId: params.id,
          round: 1,
          xRatio: body.xRatio,
          yRatio: body.yRatio,
          label: body.label?.trim() ?? "",
          authorId: user.id,
        },
      });
      await publish(params.id, "annotation.created", {
        ...annotation,
        createdAt: annotation.createdAt.toISOString(),
        updatedAt: annotation.updatedAt.toISOString(),
      });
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
      await sessionAccess(params.id, user.id, "write");
      const annotation = requireValue(
        await prisma.annotation.findFirst({
          where: { id: params.annotationId, sessionId: params.id },
        }),
        404,
        "Marker not found in this session.",
      );
      const updated = await prisma.annotation.update({
        where: { id: annotation.id },
        data: { xRatio: body.xRatio, yRatio: body.yRatio, label: body.label?.trim() },
      });
      await publish(params.id, "annotation.updated", {
        ...updated,
        createdAt: updated.createdAt.toISOString(),
        updatedAt: updated.updatedAt.toISOString(),
      });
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
    await sessionAccess(params.id, user.id, "write");
    const annotation = requireValue(
      await prisma.annotation.findFirst({
        where: { id: params.annotationId, sessionId: params.id },
      }),
      404,
      "Marker not found in this session.",
    );
    await prisma.annotation.delete({ where: { id: annotation.id } });
    await publish(params.id, "annotation.deleted", { id: annotation.id });
    return { ok: true };
  })
  .post(
    "/api/sessions/:id/hazards",
    async ({ request, params, body }) => {
      const parsed = hazardRequestSchema.safeParse(body);
      if (!parsed.success) throw new PublicError(400, "Please check the hazard statement fields.");
      const input = parsed.data;
      const user = await requireUser(request);
      await sessionAccess(params.id, user.id, "write");
      const created = await prisma.$transaction(async (tx) => {
        let annotationId = input.annotationId ?? null;
        if (annotationId)
          requireValue(
            await tx.annotation.findFirst({ where: { id: annotationId, sessionId: params.id } }),
            400,
            "Choose a marker from this session.",
          );
        if (!annotationId && input.xRatio !== undefined && input.yRatio !== undefined)
          annotationId = (
            await tx.annotation.create({
              data: {
                sessionId: params.id,
                round: 1,
                xRatio: input.xRatio,
                yRatio: input.yRatio,
                authorId: user.id,
              },
            })
          ).id;
        const hazard = await tx.hazard.create({
          data: {
            sessionId: params.id,
            annotationId,
            body: input.body,
            hazardFactor: input.hazardFactor,
            accidentType: input.accidentType,
            unsafeCondition: input.unsafeState,
            unsafeAction: input.unsafeAction,
            incidentType: input.accidentType,
            authorId: user.id,
          },
        });
        return {
          hazard,
          annotation: annotationId
            ? await tx.annotation.findUnique({ where: { id: annotationId } })
            : null,
        };
      });
      if (created.annotation)
        await publish(params.id, "annotation.created", {
          ...created.annotation,
          createdAt: created.annotation.createdAt.toISOString(),
          updatedAt: created.annotation.updatedAt.toISOString(),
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
      await sessionAccess(params.id, user.id, "write");
      const hazard = requireValue(
        await prisma.hazard.findFirst({ where: { id: params.hazardId, sessionId: params.id } }),
        404,
        "Hazard not found in this session.",
      );
      if (body.annotationId)
        requireValue(
          await prisma.annotation.findFirst({
            where: { id: body.annotationId, sessionId: params.id },
          }),
          400,
          "Choose a marker from this session.",
        );
      await prisma.hazard.update({
        where: { id: hazard.id },
        data: {
          body: body.body?.trim(),
          annotationId: body.annotationId,
          hazardFactor: body.hazardFactor?.trim(),
          accidentType: body.accidentType?.trim(),
          unsafeCondition: body.unsafeState?.trim(),
          unsafeAction: body.unsafeAction?.trim(),
          incidentType: body.accidentType?.trim(),
        },
      });
      const updated = await hazardPayload(params.id, hazard.id);
      await publish(params.id, "hazard.updated", updated);
      return updated;
    },
    {
      body: t.Partial(
        t.Object({
          body: t.String({ minLength: 1, maxLength: 1000 }),
          annotationId: t.Nullable(t.String()),
          hazardFactor: t.String({ maxLength: 500 }),
          accidentType: t.String({ maxLength: 100 }),
          unsafeState: t.String({ maxLength: 500 }),
          unsafeAction: t.String({ maxLength: 500 }),
        }),
      ),
    },
  )
  .delete("/api/sessions/:id/hazards/:hazardId", async ({ request, params }) => {
    const user = await requireUser(request);
    await sessionAccess(params.id, user.id, "write");
    const hazard = requireValue(
      await prisma.hazard.findFirst({ where: { id: params.hazardId, sessionId: params.id } }),
      404,
      "Hazard not found in this session.",
    );
    await prisma.hazard.delete({ where: { id: hazard.id } });
    await publish(params.id, "hazard.deleted", { id: hazard.id });
    return { ok: true };
  })
  .post("/api/sessions/:id/hazards/:hazardId/vote", async ({ request, params }) => {
    const user = await requireUser(request);
    await sessionAccess(params.id, user.id, "write");
    const result = await serializable(async (tx) => {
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
      await sessionAccess(params.id, user.id, "facilitate");
      const hazard = requireValue(
        await prisma.hazard.findFirst({
          where: { id: params.hazardId, sessionId: params.id },
          include: { hazardPoint: true },
        }),
        404,
        "Hazard not found in this session.",
      );
      if (
        body.isKey &&
        !hazard.hazardPoint &&
        (await prisma.hazardPoint.count({ where: { sessionId: params.id } })) >= 2 &&
        !body.override
      )
        throw new PublicError(
          409,
          "Select one or two key hazards. Use the explicit override only when the facilitator decides more are required.",
        );
      if (body.isKey)
        await prisma.hazardPoint.upsert({
          where: { hazardId: hazard.id },
          update: {},
          create: { sessionId: params.id, hazardId: hazard.id, createdById: user.id },
        });
      else if (hazard.hazardPoint)
        await prisma.hazardPoint.delete({ where: { hazardId: hazard.id } });
      const updated = await hazardPayload(params.id, hazard.id);
      await publish(params.id, "hazard.key-changed", updated);
      return updated;
    },
    { body: t.Object({ isKey: t.Boolean(), override: t.Optional(t.Boolean()) }) },
  )
  .patch(
    "/api/sessions/:id/hazards/:hazardId/risk",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      await sessionAccess(params.id, user.id, "facilitate");
      const point = requireValue(
        await prisma.hazardPoint.findFirst({
          where: { hazardId: params.hazardId, sessionId: params.id },
        }),
        404,
        "Confirmed key hazard not found in this session.",
      );
      await prisma.hazardPoint.update({
        where: { id: point.id },
        data: { severity: body.severity, likelihood: body.likelihood },
      });
      const updated = await hazardPayload(params.id, params.hazardId);
      await publish(params.id, "hazard.risk-changed", updated);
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
      await sessionAccess(params.id, user.id, "write");
      requireValue(
        await prisma.hazard.findFirst({
          where: { id: body.hazardId, sessionId: params.id, hazardPoint: { isNot: null } },
        }),
        400,
        "Choose a key hazard from this session.",
      );
      const measure = await prisma.measure.create({
        data: {
          sessionId: params.id,
          hazardId: body.hazardId,
          title: body.title.trim(),
          detail: body.detail?.trim() ?? "",
          category: body.category ?? "other",
          owner: body.owner?.trim() || null,
          dueDate: body.dueDate ? new Date(body.dueDate) : null,
          authorId: user.id,
        },
      });
      await publish(params.id, "measure.created", measure);
      return measure;
    },
    {
      body: t.Object({
        hazardId: t.String(),
        title: t.String({ minLength: 1, maxLength: 300 }),
        detail: t.Optional(t.String({ maxLength: 1000 })),
        category: t.Optional(t.String({ maxLength: 30 })),
        owner: t.Optional(t.String({ maxLength: 200 })),
        dueDate: t.Optional(t.String()),
      }),
    },
  )
  .patch(
    "/api/sessions/:id/measures/:measureId",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      await sessionAccess(params.id, user.id, "write");
      const measure = requireValue(
        await prisma.measure.findFirst({ where: { id: params.measureId, sessionId: params.id } }),
        404,
        "Countermeasure not found in this session.",
      );
      const data = {
        ...body,
        dueDate:
          body.dueDate === undefined ? undefined : body.dueDate ? new Date(body.dueDate) : null,
      };
      const updated = await prisma.measure.update({ where: { id: measure.id }, data });
      await publish(params.id, "measure.updated", updated);
      return updated;
    },
    {
      body: t.Partial(
        t.Object({
          title: t.String({ minLength: 1, maxLength: 300 }),
          detail: t.String({ maxLength: 1000 }),
          category: t.String({ maxLength: 30 }),
          owner: t.Nullable(t.String({ maxLength: 200 })),
          dueDate: t.Nullable(t.String()),
        }),
      ),
    },
  )
  .patch("/api/sessions/:id/measures/:measureId/adopt", async ({ request, params }) => {
    const user = await requireUser(request);
    await sessionAccess(params.id, user.id, "write");
    const measure = requireValue(
      await prisma.measure.findFirst({ where: { id: params.measureId, sessionId: params.id } }),
      404,
      "Countermeasure not found in this session.",
    );
    const updated = await prisma.measure.update({
      where: { id: measure.id },
      data: { adopted: !measure.adopted },
    });
    await publish(params.id, "measure.adoption-changed", updated);
    return updated;
  })
  .delete("/api/sessions/:id/measures/:measureId", async ({ request, params }) => {
    const user = await requireUser(request);
    await sessionAccess(params.id, user.id, "write");
    const measure = requireValue(
      await prisma.measure.findFirst({ where: { id: params.measureId, sessionId: params.id } }),
      404,
      "Countermeasure not found in this session.",
    );
    await prisma.$transaction([
      prisma.actionGoal.updateMany({
        where: { sessionId: params.id, measureId: measure.id },
        data: { measureId: null },
      }),
      prisma.measure.delete({ where: { id: measure.id } }),
    ]);
    await publish(params.id, "measure.deleted", { id: measure.id });
    return { ok: true };
  })
  .post(
    "/api/sessions/:id/goals",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      await sessionAccess(params.id, user.id, "write");
      if (body.measureId)
        requireValue(
          await prisma.measure.findFirst({
            where: { id: body.measureId, sessionId: params.id, adopted: true },
          }),
          400,
          "Choose an adopted priority control from this session.",
        );
      const goal = await serializable(async (tx) => {
        if (body.primary)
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
            body: body.body.trim(),
            callout: body.callout?.trim() ?? "",
            measureId: body.measureId || null,
            primary: body.primary ?? false,
            owner: body.owner?.trim() || null,
            dueDate: body.dueDate ? new Date(body.dueDate) : null,
            position: (aggregate._max.position ?? -1) + 1,
            authorId: user.id,
          },
        });
      });
      await publish(params.id, "goal.created", goal);
      return goal;
    },
    {
      body: t.Object({
        body: t.String({ minLength: 1, maxLength: 1000 }),
        callout: t.Optional(t.String({ maxLength: 200 })),
        measureId: t.Optional(t.String()),
        primary: t.Optional(t.Boolean()),
        owner: t.Optional(t.String({ maxLength: 200 })),
        dueDate: t.Optional(t.String()),
      }),
    },
  )
  .patch(
    "/api/sessions/:id/goals/:goalId",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      await sessionAccess(params.id, user.id, "write");
      const goal = requireValue(
        await prisma.actionGoal.findFirst({ where: { id: params.goalId, sessionId: params.id } }),
        404,
        "Team goal not found in this session.",
      );
      if (body.measureId)
        requireValue(
          await prisma.measure.findFirst({
            where: { id: body.measureId, sessionId: params.id, adopted: true },
          }),
          400,
          "Choose an adopted priority control from this session.",
        );
      const updated = await serializable(async (tx) => {
        if (body.primary)
          await tx.actionGoal.updateMany({
            where: { sessionId: params.id, id: { not: goal.id } },
            data: { primary: false },
          });
        return tx.actionGoal.update({
          where: { id: goal.id },
          data: {
            ...body,
            measureId: body.measureId === "" ? null : body.measureId,
            dueDate:
              body.dueDate === undefined ? undefined : body.dueDate ? new Date(body.dueDate) : null,
          },
        });
      });
      await publish(params.id, "goal.updated", updated);
      return updated;
    },
    {
      body: t.Partial(
        t.Object({
          body: t.String({ minLength: 1, maxLength: 1000 }),
          callout: t.String({ maxLength: 200 }),
          measureId: t.String(),
          primary: t.Boolean(),
          owner: t.Nullable(t.String({ maxLength: 200 })),
          dueDate: t.Nullable(t.String()),
        }),
      ),
    },
  )
  .delete("/api/sessions/:id/goals/:goalId", async ({ request, params }) => {
    const user = await requireUser(request);
    await sessionAccess(params.id, user.id, "write");
    const goal = requireValue(
      await prisma.actionGoal.findFirst({ where: { id: params.goalId, sessionId: params.id } }),
      404,
      "Team goal not found in this session.",
    );
    await prisma.actionGoal.delete({ where: { id: goal.id } });
    await publish(params.id, "goal.deleted", { id: goal.id });
    return { ok: true };
  })
  .post(
    "/api/sessions/:id/notes",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      await sessionAccess(params.id, user.id, "write");
      const note = await prisma.sessionNote.create({
        data: { sessionId: params.id, body: body.body.trim(), authorId: user.id },
      });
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
    await sessionAccess(params.id, user.id, "write");
    const note = requireValue(
      await prisma.sessionNote.findFirst({
        where: { id: params.noteId, sessionId: params.id, authorId: user.id },
      }),
      404,
      "You can delete only your own note.",
    );
    await prisma.sessionNote.delete({ where: { id: note.id } });
    await publish(params.id, "note.deleted", { id: note.id });
    return { ok: true };
  })
  .post("/api/sessions/:id/ai/review", async ({ request, params }) => {
    const user = await requireUser(request);
    await sessionAccess(params.id, user.id, "write");
    await rateLimit(`ai:${user.id}`, 10);
    if (!env.OPENAI_API_KEY)
      throw new PublicError(503, "AI assistance is unavailable because OpenAI is not configured.");
    const snapshot = await sessionSnapshot(params.id, user.id);
    if (![1, 3, 4].includes(snapshot.round))
      throw new PublicError(400, "AI round review is available in Rounds 1, 3, and 4.");
    const lockKey = `review:${params.id}:round:${snapshot.round}`;
    const suggestion = await enqueueAiSuggestion({
      sessionId: params.id,
      round: snapshot.round as 1 | 3 | 4,
      type: "round_review",
      actorId: user.id,
      lockKey,
      snapshot: aiInput({ session: safeAiSession(snapshot) }),
    });
    await publish(params.id, "ai.suggestion-pending", { key: lockKey, round: snapshot.round });
    return { suggestionId: suggestion.id, status: "pending" };
  })
  .post("/api/sessions/:id/ai/hazards/:hazardId", async ({ request, params }) => {
    const user = await requireUser(request);
    await sessionAccess(params.id, user.id, "write");
    await rateLimit(`ai:${user.id}`, 10);
    if (!env.OPENAI_API_KEY)
      throw new PublicError(503, "AI assistance is unavailable because OpenAI is not configured.");
    const hazard = requireValue(
      await prisma.hazard.findFirst({ where: { id: params.hazardId, sessionId: params.id } }),
      404,
      "Hazard not found in this session.",
    );
    const session = await sessionSnapshot(params.id, user.id);
    const lockKey = `review:${params.id}:hazard:${hazard.id}`;
    const suggestion = await enqueueAiSuggestion({
      sessionId: params.id,
      round: 1,
      type: "hazard_review",
      actorId: user.id,
      lockKey,
      snapshot: aiInput({
        session: safeAiSession(session),
        hazard: { body: hazard.body },
        itemId: hazard.id,
      }),
    });
    await publish(params.id, "ai.suggestion-pending", {
      key: lockKey,
      round: 1,
      itemId: hazard.id,
    });
    return { suggestionId: suggestion.id, status: "pending" };
  })
  .post("/api/sessions/:id/ai/measures/:measureId", async ({ request, params }) => {
    const user = await requireUser(request);
    await sessionAccess(params.id, user.id, "write");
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
    const suggestion = await enqueueAiSuggestion({
      sessionId: params.id,
      round: 3,
      type: "measure_rewrite",
      actorId: user.id,
      lockKey,
      snapshot: aiInput({ context: { hazard: measure.hazard.body, measure }, itemId: measure.id }),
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
    await sessionAccess(params.id, user.id, "write");
    await rateLimit(`ai:${user.id}`, 10);
    if (!env.OPENAI_API_KEY)
      throw new PublicError(503, "AI assistance is unavailable because OpenAI is not configured.");
    const goal = requireValue(
      await prisma.actionGoal.findFirst({
        where: { id: params.goalId, sessionId: params.id },
        include: { measure: true },
      }),
      404,
      "Team goal not found in this session.",
    );
    const lockKey = `review:${params.id}:goal:${goal.id}`;
    const suggestion = await enqueueAiSuggestion({
      sessionId: params.id,
      round: 4,
      type: "goal_rewrite",
      actorId: user.id,
      lockKey,
      snapshot: aiInput({ context: goal, itemId: goal.id }),
    });
    await publish(params.id, "ai.suggestion-pending", { key: lockKey, round: 4, itemId: goal.id });
    return { suggestionId: suggestion.id, status: "pending" };
  })
  .post(
    "/api/sessions/:id/ai/callouts",
    async ({ request, params, body }) => {
      const user = await requireUser(request);
      await sessionAccess(params.id, user.id, "write");
      await rateLimit(`ai:${user.id}`, 10);
      if (!env.OPENAI_API_KEY)
        throw new PublicError(
          503,
          "AI assistance is unavailable because OpenAI is not configured.",
        );
      const lockKey = `review:${params.id}:callouts:${Buffer.from(body.goal).toString("base64url").slice(0, 32)}`;
      const suggestion = await enqueueAiSuggestion({
        sessionId: params.id,
        round: 4,
        type: "callout_candidates",
        actorId: user.id,
        lockKey,
        snapshot: aiInput({ context: body }),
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
      await sessionAccess(params.id, user.id, "write");
      if (!(["adopted", "rejected"] as string[]).includes(params.decision))
        throw new PublicError(400, "Choose adopted or rejected.");
      const suggestion = requireValue(
        await prisma.aiSuggestion.findFirst({
          where: { id: params.suggestionId, sessionId: params.id },
        }),
        404,
        "AI suggestion not found in this session.",
      );
      const updated = await prisma.aiSuggestion.update({
        where: { id: suggestion.id },
        data: { status: params.decision },
      });
      await publish(params.id, `ai.suggestion-${params.decision}`, { id: updated.id });
      return updated;
    },
  )
  .post("/api/sessions/:id/chant", async ({ request, params }) => {
    const user = await requireUser(request);
    await sessionAccess(params.id, user.id, "manage");
    const snapshot = await sessionSnapshot(params.id, user.id);
    const goal = snapshot.goals.find((item) => item.primary) ?? snapshot.goals[0];
    if (!goal) throw new PublicError(409, "Save a team action goal before starting the team call.");
    await publish(params.id, "closing-call.started", {
      goalId: goal.id,
      goal: goal.body,
      callout: goal.callout,
    });
    return { ok: true };
  })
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
        answers.hazards.map(async (text, index) => {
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
          return prisma.hazard.create({
            data: {
              sessionId: session.id,
              body: text,
              annotationId: annotation?.id,
              authorId: user.id,
            },
          });
        }),
      );
      const key = hazards.find((hazard) => hazard.body === answers.keyHazard) ?? hazards[0];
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
        answers.controls.map((text) =>
          prisma.measure.create({
            data: {
              sessionId: session.id,
              hazardId: key.id,
              title: text,
              detail: text,
              category: "procedure",
              adopted: true,
              authorId: user.id,
            },
          }),
        ),
      );
      await prisma.actionGoal.create({
        data: {
          sessionId: session.id,
          body: answers.goal,
          callout: answers.callout,
          measureId: measures[0]?.id,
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
