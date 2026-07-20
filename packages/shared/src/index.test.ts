import { describe, expect, test } from "bun:test";

import { gateForCompletion, gateForRound, riskBand, type SessionState } from "./index";

describe("risk matrix", () => {
  test.each([
    [1, 1, "I", "Low"],
    [1, 2, "I", "Low"],
    [1, 3, "II", "Moderate"],
    [2, 2, "II", "Moderate"],
    [2, 3, "III", "High"],
    [3, 2, "III", "High"],
    [3, 3, "IV", "Critical"],
  ] as const)("maps %i × %i to level %s", (severity, likelihood, level, label) => {
    expect(riskBand(severity, likelihood)).toMatchObject({ level, label });
  });

  test("returns not rated for incomplete input", () => {
    expect(riskBand(null, 3)).toMatchObject({ level: "—", label: "Not rated" });
  });
});

const workflowSession = (): SessionState => ({
  id: "s",
  title: "Session",
  teamName: "Team",
  status: "active",
  round: 1,
  facilitatorId: "p",
  viewer: { id: "p", role: "facilitator" },
  updatedAt: "2026-01-01T00:00:00Z",
  scenario: {
    title: "Task",
    situation: "Situation",
    location: "Site",
    people: "Worker",
    tools: "Tool",
    notes: "",
    imageUrl: "/image.svg",
  },
  participants: [
    { id: "p", name: "Pat", initials: "P", color: "#000", role: "facilitator", online: true },
  ],
  healthChecks: [],
  annotations: [],
  hazards: [],
  measures: [],
  goals: [],
});

const hazard = (id: string, key = false) =>
  ({
    id,
    annotationId: null,
    body: "Hazard",
    hazardFactor: "",
    accidentType: "fall",
    unsafeState: "",
    unsafeAction: "",
    authorId: "p",
    voterIds: [],
    isKey: key,
    severity: null,
    likelihood: null,
  }) as SessionState["hazards"][number];

describe("workflow gates", () => {
  test("requires a ready, facilitator-confirmed illustration and real health checks before Round 1", () => {
    const session = workflowSession();
    session.round = 0;
    session.scenario.imageStatus = "generating";
    expect(gateForRound(session, 1)).toMatchObject({
      allowed: false,
      reason: "Wait for the worksite illustration to be ready.",
    });
    session.scenario.imageStatus = "ready";
    expect(gateForRound(session, 1)).toMatchObject({
      allowed: false,
      reason: "The facilitator must confirm the generated illustration.",
    });
    session.imageConfirmedAt = "2026-01-01T00:00:00Z";
    expect(gateForRound(session, 1)).toMatchObject({
      allowed: false,
      reason: "Confirm that every participant is fit and ready.",
    });
    session.healthChecks = [
      { userId: "p", fitForWork: true, ready: true, note: "", checkedAt: "2026-01-01T00:00:00Z" },
    ];
    expect(gateForRound(session, 1)).toEqual({ allowed: true });
  });

  test("requires three hazards before Round 2", () => {
    expect(gateForRound(workflowSession(), 2)).toEqual({
      allowed: false,
      reason: "Identify at least three hazards before continuing.",
    });
  });

  test("requires one or two rated key hazards before Round 3", () => {
    const session = workflowSession();
    session.hazards = [1, 2, 3].map((n) => hazard(`h${n}`, n === 1));
    expect(gateForRound(session, 3)).toMatchObject({ allowed: false });
    session.hazards[0].severity = 3;
    session.hazards[0].likelihood = 2;
    expect(gateForRound(session, 3)).toEqual({ allowed: true });
  });

  test("requires an adopted control per key hazard and a linked primary goal", () => {
    const session = workflowSession();
    session.hazards = [1, 2, 3].map((n) => ({
      ...hazard(`h${n}`, n === 1),
      severity: n === 1 ? 3 : null,
      likelihood: n === 1 ? 2 : null,
    }));
    expect(gateForRound(session, 4)).toMatchObject({ allowed: false });
    session.measures = [
      {
        id: "m1",
        hazardId: "h1",
        title: "Control",
        detail: "",
        category: "procedure",
        adopted: true,
        authorId: "p",
      },
    ];
    expect(gateForRound(session, 4)).toEqual({ allowed: true });
    expect(gateForCompletion(session)).toMatchObject({ allowed: false });
    session.goals = [
      {
        id: "g1",
        authorId: "p",
        body: "When working, we will check.",
        callout: "Route clear — CHECK!",
        measureId: "m1",
        primary: true,
      },
    ];
    expect(gateForCompletion(session)).toEqual({ allowed: true });
  });
});
