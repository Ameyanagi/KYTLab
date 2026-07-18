import { auth } from "./auth";
import { prisma } from "./prisma";
import { PublicError } from "./http";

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

export async function taskAccess(taskId: string, userId: string) {
  const task = await prisma.task.findFirst({
    where: { id: taskId, creatorId: userId, deletedAt: null },
  });
  if (!task) throw new PublicError(404, "Training scenario not found.");
  return task;
}
