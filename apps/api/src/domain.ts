import type { SessionState } from "@kytlab/shared";
import type { Prisma } from "@prisma/client";

import { requireValue } from "./http";
import { prisma } from "./prisma";

const colors = ["#175f4c", "#93451f", "#4a5b8f", "#8a4f72", "#3c7b83", "#7d6634"];
const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
const colorFor = (id: string) =>
  colors[[...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % colors.length];

type SessionReader = Pick<Prisma.TransactionClient, "kytSession">;

export async function hydrateSession(
  id: string,
  viewerUserId: string,
  onlineUserIds: string[] = [],
  database: SessionReader = prisma,
): Promise<SessionState> {
  const value = requireValue(
    await database.kytSession.findUnique({
      where: { id },
      include: {
        task: true,
        team: { include: { members: { where: { userId: viewerUserId } } } },
        participants: { include: { user: true }, orderBy: { createdAt: "asc" } },
        annotations: { orderBy: { createdAt: "asc" } },
        hazards: { include: { votes: true, hazardPoint: true }, orderBy: { createdAt: "asc" } },
        measures: { orderBy: { createdAt: "asc" } },
        goals: { orderBy: { position: "asc" } },
        notes: { include: { author: true }, orderBy: { createdAt: "asc" } },
        suggestions: { include: { job: true }, orderBy: { createdAt: "desc" }, take: 50 },
        healthChecks: { orderBy: { checkedAt: "asc" } },
      },
    }),
    404,
    "Training session not found.",
  );
  const participant = value.participants.find((item) => item.userId === viewerUserId);
  const facilitator = value.participants.find((item) => item.role === "facilitator");
  return {
    id: value.id,
    title: value.title,
    teamName: value.team.name,
    status:
      value.status === "completed"
        ? "completed"
        : value.status === "archived"
          ? "archived"
          : "active",
    round: Math.min(4, Math.max(0, value.currentRound)) as 0 | 1 | 2 | 3 | 4,
    mode: value.mode === "daily" ? "daily" : "standard",
    workflowVersion: value.workflowVersion === 2 ? 2 : 1,
    scenario: {
      id: value.task.id,
      title: value.task.title,
      situation: value.task.situation,
      background: value.task.background,
      location: value.task.location,
      people: value.task.people,
      tools: value.task.tools,
      notes: value.task.notes,
      imageUrl: value.task.imageUrl ?? "/worksite-realistic.webp",
      imageStatus: value.task.imageStatus as "pending" | "generating" | "ready" | "failed",
      imageError: value.task.imageError,
      imageVersion: value.task.imageVersion,
    },
    participants: value.participants.map(({ user, role }) => ({
      id: user.id,
      name: user.name,
      initials: initials(user.name),
      color: colorFor(user.id),
      role: role === "facilitator" ? "facilitator" : "member",
      online: onlineUserIds.includes(user.id),
    })),
    healthChecks: value.healthChecks.map((check) => ({
      userId: check.userId,
      fitForWork: check.fitForWork,
      ready: check.ready,
      note: check.note,
      checkedAt: check.checkedAt.toISOString(),
    })),
    annotations: value.annotations.map((annotation) => ({
      id: annotation.id,
      round: 1,
      xRatio: annotation.xRatio,
      yRatio: annotation.yRatio,
      label: annotation.label,
      authorId: annotation.authorId,
      createdAt: annotation.createdAt.toISOString(),
      updatedAt: annotation.updatedAt.toISOString(),
    })),
    hazards: value.hazards.map((hazard) => ({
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
      severity: (hazard.hazardPoint?.severity as 1 | 2 | 3 | null) ?? null,
      likelihood: (hazard.hazardPoint?.likelihood as 1 | 2 | 3 | null) ?? null,
      createdAt: hazard.createdAt.toISOString(),
      updatedAt: hazard.updatedAt.toISOString(),
    })),
    measures: value.measures.map((measure) => ({
      id: measure.id,
      hazardId: measure.hazardId,
      title: measure.title,
      detail: measure.detail,
      category: measure.category as SessionState["measures"][number]["category"],
      adopted: measure.adopted,
      authorId: measure.authorId,
      owner: measure.owner,
      timing: measure.timing,
      verification: measure.verification,
      dueDate: measure.dueDate?.toISOString() ?? null,
    })),
    goals: value.goals.map((goal) => ({
      id: goal.id,
      authorId: goal.authorId,
      body: goal.body,
      callout: goal.callout,
      measureId: goal.measureId,
      primary: goal.primary,
      position: goal.position,
      owner: goal.owner,
      dueDate: goal.dueDate?.toISOString() ?? null,
    })),
    facilitatorId: facilitator?.userId ?? "",
    viewer: {
      id: viewerUserId,
      role:
        participant?.role === "facilitator" ? "facilitator" : participant ? "member" : "readonly",
    },
    ...(participant?.role === "facilitator" ? { shareToken: value.shareToken } : {}),
    notes: value.notes.map((note) => ({
      id: note.id,
      body: note.body,
      authorId: note.authorId,
      authorName: note.author.name,
      createdAt: note.createdAt.toISOString(),
    })),
    suggestions: value.suggestions.map((suggestion) => ({
      id: suggestion.id,
      round: suggestion.round,
      suggestionType: suggestion.suggestionType,
      status: suggestion.status as "pending" | "adopted" | "rejected",
      result: suggestion.result,
      modelId: suggestion.modelId,
      createdAt: suggestion.createdAt.toISOString(),
    })),
    completedAt: value.completedAt?.toISOString() ?? null,
    teamCallCompletedAt: value.teamCallCompletedAt?.toISOString() ?? null,
    teamCallRevision: value.teamCallRevision,
    imageConfirmedAt: value.imageConfirmedAt?.toISOString() ?? null,
    startedAt: value.startedAt?.toISOString() ?? null,
    review: value.review,
    createdAt: value.createdAt.toISOString(),
    updatedAt: value.updatedAt.toISOString(),
  };
}
