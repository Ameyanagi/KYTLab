import { buildImagePrompt, type ImageGenerationRequest, type VisualStyle } from "@kytlab/shared";
import { Prisma } from "@prisma/client";

import { env } from "./env";
import { PublicError } from "./http";
import { buildSourceGuidedImagePrompt, generateWorksiteIllustrationFromPrompt } from "./openai";
import { prisma } from "./prisma";
import { publishSession } from "./realtime";
import { getStoredFile, putStoredFile } from "./storage";

let processing = false;

export type ImageGenerationMode = "prompt" | "source_image";

export async function enqueueImage(taskId: string, request?: ImageGenerationRequest) {
  try {
    return await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "Task" WHERE "id" = ${taskId} FOR UPDATE`;
      const active = await tx.imageJob.findFirst({
        where: { taskId, status: { in: ["queued", "running"] } },
      });
      if (active) return active;
      const task = await tx.task.findUniqueOrThrow({ where: { id: taskId } });
      const generationMode = (request?.mode ?? task.imageGenerationMode) as ImageGenerationMode;
      if (!(["prompt", "source_image"] as const).includes(generationMode))
        throw new PublicError(409, "Choose prompt or source-image generation.");
      if (generationMode === "source_image" && !task.sourceImageKey)
        throw new PublicError(
          409,
          "Upload a reference image before using source-image generation.",
        );
      if (
        request?.mode === "source_image" &&
        (request.sourceTaskId !== task.id || request.sourceImageVersion !== task.sourceImageVersion)
      )
        throw new PublicError(
          409,
          "The selected reference image has changed. Refresh the scenario and try again.",
        );
      const sourceImageKey = generationMode === "source_image" ? task.sourceImageKey : null;
      const basePrompt = buildImagePrompt({
        ...task,
        visualStyle: task.visualStyle as VisualStyle,
      });
      const prompt =
        generationMode === "source_image" ? buildSourceGuidedImagePrompt(basePrompt) : basePrompt;
      const imageVersion = task.imageVersion + 1;
      const imageKey = `task-${taskId}-v${imageVersion}.png`;
      await tx.task.update({
        where: { id: taskId },
        data: {
          imageStatus: "generating",
          imageError: null,
          imagePrompt: prompt,
          imageVersion,
          imageGenerationMode: generationMode,
        },
      });
      return tx.imageJob.create({
        data: {
          taskId,
          prompt,
          imageKey,
          imageVersion,
          generationMode,
          sourceImageKey,
        },
      });
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const active = await prisma.imageJob.findFirst({
        where: { taskId, status: { in: ["queued", "running"] } },
      });
      if (active) return active;
    }
    throw error;
  }
}

async function processOne() {
  if (processing) return;
  processing = true;
  try {
    const job = await prisma.imageJob.findFirst({
      where: { status: "queued", runAt: { lte: new Date() } },
      orderBy: { createdAt: "asc" },
      include: { task: true },
    });
    if (!job) return;
    const claimed = await prisma.imageJob.updateMany({
      where: { id: job.id, status: "queued" },
      data: { status: "running", attempts: { increment: 1 } },
    });
    if (!claimed.count) return;
    try {
      const source = job.sourceImageKey ? await getStoredFile(job.sourceImageKey) : null;
      if (job.generationMode === "source_image" && !source)
        throw new Error("The stored reference image is unavailable.");
      const generated = await generateWorksiteIllustrationFromPrompt(
        job.prompt,
        source && job.sourceImageKey
          ? {
              bytes: source.bytes,
              contentType: source.contentType,
              fileName: job.sourceImageKey,
            }
          : undefined,
      );
      await putStoredFile(job.imageKey, generated.bytes, "image/png");
      const task = await prisma.task.update({
        where: { id: job.taskId },
        data: { imageUrl: `/api/files/${job.imageKey}`, imageStatus: "ready", imageError: null },
      });
      await prisma.imageJob.update({
        where: { id: job.id },
        data: { status: "completed", error: null },
      });
      const sessions = await prisma.kytSession.findMany({
        where: { taskId: job.taskId },
        select: { id: true },
      });
      await Promise.all(
        sessions.map((session) =>
          publishSession(session.id, "scenario.image-ready", {
            imageUrl: task.imageUrl,
            taskId: task.id,
            imageVersion: job.imageVersion,
          }),
        ),
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : "Image generation failed";
      const attempts = job.attempts + 1;
      const status =
        typeof error === "object" && error && "status" in error
          ? Number((error as { status?: unknown }).status)
          : 0;
      const transient = status === 429 || status >= 500 || status === 0;
      if (transient && attempts < 3)
        await prisma.imageJob.update({
          where: { id: job.id },
          data: {
            status: "queued",
            runAt: new Date(Date.now() + 10_000 * 2 ** (attempts - 1)),
            error: message,
          },
        });
      else {
        await prisma.$transaction([
          prisma.imageJob.update({
            where: { id: job.id },
            data: { status: "failed", error: message },
          }),
          prisma.task.update({
            where: { id: job.taskId },
            data: {
              imageStatus: "failed",
              imageError: "Illustration generation failed. You can retry.",
            },
          }),
        ]);
      }
    }
  } finally {
    processing = false;
  }
}

export async function reconcileImageJobs() {
  const stale = new Date(Date.now() - Math.max(300_000, env.OPENAI_TIMEOUT_MS + 60_000));
  await prisma.imageJob.updateMany({
    where: { status: "running", updatedAt: { lt: stale } },
    data: { status: "queued", runAt: new Date() },
  });
  await prisma.task.updateMany({
    where: {
      imageStatus: "generating",
      updatedAt: { lt: stale },
      imageJobs: { none: { status: { in: ["queued", "running"] } } },
    },
    data: {
      imageStatus: "failed",
      imageError: "Illustration generation was interrupted. Please retry.",
    },
  });
}

export function startImageWorker() {
  reconcileImageJobs().catch(console.error);
  const timer = setInterval(() => {
    processOne().catch(console.error);
  }, 2_000);
  const reconcile = setInterval(() => {
    reconcileImageJobs().catch(console.error);
  }, 60_000);
  timer.unref?.();
  reconcile.unref?.();
}
