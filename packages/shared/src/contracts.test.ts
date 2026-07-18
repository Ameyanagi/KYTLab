import { describe, expect, test } from "bun:test";
import {
  actionGoalCreateSchema,
  annotationCreateSchema,
  canTransitionImageStatus,
  finalReviewAiOutputSchema,
  hazardCreateSchema,
  measureUpdateSchema,
  paginationSchema,
  pointingCallingAiOutputSchema,
  sessionCreateSchema,
  taskCreateSchema,
  teamMemberAddSchema,
  type ImageStatus,
} from "./index";
import { buildImagePrompt, NO_TEXT_DIRECTIVE } from "./imagePrompt";

describe("shared request schemas", () => {
  test("normalizes pagination and enforces its bounds", () => {
    expect(paginationSchema.parse({})).toEqual({ limit: 10, offset: 0 });
    expect(paginationSchema.parse({ limit: "100", offset: "3" })).toEqual({
      limit: 100,
      offset: 3,
    });
    expect(paginationSchema.safeParse({ limit: 101 }).success).toBe(false);
    expect(paginationSchema.safeParse({ offset: -1 }).success).toBe(false);
  });

  test("accepts edge coordinates and rejects off-image markers", () => {
    expect(annotationCreateSchema.parse({ xRatio: 0, yRatio: 1 })).toEqual({
      xRatio: 0,
      yRatio: 1,
      label: "",
    });
    expect(annotationCreateSchema.safeParse({ xRatio: -0.001, yRatio: 0.5 }).success).toBe(false);
    expect(annotationCreateSchema.safeParse({ xRatio: 0.5, yRatio: 1.001 }).success).toBe(false);
  });

  test("does not accept forged identity or role fields", () => {
    const hazard = { body: "The floor is wet, resulting in a slip.", authorId: "forged" };
    expect(hazardCreateSchema.safeParse(hazard).success).toBe(false);
    expect(
      actionGoalCreateSchema.safeParse({
        body: "When working, we will check.",
        role: "facilitator",
      }).success,
    ).toBe(false);
    expect(
      sessionCreateSchema.safeParse({ taskId: "task", teamId: "team", facilitatorId: "forged" })
        .success,
    ).toBe(false);
  });

  test("normalizes registered-member email and structured task fields", () => {
    expect(teamMemberAddSchema.parse({ email: "  MEMBER@Example.COM " })).toEqual({
      email: "member@example.com",
    });
    expect(
      taskCreateSchema.parse({ title: " Loading ", situation: " Normal work " }),
    ).toMatchObject({
      title: "Loading",
      situation: "Normal work",
      background: "",
      location: "",
      people: "",
      tools: "",
      notes: "",
    });
  });

  test("rejects empty partial updates", () => {
    expect(measureUpdateSchema.safeParse({}).success).toBe(false);
    expect(measureUpdateSchema.safeParse({ title: "Stop and verify" }).success).toBe(true);
  });
});

describe("strict AI output schemas", () => {
  test("requires exactly five pointing-and-calling candidates", () => {
    expect(
      pointingCallingAiOutputSchema.safeParse({ candidates: ["One", "Two", "Three", "Four"] })
        .success,
    ).toBe(false);
    expect(
      pointingCallingAiOutputSchema.safeParse({ candidates: ["1", "2", "3", "4", "5"] }).success,
    ).toBe(true);
  });

  test("requires one result for all eight final-review checks", () => {
    const item = {
      item: "Specific hazards",
      met: true,
      evidence: "Three hazards",
      advice: "Continue",
    };
    expect(
      finalReviewAiOutputSchema.safeParse({
        overall: "Good",
        strengths: [],
        improvements: [],
        checklist: Array(7).fill(item),
      }).success,
    ).toBe(false);
    expect(
      finalReviewAiOutputSchema.safeParse({
        overall: "Good",
        strengths: [],
        improvements: [],
        checklist: Array(8).fill(item),
      }).success,
    ).toBe(true);
  });
});

describe("worksite image prompt", () => {
  const scenario = {
    title: "Warehouse loading",
    situation: "A forklift carries a pallet past a pedestrian.",
    location: "Indoor loading bay",
    people: "One operator and one pedestrian",
    tools: "Forklift and pallet",
    notes: "Forward visibility is restricted",
  };

  test("is deterministic and includes every structured scenario field", () => {
    const first = buildImagePrompt(scenario);
    expect(buildImagePrompt({ ...scenario })).toBe(first);
    for (const value of Object.values(scenario)) expect(first).toContain(value);
    expect(first).toContain("Realistic, professional workplace-safety training image");
    expect(first.endsWith(NO_TEXT_DIRECTIVE)).toBe(true);
  });

  test("renders optional blank fields explicitly without undefined text", () => {
    const prompt = buildImagePrompt({
      ...scenario,
      location: "",
      people: " ",
      tools: "",
      notes: "",
    });
    expect(prompt).not.toContain("undefined");
    expect(prompt.match(/Not specified/g)?.length).toBe(4);
  });
});

describe("image lifecycle transitions", () => {
  const statuses: ImageStatus[] = ["pending", "generating", "ready", "failed"];
  const allowed = new Set([
    "pending:pending",
    "pending:generating",
    "generating:generating",
    "generating:pending",
    "generating:ready",
    "generating:failed",
    "ready:ready",
    "ready:pending",
    "ready:generating",
    "failed:failed",
    "failed:pending",
    "failed:generating",
  ]);

  test("allows only documented state transitions", () => {
    for (const from of statuses)
      for (const to of statuses) {
        expect(canTransitionImageStatus(from, to), `${from} → ${to}`).toBe(
          allowed.has(`${from}:${to}`),
        );
      }
  });
});
