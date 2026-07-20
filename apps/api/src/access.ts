import { Prisma } from "@prisma/client";

import { auth } from "./auth";
import { PublicError } from "./http";
import { prisma } from "./prisma";
import { serializable } from "./transactions";

export async function requireUser(request: Request) {
  const current = await auth.api.getSession({ headers: request.headers });
  if (!current) throw new PublicError(401, "Sign in to continue.");
  return current.user;
}

export async function teamAccess(teamId: string, userId: string, ownerOnly = false) {
  const membership = await prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId, userId } },
  });
  if (!membership || (ownerOnly && membership.role !== "owner"))
    throw new PublicError(
      403,
      ownerOnly ? "Only the team owner can do that." : "You do not have access to this team.",
    );
  return membership;
}

export async function sessionAccess(
  sessionId: string,
  userId: string,
  mode: "read" | "write" | "facilitate" | "manage" = "read",
) {
  const session = await prisma.kytSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      teamId: true,
      status: true,
      currentRound: true,
      mode: true,
      workflowVersion: true,
      participants: { where: { userId }, select: { role: true } },
    },
  });
  if (!session) throw new PublicError(404, "Training session not found.");
  const participant = session.participants[0];
  if (mode === "read") {
    if (!participant) await teamAccess(session.teamId, userId);
    return { session, role: participant?.role ?? "readonly" };
  }
  if (!participant) throw new PublicError(403, "Join this training session before contributing.");
  if ((mode === "facilitate" || mode === "manage") && participant.role !== "facilitator")
    throw new PublicError(403, "Only the facilitator can do that.");
  if (mode === "manage") return { session, role: participant.role };
  if (session.status !== "active")
    throw new PublicError(409, "This session is complete and read-only.");
  return { session, role: participant.role };
}

type SessionMutationMode = "write" | "facilitate" | "manage";

type LockedSession = {
  id: string;
  teamId: string;
  status: string;
  currentRound: number;
  mode: string;
  workflowVersion: number;
  teamCallCompletedAt: Date | null;
  teamCallRevision: number;
  updatedAt: Date;
};

export type LockedSessionAccess = {
  session: LockedSession;
  role: string;
};

export type SessionMutationOptions = {
  requireActive?: boolean;
  v2Rounds?: readonly number[];
  stageMessage?: string;
};

export async function lockedSessionAccess(
  tx: Prisma.TransactionClient,
  sessionId: string,
  userId: string,
  mode: SessionMutationMode,
  options: SessionMutationOptions = {},
): Promise<LockedSessionAccess> {
  const sessions = await tx.$queryRaw<LockedSession[]>(Prisma.sql`
    SELECT "id", "teamId", "status", "currentRound", "mode", "workflowVersion",
           "teamCallCompletedAt", "teamCallRevision", "updatedAt"
    FROM "KytSession"
    WHERE "id" = ${sessionId}
    FOR UPDATE
  `);
  const session = sessions[0];
  if (!session) throw new PublicError(404, "Training session not found.");

  const participant = await tx.participant.findUnique({
    where: { sessionId_userId: { sessionId, userId } },
    select: { role: true },
  });
  if (!participant) throw new PublicError(403, "Join this training session before contributing.");
  if ((mode === "facilitate" || mode === "manage") && participant.role !== "facilitator")
    throw new PublicError(403, "Only the facilitator can do that.");
  if (options.requireActive !== false && session.status !== "active")
    throw new PublicError(409, "This session is complete and read-only.");
  if (
    session.workflowVersion === 2 &&
    options.v2Rounds &&
    !options.v2Rounds.includes(session.currentRound)
  )
    throw new PublicError(
      409,
      options.stageMessage ?? "Return to the correct training step before making this change.",
    );
  return { session, role: participant.role };
}

export function sessionMutation<Result>(
  sessionId: string,
  userId: string,
  mode: SessionMutationMode,
  options: SessionMutationOptions,
  work: (tx: Prisma.TransactionClient, access: LockedSessionAccess) => Promise<Result>,
) {
  return serializable(async (tx) => {
    const access = await lockedSessionAccess(tx, sessionId, userId, mode, options);
    return work(tx, access);
  });
}

export async function taskAccess(taskId: string, userId: string) {
  const task = await prisma.task.findFirst({
    where: { id: taskId, creatorId: userId, deletedAt: null },
  });
  if (!task) throw new PublicError(404, "Training scenario not found.");
  return task;
}
