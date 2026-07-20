import { describe, expect, test } from "bun:test";

import {
  createSessionEvent,
  parseSessionEvent,
  reduceSessionEvent,
  type SessionEvent,
  type SessionState,
} from "./index";

const at = "2026-07-18T12:00:00.000Z";
const session = (): SessionState => ({
  id: "session-1",
  title: "Training",
  teamName: "Operations",
  status: "active",
  round: 1,
  scenario: {
    id: "task-1",
    title: "Loading",
    situation: "Work",
    location: "Bay",
    people: "Two",
    tools: "Forklift",
    notes: "",
    imageUrl: "/old.png",
    imageStatus: "generating",
    imageVersion: 1,
  },
  participants: [
    {
      id: "user-1",
      name: "Faye",
      initials: "F",
      color: "#123",
      role: "facilitator",
      online: false,
    },
    { id: "user-2", name: "Mo", initials: "M", color: "#456", role: "member", online: false },
  ],
  healthChecks: [],
  annotations: [],
  hazards: [],
  measures: [],
  goals: [],
  facilitatorId: "user-1",
  viewer: { id: "user-1", role: "facilitator" },
  notes: [],
  suggestions: [],
  updatedAt: "2026-07-18T11:00:00.000Z",
});

function checked(value: unknown): SessionEvent {
  const event = parseSessionEvent(value);
  expect(event).not.toBeNull();
  return event!;
}

const annotation = {
  id: "a1",
  round: 1 as const,
  xRatio: 0.25,
  yRatio: 0.5,
  label: "Forklift",
  authorId: "user-2",
  createdAt: at,
  updatedAt: at,
};
const hazard = {
  id: "h1",
  annotationId: "a1",
  body: "The load blocks the route, and the operator travels forward, striking a pedestrian.",
  hazardFactor: "Restricted view",
  accidentType: "collision",
  unsafeState: "The load blocks the route",
  unsafeAction: "The operator travels forward",
  authorId: "user-2",
  voterIds: [],
  isKey: false,
  severity: null,
  likelihood: null,
  createdAt: at,
  updatedAt: at,
};
const measure = {
  id: "m1",
  hazardId: "h1",
  title: "Use a spotter",
  detail: "Stop before moving",
  category: "procedure" as const,
  adopted: true,
  authorId: "user-2",
};
const goal = {
  id: "g1",
  authorId: "u1",
  body: "When visibility is blocked, we will use a spotter.",
  callout: "Route clear — CHECK!",
  measureId: "m1",
  primary: true,
  position: 0,
};

describe("session event validation", () => {
  test("constructs typed event envelopes with a stable timestamp", () => {
    expect(createSessionEvent("vote.created", { hazardId: "h1", voterId: "user-1" }, at)).toEqual({
      type: "vote.created",
      payload: { hazardId: "h1", voterId: "user-1" },
      at,
    });
  });

  test("rejects unknown event types and malformed known payloads", () => {
    expect(parseSessionEvent({ type: "unknown", payload: {}, at })).toBeNull();
    expect(
      parseSessionEvent({ type: "annotation.created", payload: { ...annotation, xRatio: 4 }, at }),
    ).toBeNull();
    expect(
      parseSessionEvent({ type: "presence.updated", payload: { userIds: "user-1" }, at }),
    ).toBeNull();
  });

  test("accepts every declared event family", () => {
    const samples = [
      { type: "participant.joined", payload: { userId: "user-3" }, at },
      {
        type: "participant.health-changed",
        payload: { userId: "user-2", fitForWork: true, ready: true, note: "", checkedAt: at },
        at,
      },
      { type: "annotation.created", payload: annotation, at },
      { type: "annotation.updated", payload: annotation, at },
      { type: "annotation.deleted", payload: { id: "a1" }, at },
      { type: "hazard.created", payload: hazard, at },
      { type: "hazard.updated", payload: hazard, at },
      { type: "hazard.deleted", payload: { id: "h1" }, at },
      { type: "vote.created", payload: { hazardId: "h1", voterId: "user-1" }, at },
      { type: "vote.deleted", payload: { hazardId: "h1", voterId: "user-1" }, at },
      { type: "hazard.key-changed", payload: hazard, at },
      { type: "hazard.risk-changed", payload: hazard, at },
      { type: "measure.created", payload: measure, at },
      { type: "measure.updated", payload: measure, at },
      { type: "measure.adoption-changed", payload: measure, at },
      { type: "measure.deleted", payload: { id: "m1" }, at },
      { type: "goal.created", payload: goal, at },
      { type: "goal.updated", payload: goal, at },
      { type: "goal.deleted", payload: { id: "g1" }, at },
      { type: "round.changed", payload: { round: 2 }, at },
      { type: "session.status-changed", payload: { status: "completed" }, at },
      {
        type: "scenario.image-status-changed",
        payload: { taskId: "task-1", status: "failed", imageError: "Safe message" },
        at,
      },
      {
        type: "scenario.image-ready",
        payload: { taskId: "task-1", imageUrl: "/new.png", imageVersion: 2 },
        at,
      },
      {
        type: "note.created",
        payload: {
          id: "n1",
          body: "Wet floor",
          authorId: "user-2",
          authorName: "Mo",
          createdAt: at,
        },
        at,
      },
      { type: "note.deleted", payload: { id: "n1" }, at },
      { type: "ai.suggestion-pending", payload: { key: "round:1", round: 1 }, at },
      { type: "ai.suggestion-created", payload: { key: "round:1", round: 1 }, at },
      {
        type: "ai.suggestion-failed",
        payload: { key: "round:1", round: 1, error: "Unavailable" },
        at,
      },
      { type: "ai.suggestion-adopted", payload: { id: "ai1" }, at },
      { type: "ai.suggestion-rejected", payload: { id: "ai1" }, at },
      { type: "review.created", payload: { review: { overall: "Good" } }, at },
      {
        type: "closing-call.started",
        payload: { goalId: "g1", goal: goal.body, callout: goal.callout },
        at,
      },
      { type: "team-call.reset", payload: { completedAt: null, revision: 1 }, at },
      { type: "team-call.completed", payload: { completedAt: at, revision: 1 }, at },
      { type: "closing-call.completed", payload: {}, at },
      { type: "presence.updated", payload: { userIds: ["user-2"] }, at },
    ];
    for (const sample of samples)
      expect(parseSessionEvent(sample)?.type as string | undefined).toBe(sample.type);
  });
});

describe("incremental session reducer", () => {
  test("updates participant readiness using the authenticated user's health event", () => {
    const value = reduceSessionEvent(
      session(),
      checked({
        type: "participant.health-changed",
        payload: { userId: "user-2", fitForWork: true, ready: true, note: "Ready", checkedAt: at },
        at,
      }),
    );
    expect(value.healthChecks).toEqual([
      { userId: "user-2", fitForWork: true, ready: true, note: "Ready", checkedAt: at },
    ]);
  });

  test("applies marker, hazard, vote, key-hazard, and risk events", () => {
    let value = reduceSessionEvent(
      session(),
      checked({ type: "annotation.created", payload: annotation, at }),
    );
    value = reduceSessionEvent(value, checked({ type: "hazard.created", payload: hazard, at }));
    value = reduceSessionEvent(
      value,
      checked({ type: "vote.created", payload: { hazardId: "h1", voterId: "user-1" }, at }),
    );
    value = reduceSessionEvent(
      value,
      checked({
        type: "hazard.key-changed",
        payload: { ...hazard, voterIds: ["user-1"], isKey: true },
        at,
      }),
    );
    value = reduceSessionEvent(
      value,
      checked({
        type: "hazard.risk-changed",
        payload: { ...hazard, voterIds: ["user-1"], isKey: true, severity: 3, likelihood: 2 },
        at,
      }),
    );
    expect(value.annotations).toHaveLength(1);
    expect(value.hazards[0]).toMatchObject({
      annotationId: "a1",
      cause: null,
      phenomenon: null,
      voterIds: ["user-1"],
      isKey: true,
      severity: 3,
      likelihood: 2,
    });
    value = reduceSessionEvent(
      value,
      checked({ type: "vote.deleted", payload: { hazardId: "h1", voterId: "user-1" }, at }),
    );
    expect(value.hazards[0].voterIds).toEqual([]);
  });

  test("applies new structured danger and action fields", () => {
    let value = reduceSessionEvent(
      session(),
      checked({
        type: "hazard.created",
        payload: {
          ...hazard,
          cause: "The load blocks the route",
          phenomenon: "A pedestrian could be struck",
        },
        at,
      }),
    );
    value = reduceSessionEvent(
      value,
      checked({
        type: "measure.created",
        payload: {
          ...measure,
          timing: "Before moving",
          verification: "The driver and spotter both say the route is clear",
        },
        at,
      }),
    );
    expect(value.hazards[0]).toMatchObject({
      cause: "The load blocks the route",
      phenomenon: "A pedestrian could be struck",
    });
    expect(value.measures[0]).toMatchObject({
      timing: "Before moving",
      verification: "The driver and spotter both say the route is clear",
    });
  });

  test("preserves omitted structured update fields and applies explicit null", () => {
    let value = reduceSessionEvent(
      session(),
      checked({
        type: "hazard.created",
        payload: {
          ...hazard,
          cause: "The load blocks the route",
          phenomenon: "A pedestrian could be struck",
        },
        at,
      }),
    );
    value = reduceSessionEvent(
      value,
      checked({
        type: "measure.created",
        payload: {
          ...measure,
          owner: "The driver",
          timing: "Before moving",
          verification: "Both workers say the route is clear",
        },
        at,
      }),
    );

    value = reduceSessionEvent(value, checked({ type: "hazard.updated", payload: hazard, at }));
    value = reduceSessionEvent(value, checked({ type: "measure.updated", payload: measure, at }));
    expect(value.hazards[0]).toMatchObject({
      cause: "The load blocks the route",
      phenomenon: "A pedestrian could be struck",
    });
    expect(value.measures[0]).toMatchObject({
      owner: "The driver",
      timing: "Before moving",
      verification: "Both workers say the route is clear",
    });

    value = reduceSessionEvent(
      value,
      checked({
        type: "hazard.updated",
        payload: { ...hazard, cause: null, phenomenon: null },
        at,
      }),
    );
    value = reduceSessionEvent(
      value,
      checked({
        type: "measure.updated",
        payload: { ...measure, owner: null, timing: null, verification: null },
        at,
      }),
    );
    expect(value.hazards[0]).toMatchObject({ cause: null, phenomenon: null });
    expect(value.measures[0]).toMatchObject({ owner: null, timing: null, verification: null });
  });

  test("cascades deleted hazards and annotations through controls and goal links", () => {
    let value = session();
    value = {
      ...value,
      annotations: [annotation],
      hazards: [hazard],
      measures: [measure],
      goals: [goal],
    };
    const withoutMarker = reduceSessionEvent(
      value,
      checked({ type: "annotation.deleted", payload: { id: "a1" }, at }),
    );
    expect(withoutMarker.annotations).toEqual([]);
    expect(withoutMarker.hazards).toEqual([]);
    expect(withoutMarker.measures).toEqual([]);
    expect(withoutMarker.goals[0].measureId).toBeNull();
  });

  test("applies control adoption, ordered goals, notes, and status", () => {
    let value: SessionState = { ...session(), hazards: [hazard] };
    value = reduceSessionEvent(
      value,
      checked({ type: "measure.created", payload: { ...measure, adopted: false }, at }),
    );
    value = reduceSessionEvent(
      value,
      checked({ type: "measure.adoption-changed", payload: measure, at }),
    );
    value = reduceSessionEvent(
      value,
      checked({ type: "goal.created", payload: { ...goal, id: "g2", position: 2 }, at }),
    );
    value = reduceSessionEvent(value, checked({ type: "goal.created", payload: goal, at }));
    value = reduceSessionEvent(
      value,
      checked({
        type: "note.created",
        payload: {
          id: "n1",
          body: "Busy shift",
          authorId: "user-2",
          authorName: "Mo",
          createdAt: at,
        },
        at,
      }),
    );
    value = reduceSessionEvent(
      value,
      checked({ type: "session.status-changed", payload: { status: "completed" }, at }),
    );
    expect(value.measures[0]).toMatchObject({
      adopted: true,
      timing: null,
      verification: null,
    });
    expect(value.goals.map((item) => item.id)).toEqual(["g1", "g2"]);
    expect(value.notes?.[0].authorName).toBe("Mo");
    expect(value).toMatchObject({ status: "completed", completedAt: at });
  });

  test("applies image, AI, review, call, and real presence events", () => {
    let value = session();
    value = reduceSessionEvent(
      value,
      checked({
        type: "scenario.image-ready",
        payload: { taskId: "task-1", imageUrl: "/new.png", imageVersion: 2 },
        at,
      }),
    );
    value = reduceSessionEvent(
      value,
      checked({
        type: "ai.suggestion-pending",
        payload: { key: "hazard:h1", round: 1, itemId: "h1" },
        at,
      }),
    );
    value = reduceSessionEvent(
      value,
      checked({
        type: "ai.suggestion-failed",
        payload: { key: "hazard:h1", round: 1, itemId: "h1", error: "Unavailable" },
        at,
      }),
    );
    value = reduceSessionEvent(
      value,
      checked({ type: "review.created", payload: { review: { overall: "Good" } }, at }),
    );
    value = reduceSessionEvent(
      value,
      checked({
        type: "closing-call.started",
        payload: { goalId: "g1", goal: goal.body, callout: goal.callout },
        at,
      }),
    );
    value = reduceSessionEvent(
      value,
      checked({ type: "team-call.completed", payload: { completedAt: at, revision: 1 }, at }),
    );
    value = reduceSessionEvent(
      value,
      checked({ type: "presence.updated", payload: { userIds: ["user-2"] }, at }),
    );
    expect(value.scenario).toMatchObject({
      imageStatus: "ready",
      imageUrl: "/new.png",
      imageVersion: 2,
    });
    expect(value.aiActivity?.["hazard:h1"]).toMatchObject({
      status: "failed",
      itemId: "h1",
      error: "Unavailable",
    });
    expect(value.review).toEqual({ overall: "Good" });
    expect(value.activeTeamCall).toMatchObject({ goalId: "g1", startedAt: at });
    expect(value.teamCallCompletedAt).toBe(at);
    expect(value.participants.map((item) => item.online)).toEqual([false, true]);
  });

  test("applies a typed team-call reset immediately", () => {
    const before = {
      ...session(),
      teamCallCompletedAt: "2026-07-19T07:00:00.000Z",
      teamCallRevision: 1,
    };
    const revision = 2;
    const after = reduceSessionEvent(
      before,
      checked({ type: "team-call.reset", payload: { completedAt: null, revision }, at }),
    );

    expect(after.teamCallCompletedAt).toBeNull();
    expect(after.teamCallRevision).toBe(revision);
  });

  test("never mutates the existing cache object", () => {
    const before = session();
    const after = reduceSessionEvent(
      before,
      checked({ type: "round.changed", payload: { round: 2 }, at }),
    );
    expect(after).not.toBe(before);
    expect(before.round).toBe(1);
    expect(after.round).toBe(2);
  });
});
