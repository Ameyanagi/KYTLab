import { prisma } from "./prisma";
import { Prisma } from "@prisma/client";
import { buildImagePrompt } from "@kytlab/shared";
import { generateWorksiteIllustrationFromPrompt } from "./openai";
import { publishSession } from "./realtime";
import { putStoredFile } from "./storage";
import { env } from "./env";
let processing = false;

export async function enqueueImage(taskId: string) {
  try {
    return await prisma.$transaction(async (tx) => {
      const active = await tx.imageJob.findFirst({
        where: { taskId, status: { in: ["queued", "running"] } },
      });
      if (active) return active;
      const task = await tx.task.findUniqueOrThrow({ where: { id: taskId } });
      const prompt = buildImagePrompt(task);
      const imageVersion = task.imageVersion + 1;
      const imageKey = `task-${taskId}-v${imageVersion}.png`;
      await tx.task.update({
        where: { id: taskId },
        data: { imageStatus: "generating", imageError: null, imagePrompt: prompt, imageVersion },
      });
      return tx.imageJob.create({ data: { taskId, prompt, imageKey, imageVersion } });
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
      const generated = await generateWorksiteIllustrationFromPrompt(job.prompt);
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
