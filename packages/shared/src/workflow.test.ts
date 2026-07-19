import { describe, expect, test } from "bun:test";
import {
  buildCanonicalHazardSentence,
  buildCommitmentText,
  buildPracticalActionText,
  buildScenarioAltText,
  gateForCompletion,
  gateForRound,
  getDeterministicFeedback,
  getNextWorkflowRound,
  getWorkflowSequence,
  getWorkflowStepLabel,
  type Hazard,
  isValidCheckCall,
  type Measure,
  normalizeCheckCall,
  type SessionMode,
  type SessionState,
} from "./index";

const hazard = (id: string, focus = false): Hazard => {
  const cause = `Cause ${id}`;
  const phenomenon = `A worker could be hurt by ${id}`;
  return {
    id,
    annotationId: null,
    cause,
    phenomenon,
    body: buildCanonicalHazardSentence(cause, phenomenon),
    hazardFactor: "",
    accidentType: "",
    unsafeState: "",
    unsafeAction: "",
    authorId: "p1",
    voterIds: [],
    isKey: focus,
    severity: null,
    likelihood: null,
  };
};

const sentenceHazard = (id: string, focus = false): Hazard => ({
  ...hazard(id, focus),
  cause: null,
  phenomenon: null,
  body: `The blocked route could lead to collision ${id}.`,
});

const measure = (id: string, hazardId: string, adopted = false): Measure => ({
  id,
  hazardId,
  title: "use a spotter",
  detail: "",
  category: "procedure",
  adopted,
  authorId: "p1",
  owner: "The driver",
  timing: "before entering the shared route",
  verification: "the driver and spotter both say the route is clear",
});

const session = (mode: SessionMode): SessionState => ({
  id: "s1",
  title: "Session",
  teamName: "Team",
  status: "active",
  round: 1,
  mode,
  workflowVersion: 2,
  facilitatorId: "p1",
  viewer: { id: "p1", role: "facilitator" },
  updatedAt: "2026-07-19T00:00:00.000Z",
  scenario: {
    title: "Loading",
    situation: "A forklift enters a shared route.",
    location: "Loading bay",
    people: "A driver and pedestrian",
    tools: "Forklift",
    notes: "",
    imageUrl: "/loading.png",
    imageStatus: "ready",
  },
  imageConfirmedAt: "2026-07-19T00:00:00.000Z",
  participants: [
    { id: "p1", name: "Pat", initials: "P", color: "#000", role: "facilitator", online: true },
  ],
  healthChecks: [
    {
      userId: "p1",
      fitForWork: true,
      ready: true,
      note: "",
      checkedAt: "2026-07-19T00:00:00.000Z",
    },
  ],
  annotations: [],
  hazards: [],
  measures: [],
  goals: [],
});

describe("canonical novice-worker text", () => {
  test("builds stable danger, action, and commitment text", () => {
    expect(
      buildCanonicalHazardSentence("  a loose cable crosses the route. ", " A worker could trip! "),
    ).toBe("Because a loose cable crosses the route, a worker could trip.");
    const action = measure("m1", "h1", true);
    expect(buildPracticalActionText(action)).toBe("use a spotter.");
    expect(buildCommitmentText(action)).toBe(
      "The driver will use a spotter before entering the shared route, and the team will confirm: the driver and spotter both say the route is clear.",
    );
    const sentenceFirstAction = { ...action, owner: null, timing: null, verification: null };
    expect(buildPracticalActionText(sentenceFirstAction)).toBe("use a spotter.");
    expect(buildCommitmentText(sentenceFirstAction)).toBe("We will use a spotter.");
  });

  test("normalizes and validates a meaningful CHECK! call", () => {
    expect(normalizeCheckCall("  Travel route clear - check  ")).toBe(
      "Travel route clear — CHECK!",
    );
    expect(normalizeCheckCall("CHECK!")).toBe("");
    expect(isValidCheckCall("Travel route clear — CHECK!")).toBe(true);
    expect(isValidCheckCall("Travel route clear")).toBe(false);
    expect(isValidCheckCall("CHECK!")).toBe(false);
  });

  test("derives useful alternative text from the scenario", () => {
    expect(
      buildScenarioAltText({
        title: "Loading",
        situation: "A forklift enters a shared route.",
        location: "Loading bay",
        people: "A driver and pedestrian",
        tools: "Forklift",
      }),
    ).toBe(
      "Worksite illustration for Loading. A forklift enters a shared route. Location: Loading bay. People: A driver and pedestrian. Equipment: Forklift.",
    );

    expect(
      buildScenarioAltText({
        title: "Loading!",
        situation: "A forklift enters a shared route",
        location: "Loading bay.",
        people: "A driver and pedestrian?",
        tools: "Forklift;",
      }),
    ).toBe(
      "Worksite illustration for Loading. A forklift enters a shared route. Location: Loading bay. People: A driver and pedestrian. Equipment: Forklift.",
    );
  });
});

describe("mode-aware workflow sequence", () => {
  test("keeps all legacy rounds and skips voting and rating in daily version 2", () => {
    expect(getWorkflowSequence("standard", 1)).toEqual([0, 1, 2, 3, 4]);
    expect(getWorkflowSequence("standard", 2)).toEqual([0, 1, 2, 3, 4]);
    expect(getWorkflowSequence("daily", 2)).toEqual([0, 1, 3, 4]);
    expect(getNextWorkflowRound(1, "daily", 2)).toBe(3);
    expect(getNextWorkflowRound(4, "daily", 2)).toBeNull();
    expect(getWorkflowStepLabel(1, "standard", 2)).toBe("Find dangers");
    expect(getWorkflowStepLabel(2, "standard", 2)).toBe("Choose focus");
    expect(getWorkflowStepLabel(3, "standard", 2)).toBe("Plan practical actions");
    expect(getWorkflowStepLabel(4, "standard", 2)).toBe("Team commitment");
    expect(getWorkflowStepLabel(3, "daily", 2)).toBe("Plan one practical action");
  });
});

describe("version 2 workflow gates", () => {
  test("enforces the sentence-first standard workflow through the completed team call", () => {
    const value = session("standard");
    value.hazards = [sentenceHazard("h1", true), sentenceHazard("h2"), sentenceHazard("h3")];
    expect(gateForRound(value, 2)).toEqual({ allowed: true });
    expect(gateForRound(value, 3)).toMatchObject({ allowed: false });

    value.hazards[0].severity = 3;
    value.hazards[0].likelihood = 2;
    expect(gateForRound(value, 3)).toEqual({ allowed: true });
    expect(gateForRound(value, 4)).toMatchObject({ allowed: false });

    value.measures = [
      { ...measure("m1", "h1", true), owner: null, timing: null, verification: null },
    ];
    expect(gateForRound(value, 4)).toEqual({ allowed: true });
    value.goals = [
      {
        id: "g1",
        authorId: "p1",
        body: buildCommitmentText(value.measures[0]),
        callout: "Travel route clear — CHECK!",
        measureId: "m1",
        primary: true,
      },
    ];
    expect(gateForCompletion(value)).toEqual({
      allowed: false,
      reason: "Complete and confirm the three-repeat team call.",
    });
    value.teamCallCompletedAt = "2026-07-19T01:00:00.000Z";
    expect(gateForCompletion(value)).toEqual({ allowed: true });
    value.goals.push({ ...value.goals[0], id: "g2", primary: false });
    expect(gateForCompletion(value)).toEqual({
      allowed: false,
      reason: "Save exactly one team commitment.",
    });
  });

  test("supports one or two rated focuses and an adopted action for each", () => {
    const value = session("standard");
    value.hazards = [sentenceHazard("h1", true), sentenceHazard("h2", true), sentenceHazard("h3")];
    value.hazards[0].severity = 3;
    value.hazards[0].likelihood = 2;
    expect(gateForRound(value, 3)).toEqual({
      allowed: false,
      reason: "Rate every focus danger before continuing.",
    });

    value.hazards[1].severity = 2;
    value.hazards[1].likelihood = 2;
    expect(gateForRound(value, 3)).toEqual({ allowed: true });
    value.measures = [measure("m1", "h1", true)];
    expect(gateForRound(value, 4)).toEqual({
      allowed: false,
      reason: "Save a practical action for every focus danger.",
    });

    value.measures.push(measure("m2", "h2"));
    expect(gateForRound(value, 4)).toEqual({
      allowed: false,
      reason: "Adopt a practical action for every focus danger.",
    });
    value.measures[1].adopted = true;
    expect(gateForRound(value, 4)).toEqual({ allowed: true });

    value.hazards[2].isKey = true;
    value.hazards[2].severity = 1;
    value.hazards[2].likelihood = 1;
    expect(gateForRound(value, 3)).toEqual({
      allowed: false,
      reason: "Choose one or two complete focus dangers before continuing.",
    });
  });

  test("makes completed and archived sessions read-only", () => {
    for (const status of ["completed", "archived"] as const) {
      const value = session("standard");
      value.status = status;
      expect(gateForRound(value, 1)).toEqual({
        allowed: false,
        reason: "Completed sessions are read-only.",
      });
      expect(gateForCompletion(value)).toEqual({
        allowed: false,
        reason: "Completed sessions are read-only.",
      });
    }
  });

  test("enforces one danger and one action in daily practice without risk", () => {
    const value = session("daily");
    value.hazards = [hazard("h1", true)];
    expect(gateForRound(value, 2)).toEqual({
      allowed: false,
      reason: "Daily one-danger practice skips the voting and rating step.",
    });
    expect(gateForRound(value, 3)).toEqual({ allowed: true });

    value.measures = [measure("m1", "h1", true)];
    expect(gateForRound(value, 4)).toEqual({ allowed: true });
    value.goals = [
      {
        id: "g1",
        authorId: "p1",
        body: buildCommitmentText(value.measures[0]),
        callout: "Travel route clear — CHECK!",
        measureId: "m1",
        primary: true,
      },
    ];
    value.teamCallCompletedAt = "2026-07-19T01:00:00.000Z";
    expect(gateForCompletion(value)).toEqual({ allowed: true });

    value.hazards.push(hazard("h2"));
    expect(gateForRound(value, 3)).toMatchObject({ allowed: false });
  });

  test("rejects a commitment linked to an action for another danger", () => {
    const value = session("standard");
    value.hazards = [hazard("h1", true), hazard("h2"), hazard("h3")];
    value.hazards[0].severity = 3;
    value.hazards[0].likelihood = 2;
    value.measures = [measure("m1", "h1", true), measure("m2", "h1"), measure("m3", "h2", true)];
    value.goals = [
      {
        id: "g1",
        authorId: "p1",
        body: buildCommitmentText(value.measures[2]),
        callout: "Travel route clear — CHECK!",
        measureId: "m3",
        primary: true,
      },
    ];
    value.teamCallCompletedAt = "2026-07-19T01:00:00.000Z";

    expect(gateForRound(value, 4)).toEqual({ allowed: true });
    expect(gateForCompletion(value)).toEqual({
      allowed: false,
      reason: "Link the team commitment to the chosen practical action.",
    });
  });
});

describe("deterministic strengths-first feedback", () => {
  test("returns stable strengths and the first missing decision", () => {
    const value = session("daily");
    let feedback = getDeterministicFeedback(value);
    expect(feedback.strengths).toEqual([]);
    expect(feedback.nextDecision?.criterion).toBe("sentence");

    value.hazards = [sentenceHazard("h1", true)];
    feedback = getDeterministicFeedback(value);
    expect(feedback.strengths).toEqual([
      "You saved clear danger sentences.",
      "You chose the focus danger.",
    ]);
    expect(feedback.nextDecision?.criterion).toBe("action");

    value.measures = [measure("m1", "h1", true)];
    value.goals = [
      {
        id: "g1",
        authorId: "p1",
        body: buildCommitmentText(value.measures[0]),
        callout: "Travel route clear — CHECK!",
        measureId: "m1",
        primary: true,
      },
    ];
    value.teamCallCompletedAt = "2026-07-19T01:00:00.000Z";
    feedback = getDeterministicFeedback(value);
    expect(feedback.nextDecision).toBeNull();
    expect(feedback.strengths.at(-1)).toBe("You completed the three-repeat team call.");
    expect(getDeterministicFeedback(value)).toEqual(feedback);
  });

  test("does not report completion when the daily action count fails its gate", () => {
    const value = session("daily");
    value.hazards = [hazard("h1", true), hazard("h2")];
    value.measures = [measure("m1", "h1", true), measure("m2", "h2", true)];
    value.goals = [
      {
        id: "g1",
        authorId: "p1",
        body: buildCommitmentText(value.measures[0]),
        callout: "Travel route clear — CHECK!",
        measureId: "m1",
        primary: true,
      },
    ];
    value.teamCallCompletedAt = "2026-07-19T01:00:00.000Z";

    expect(gateForRound(value, 4).allowed).toBe(false);
    expect(getDeterministicFeedback(value).nextDecision?.criterion).toBe("sentence");

    value.hazards = [value.hazards[0]];
    expect(gateForRound(value, 4).allowed).toBe(false);
    expect(getDeterministicFeedback(value).nextDecision?.criterion).toBe("action");
  });

  test("requires an action sentence but keeps action details optional", () => {
    const value = session("daily");
    value.hazards = [sentenceHazard("h1", true)];
    value.measures = [
      {
        ...measure("m1", "h1", true),
        owner: null,
        timing: null,
        verification: null,
      },
    ];
    expect(gateForRound(value, 4)).toEqual({ allowed: true });
    expect(getDeterministicFeedback(value).nextDecision?.criterion).toBe("commitment");

    value.measures[0].title = "";
    expect(gateForRound(value, 4).allowed).toBe(false);
    expect(getDeterministicFeedback(value).nextDecision?.criterion).toBe("action");
  });

  test("keeps Standard progression dependent on an adopted action for every focus", () => {
    const value = session("standard");
    value.hazards = [hazard("h1", true), hazard("h2", true), hazard("h3")];
    value.hazards[0].severity = 3;
    value.hazards[0].likelihood = 2;
    value.hazards[1].severity = 2;
    value.hazards[1].likelihood = 2;
    value.measures = [measure("m1", "h1", true)];

    expect(getDeterministicFeedback(value).nextDecision?.criterion).toBe("action");
    expect(gateForRound(value, 4).allowed).toBe(false);

    value.measures.push(measure("m2", "h2"));
    expect(getDeterministicFeedback(value).nextDecision?.criterion).toBe("priority");
    expect(gateForRound(value, 4).allowed).toBe(false);

    value.measures[1].adopted = true;
    expect(gateForRound(value, 4)).toEqual({ allowed: true });
    expect(getDeterministicFeedback(value).nextDecision?.criterion).toBe("commitment");
  });
});
