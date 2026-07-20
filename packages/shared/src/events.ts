import { z } from "zod";

import {
  aiSuggestionStatusSchema,
  controlCategorySchema,
  imageStatusSchema,
  ratioSchema,
  riskScoreSchema,
  sessionStatusSchema,
} from "./contracts";
import type {
  ActionGoal,
  AiActivity,
  AiSuggestion,
  Annotation,
  Hazard,
  Measure,
  Participant,
  SessionNote,
  SessionState,
} from "./index";

const dateSchema = z.string().datetime();
const nullableRiskSchema = riskScoreSchema.nullable();

export const participantEventEntitySchema = z
  .object({
    id: z.string(),
    name: z.string(),
    initials: z.string(),
    color: z.string(),
    role: z.enum(["facilitator", "member"]),
    online: z.boolean().default(false),
  })
  .strict();

export const annotationEventEntitySchema = z
  .object({
    id: z.string(),
    round: z.literal(1).default(1),
    xRatio: ratioSchema,
    yRatio: ratioSchema,
    label: z.string().default(""),
    authorId: z.string(),
    createdAt: dateSchema,
    updatedAt: dateSchema,
  })
  .passthrough();

export const hazardEventEntitySchema = z
  .object({
    id: z.string(),
    annotationId: z.string().nullable().default(null),
    body: z.string(),
    cause: z.string().nullable().optional(),
    phenomenon: z.string().nullable().optional(),
    hazardFactor: z.string().default(""),
    accidentType: z.string().default(""),
    unsafeState: z.string().default(""),
    unsafeAction: z.string().default(""),
    authorId: z.string(),
    voterIds: z.array(z.string()).default([]),
    isKey: z.boolean().default(false),
    severity: nullableRiskSchema.default(null),
    likelihood: nullableRiskSchema.default(null),
    createdAt: dateSchema.optional(),
    updatedAt: dateSchema.optional(),
    // Transitional aliases accepted from older API records. They are normalized by
    // reduceSessionEvent and are not part of the public Hazard contract.
    unsafeCondition: z.string().optional(),
    incidentType: z.string().optional(),
  })
  .passthrough();

export const measureEventEntitySchema = z
  .object({
    id: z.string(),
    hazardId: z.string(),
    title: z.string(),
    detail: z.string().default(""),
    category: controlCategorySchema,
    adopted: z.boolean().default(false),
    authorId: z.string(),
    owner: z.string().nullable().optional(),
    timing: z.string().nullable().optional(),
    verification: z.string().nullable().optional(),
    dueDate: dateSchema.nullable().optional(),
  })
  .passthrough();

export const actionGoalEventEntitySchema = z
  .object({
    id: z.string(),
    authorId: z.string(),
    body: z.string(),
    callout: z.string().default(""),
    measureId: z.string().nullable().default(null),
    primary: z.boolean().default(false),
    position: z.number().int().min(0).optional(),
    owner: z.string().nullable().optional(),
    dueDate: dateSchema.nullable().optional(),
  })
  .passthrough();

export const sessionNoteEventEntitySchema = z
  .object({
    id: z.string(),
    body: z.string(),
    authorId: z.string(),
    authorName: z.string(),
    createdAt: dateSchema,
  })
  .passthrough();

export const aiSuggestionEventEntitySchema = z
  .object({
    id: z.string(),
    round: z.number().int().min(1).max(4),
    suggestionType: z.string(),
    status: aiSuggestionStatusSchema,
    result: z.unknown(),
    modelId: z.string(),
    createdAt: dateSchema,
  })
  .passthrough();

const envelope = <T extends string, P extends z.ZodTypeAny>(type: T, payload: P) =>
  z
    .object({
      type: z.literal(type),
      payload,
      at: dateSchema,
    })
    .strict();

const idPayload = z.object({ id: z.string() }).strict();
const aiLifecyclePayload = z
  .object({
    key: z.string(),
    round: z.number().int().min(1).max(4),
    itemId: z.string().optional(),
    error: z.string().optional(),
    suggestion: aiSuggestionEventEntitySchema.optional(),
  })
  .strict();

export const sessionEventSchema = z.discriminatedUnion("type", [
  envelope(
    "participant.joined",
    z.object({ userId: z.string(), participant: participantEventEntitySchema.optional() }).strict(),
  ),
  envelope(
    "participant.health-changed",
    z
      .object({
        userId: z.string(),
        fitForWork: z.boolean(),
        ready: z.boolean(),
        note: z.string().default(""),
        checkedAt: dateSchema,
      })
      .strict(),
  ),
  envelope(
    "preparation.image-confirmed",
    z.object({ confirmed: z.boolean(), confirmedAt: dateSchema.nullable() }).strict(),
  ),
  envelope("annotation.created", annotationEventEntitySchema),
  envelope("annotation.updated", annotationEventEntitySchema),
  envelope("annotation.deleted", idPayload),
  envelope("hazard.created", hazardEventEntitySchema),
  envelope("hazard.updated", hazardEventEntitySchema),
  envelope("hazard.deleted", idPayload),
  envelope("vote.created", z.object({ hazardId: z.string(), voterId: z.string() }).strict()),
  envelope("vote.deleted", z.object({ hazardId: z.string(), voterId: z.string() }).strict()),
  envelope(
    "vote.changed",
    z
      .object({
        hazardId: z.string().optional(),
        voterId: z.string().optional(),
        active: z.boolean().optional(),
        removed: z.string().optional(),
      })
      .passthrough(),
  ),
  envelope("hazard.key-changed", hazardEventEntitySchema),
  envelope("hazard.risk-changed", hazardEventEntitySchema),
  envelope("measure.created", measureEventEntitySchema),
  envelope("measure.updated", measureEventEntitySchema),
  envelope("measure.adoption-changed", measureEventEntitySchema),
  envelope("measure.deleted", idPayload),
  envelope("goal.created", actionGoalEventEntitySchema),
  envelope("goal.updated", actionGoalEventEntitySchema),
  envelope("goal.deleted", idPayload),
  envelope(
    "round.changed",
    z
      .object({
        round: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
      })
      .strict(),
  ),
  envelope(
    "session.status-changed",
    z
      .object({ status: sessionStatusSchema, completedAt: dateSchema.nullable().optional() })
      .strict(),
  ),
  envelope("session.deleted", idPayload),
  envelope(
    "scenario.image-status-changed",
    z
      .object({
        taskId: z.string(),
        status: imageStatusSchema,
        imageUrl: z.string().nullable().optional(),
        imageError: z.string().nullable().optional(),
        imageVersion: z.number().int().min(0).optional(),
      })
      .strict(),
  ),
  envelope(
    "scenario.image-ready",
    z
      .object({
        taskId: z.string(),
        imageUrl: z.string(),
        imageVersion: z.number().int().min(0).optional(),
      })
      .strict(),
  ),
  envelope("note.created", sessionNoteEventEntitySchema),
  envelope("note.deleted", idPayload),
  envelope("ai.suggestion-pending", aiLifecyclePayload),
  envelope("ai.suggestion-created", aiLifecyclePayload),
  envelope("ai.suggestion-failed", aiLifecyclePayload),
  envelope("ai.suggestion-adopted", z.object({ id: z.string() }).strict()),
  envelope("ai.suggestion-rejected", z.object({ id: z.string() }).strict()),
  envelope("review.created", z.object({ review: z.unknown() }).strict()),
  envelope(
    "closing-call.started",
    z.object({ goalId: z.string(), goal: z.string(), callout: z.string() }).strict(),
  ),
  envelope(
    "team-call.reset",
    z.object({ completedAt: z.null(), revision: z.number().int().min(0) }).strict(),
  ),
  envelope(
    "team-call.completed",
    z
      .object({ completedAt: dateSchema.nullable().optional(), revision: z.number().int().min(0) })
      .strict(),
  ),
  // Transitional alias for the existing closing-call event family.
  envelope(
    "closing-call.completed",
    z.object({ completedAt: dateSchema.nullable().optional() }).strict(),
  ),
  envelope("presence.updated", z.object({ userIds: z.array(z.string()) }).strict()),
]);

export type SessionEvent = z.infer<typeof sessionEventSchema>;
export type SessionEventType = SessionEvent["type"];
export type SessionEventPayload<T extends SessionEventType> = Extract<
  SessionEvent,
  { type: T }
>["payload"];

export function createSessionEvent<T extends SessionEventType>(
  type: T,
  payload: SessionEventPayload<T>,
  at = new Date().toISOString(),
) {
  return sessionEventSchema.parse({ type, payload, at }) as Extract<SessionEvent, { type: T }>;
}

export const websocketMessageSchema = z.union([
  sessionEventSchema,
  z.object({ type: z.literal("pong"), at: dateSchema.optional() }).strict(),
]);

export type WebsocketMessage = z.infer<typeof websocketMessageSchema>;

export function parseSessionEvent(input: unknown): SessionEvent | null {
  const parsed = sessionEventSchema.safeParse(input);
  return parsed.success ? parsed.data : null;
}

const replace = <T extends { id: string }>(items: T[], item: T) => {
  const index = items.findIndex((value) => value.id === item.id);
  if (index < 0) return [...items, item];
  return items.map((value, current) => (current === index ? item : value));
};

const normalizeHazard = (
  value: z.infer<typeof hazardEventEntitySchema>,
  previous?: Hazard,
): Hazard => ({
  id: value.id,
  annotationId: value.annotationId,
  body: value.body,
  cause: value.cause === undefined ? (previous?.cause ?? null) : value.cause,
  phenomenon: value.phenomenon === undefined ? (previous?.phenomenon ?? null) : value.phenomenon,
  hazardFactor: value.hazardFactor,
  accidentType: value.accidentType || value.incidentType || "",
  unsafeState: value.unsafeState || value.unsafeCondition || "",
  unsafeAction: value.unsafeAction,
  authorId: value.authorId,
  voterIds: value.voterIds,
  isKey: value.isKey,
  severity: value.severity,
  likelihood: value.likelihood,
  createdAt: value.createdAt,
  updatedAt: value.updatedAt,
});

const normalizeMeasure = (
  value: z.infer<typeof measureEventEntitySchema>,
  previous?: Measure,
): Measure => ({
  id: value.id,
  hazardId: value.hazardId,
  title: value.title,
  detail: value.detail,
  category: value.category,
  adopted: value.adopted,
  authorId: value.authorId,
  owner: value.owner === undefined ? (previous?.owner ?? null) : value.owner,
  timing: value.timing === undefined ? (previous?.timing ?? null) : value.timing,
  verification:
    value.verification === undefined ? (previous?.verification ?? null) : value.verification,
  dueDate: value.dueDate === undefined ? (previous?.dueDate ?? null) : value.dueDate,
});

type AiLifecycleEvent = Extract<
  SessionEvent,
  { type: "ai.suggestion-pending" | "ai.suggestion-created" | "ai.suggestion-failed" }
>;
const activity = (event: AiLifecycleEvent, status: AiActivity["status"]): AiActivity => ({
  key: event.payload.key,
  status,
  round: event.payload.round,
  itemId: event.payload.itemId,
  error: event.payload.error,
});

function cascadeHazardRemoval(session: SessionState, hazardIds: Set<string>) {
  const removedMeasureIds = new Set(
    session.measures.filter((item) => hazardIds.has(item.hazardId)).map((item) => item.id),
  );
  return {
    hazards: session.hazards.filter((item) => !hazardIds.has(item.id)),
    measures: session.measures.filter((item) => !hazardIds.has(item.hazardId)),
    goals: session.goals.map((item) =>
      removedMeasureIds.has(item.measureId ?? "") ? { ...item, measureId: null } : item,
    ),
  };
}

/** Applies a validated session event without mutating the current cache value. */
export function reduceSessionEvent(session: SessionState, event: SessionEvent): SessionState {
  const updatedAt = event.at;
  switch (event.type) {
    case "participant.joined":
      return event.payload.participant
        ? {
            ...session,
            participants: replace(session.participants, event.payload.participant as Participant),
            updatedAt,
          }
        : session;
    case "participant.health-changed":
      return {
        ...session,
        healthChecks: session.healthChecks.some((check) => check.userId === event.payload.userId)
          ? session.healthChecks.map((check) =>
              check.userId === event.payload.userId ? event.payload : check,
            )
          : [...session.healthChecks, event.payload],
        updatedAt,
      };
    case "preparation.image-confirmed":
      return { ...session, imageConfirmedAt: event.payload.confirmedAt, updatedAt };
    case "annotation.created":
    case "annotation.updated":
      return {
        ...session,
        annotations: replace(session.annotations, event.payload as Annotation),
        updatedAt,
      };
    case "annotation.deleted": {
      const hazardIds = new Set(
        session.hazards
          .filter((item) => item.annotationId === event.payload.id)
          .map((item) => item.id),
      );
      return {
        ...session,
        annotations: session.annotations.filter((item) => item.id !== event.payload.id),
        ...cascadeHazardRemoval(session, hazardIds),
        updatedAt,
      };
    }
    case "hazard.created":
    case "hazard.updated":
    case "hazard.key-changed":
    case "hazard.risk-changed": {
      const previous =
        event.type === "hazard.created"
          ? undefined
          : session.hazards.find((hazard) => hazard.id === event.payload.id);
      return {
        ...session,
        hazards: replace(session.hazards, normalizeHazard(event.payload, previous)),
        updatedAt,
      };
    }
    case "hazard.deleted":
      return {
        ...session,
        ...cascadeHazardRemoval(session, new Set([event.payload.id])),
        updatedAt,
      };
    case "vote.created":
    case "vote.deleted":
      return {
        ...session,
        hazards: session.hazards.map((hazard) =>
          hazard.id !== event.payload.hazardId
            ? hazard
            : {
                ...hazard,
                voterIds:
                  event.type === "vote.created"
                    ? [...new Set([...hazard.voterIds, event.payload.voterId])]
                    : hazard.voterIds.filter((id) => id !== event.payload.voterId),
              },
        ),
        updatedAt,
      };
    case "vote.changed":
      return !event.payload.hazardId || !event.payload.voterId || event.payload.active === undefined
        ? session
        : reduceSessionEvent(session, {
            type: event.payload.active ? "vote.created" : "vote.deleted",
            payload: { hazardId: event.payload.hazardId, voterId: event.payload.voterId },
            at: event.at,
          });
    case "measure.created":
    case "measure.updated":
    case "measure.adoption-changed": {
      const previous =
        event.type === "measure.created"
          ? undefined
          : session.measures.find((measure) => measure.id === event.payload.id);
      return {
        ...session,
        measures: replace(session.measures, normalizeMeasure(event.payload, previous)),
        updatedAt,
      };
    }
    case "measure.deleted":
      return {
        ...session,
        measures: session.measures.filter((item) => item.id !== event.payload.id),
        goals: session.goals.map((item) =>
          item.measureId === event.payload.id ? { ...item, measureId: null } : item,
        ),
        updatedAt,
      };
    case "goal.created":
    case "goal.updated": {
      const goals = replace(session.goals, event.payload as ActionGoal);
      return {
        ...session,
        goals: goals.sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
        updatedAt,
      };
    }
    case "goal.deleted":
      return {
        ...session,
        goals: session.goals.filter((item) => item.id !== event.payload.id),
        updatedAt,
      };
    case "round.changed":
      return { ...session, round: event.payload.round, updatedAt };
    case "session.status-changed":
      return {
        ...session,
        status: event.payload.status,
        completedAt:
          event.payload.completedAt ?? (event.payload.status === "completed" ? event.at : null),
        updatedAt,
      };
    case "session.deleted":
      return session;
    case "scenario.image-status-changed":
      return event.payload.taskId !== session.scenario.id
        ? session
        : {
            ...session,
            scenario: {
              ...session.scenario,
              imageStatus: event.payload.status,
              imageUrl: event.payload.imageUrl ?? session.scenario.imageUrl,
              imageError: event.payload.imageError,
              imageVersion: event.payload.imageVersion ?? session.scenario.imageVersion,
            },
            updatedAt,
          };
    case "scenario.image-ready":
      return event.payload.taskId !== session.scenario.id
        ? session
        : {
            ...session,
            scenario: {
              ...session.scenario,
              imageStatus: "ready",
              imageUrl: event.payload.imageUrl,
              imageError: null,
              imageVersion: event.payload.imageVersion ?? session.scenario.imageVersion,
            },
            updatedAt,
          };
    case "note.created":
      return {
        ...session,
        notes: replace(session.notes ?? [], event.payload as SessionNote),
        updatedAt,
      };
    case "note.deleted":
      return {
        ...session,
        notes: (session.notes ?? []).filter((item) => item.id !== event.payload.id),
        updatedAt,
      };
    case "ai.suggestion-pending": {
      const next = activity(event, "pending");
      return { ...session, aiActivity: { ...session.aiActivity, [next.key]: next }, updatedAt };
    }
    case "ai.suggestion-created": {
      const next = activity(event, "completed");
      return {
        ...session,
        suggestions: event.payload.suggestion
          ? replace(session.suggestions ?? [], event.payload.suggestion as AiSuggestion)
          : session.suggestions,
        aiActivity: { ...session.aiActivity, [next.key]: next },
        updatedAt,
      };
    }
    case "ai.suggestion-failed": {
      const next = activity(event, "failed");
      return { ...session, aiActivity: { ...session.aiActivity, [next.key]: next }, updatedAt };
    }
    case "ai.suggestion-adopted":
    case "ai.suggestion-rejected":
      return {
        ...session,
        suggestions: (session.suggestions ?? []).map((item) =>
          item.id === event.payload.id
            ? { ...item, status: event.type === "ai.suggestion-adopted" ? "adopted" : "rejected" }
            : item,
        ),
        updatedAt,
      };
    case "review.created":
      return { ...session, review: event.payload.review, updatedAt };
    case "closing-call.started":
      return { ...session, activeTeamCall: { ...event.payload, startedAt: event.at }, updatedAt };
    case "team-call.reset":
      return {
        ...session,
        teamCallCompletedAt: null,
        teamCallRevision: event.payload.revision,
        updatedAt,
      };
    case "team-call.completed":
      return {
        ...session,
        teamCallCompletedAt: event.payload.completedAt ?? event.at,
        teamCallRevision: event.payload.revision,
        updatedAt,
      };
    case "closing-call.completed":
      return {
        ...session,
        teamCallCompletedAt: event.payload.completedAt ?? event.at,
        updatedAt,
      };
    case "presence.updated":
      return {
        ...session,
        participants: session.participants.map((item) => ({
          ...item,
          online: event.payload.userIds.includes(item.id),
        })),
      };
  }
}
