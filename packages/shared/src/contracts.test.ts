import { describe, expect, test } from "bun:test";

import { buildImagePrompt, NO_TEXT_DIRECTIVE } from "./imagePrompt";
import {
  actionGoalCreateSchema,
  annotationCreateSchema,
  canTransitionImageStatus,
  commitmentCandidatesAiOutputSchema,
  commitmentCreateSchema,
  finalReviewAiOutputSchema,
  hazardCreateSchema,
  hazardCreateSchemaForVersion,
  type ImageStatus,
  imageGenerationRequestSchema,
  measureCreateSchemaForVersion,
  measureUpdateSchema,
  paginationSchema,
  pointingCallingAiOutputSchema,
  sessionCreateSchema,
  sessionModeSchema,
  sourceImageMetadataSchema,
  taskCreateSchema,
  taskTemplatePresetSchema,
  teamMemberAddSchema,
  workflowVersionSchema,
} from "./index";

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

  test("defaults new sessions to standard mode and validates workflow metadata", () => {
    expect(sessionCreateSchema.parse({ taskId: "task", teamId: "team" })).toEqual({
      taskId: "task",
      teamId: "team",
      mode: "standard",
    });
    expect(
      sessionCreateSchema.safeParse({ taskId: "task", teamId: "team", mode: "daily" }).success,
    ).toBe(false);
    expect(sessionModeSchema.safeParse("daily").success).toBe(true);
    expect(sessionModeSchema.safeParse("weekly").success).toBe(false);
    expect(workflowVersionSchema.safeParse(1).success).toBe(true);
    expect(workflowVersionSchema.safeParse(2).success).toBe(true);
    expect(workflowVersionSchema.safeParse(3).success).toBe(false);
  });

  test("selects legacy or structured requests by workflow version", () => {
    expect(hazardCreateSchemaForVersion(1).safeParse({ body: "Body-only danger" }).success).toBe(
      true,
    );
    expect(
      hazardCreateSchemaForVersion(2).safeParse({
        cause: "The route is blocked",
        phenomenon: "A worker could be struck",
      }).success,
    ).toBe(true);
    expect(hazardCreateSchemaForVersion(2).safeParse({ body: "Body-only danger" }).success).toBe(
      true,
    );
    expect(
      hazardCreateSchemaForVersion(2).safeParse({ body: "First danger\nSecond danger" }).success,
    ).toBe(false);

    expect(
      measureCreateSchemaForVersion(1).safeParse({ hazardId: "h1", title: "Use a spotter" })
        .success,
    ).toBe(true);
    expect(
      measureCreateSchemaForVersion(2).safeParse({
        hazardId: "h1",
        title: "Use a spotter",
        owner: "The driver",
        timing: "Before moving",
        verification: "Both workers say the route is clear",
      }).success,
    ).toBe(true);
    expect(
      measureCreateSchemaForVersion(2).safeParse({ hazardId: "h1", title: "Use a spotter" })
        .success,
    ).toBe(true);
  });

  test("accepts a chosen or server-derived commitment", () => {
    expect(
      commitmentCreateSchema.safeParse({
        measureId: "m1",
        body: "We will stop and check the route.",
        callout: "Travel route clear — CHECK!",
      }).success,
    ).toBe(true);
    expect(
      commitmentCreateSchema.safeParse({
        measureId: "m1",
        callout: "Travel route clear — CHECK!",
      }).success,
    ).toBe(true);
  });

  test("validates exactly three strict AI commitment candidates", () => {
    const candidates = [
      { body: "We will stop and check the route.", callout: "Route clear — CHECK!" },
      { body: "We will use a spotter.", callout: "Spotter ready — CHECK!" },
      { body: "We will separate people and vehicles.", callout: "Crossing clear — CHECK!" },
    ];
    expect(commitmentCandidatesAiOutputSchema.safeParse({ candidates }).success).toBe(true);
    expect(
      commitmentCandidatesAiOutputSchema.safeParse({ candidates: candidates.slice(0, 2) }).success,
    ).toBe(false);
    expect(
      commitmentCandidatesAiOutputSchema.safeParse({
        candidates: candidates.map((candidate, index) =>
          index === 0 ? { ...candidate, confidence: 0.9 } : candidate,
        ),
      }).success,
    ).toBe(false);
  });

  test("keeps new structured fields optional for legacy request data", () => {
    expect(hazardCreateSchema.parse({ body: "A legacy body-only danger" })).toMatchObject({
      body: "A legacy body-only danger",
    });
    expect(
      hazardCreateSchema.parse({
        body: "Because the route is blocked, a worker could be struck.",
        cause: "The route is blocked",
        phenomenon: "A worker could be struck",
      }),
    ).toMatchObject({ cause: "The route is blocked", phenomenon: "A worker could be struck" });
  });

  test("normalizes registered-member email and structured task fields", () => {
    expect(teamMemberAddSchema.parse({ email: "  MEMBER@Example.COM " })).toEqual({
      email: "member@example.com",
    });
    expect(
      taskCreateSchema.parse({
        title: " Loading ",
        situation: " Normal work ",
        location: " ",
        people: " Two workers ",
      }),
    ).toEqual({
      title: "Loading",
      situation: "Normal work",
      visualStyle: "illustration",
      location: undefined,
      people: "Two workers",
    });
  });

  test("requires only work activity and situation for simplified task creation", () => {
    expect(
      taskCreateSchema.parse({
        title: "Scaffold painting",
        situation: "A worker paints an exterior wall.",
      }),
    ).toEqual({
      title: "Scaffold painting",
      situation: "A worker paints an exterior wall.",
      visualStyle: "illustration",
    });
    expect(
      taskCreateSchema.safeParse({ situation: "A worker paints an exterior wall." }).success,
    ).toBe(false);
    expect(taskCreateSchema.safeParse({ title: "Scaffold painting" }).success).toBe(false);
    expect(
      taskCreateSchema.safeParse({
        title: "Scaffold painting",
        situation: "A worker paints an exterior wall.",
        visualStyle: "cinematic",
      }).success,
    ).toBe(false);
  });

  test("rejects empty partial updates", () => {
    expect(measureUpdateSchema.safeParse({}).success).toBe(false);
    expect(measureUpdateSchema.safeParse({ title: "Stop and verify" }).success).toBe(true);
  });
});

describe("task template and source-image contracts", () => {
  test("accepts a curated preset with minimal task details", () => {
    const preset = taskTemplatePresetSchema.parse({
      id: "warehouse-loading",
      name: "Warehouse loading",
      industry: "Logistics",
      description: "Forklift and pedestrian movement",
      task: {
        title: "Move pallet loads",
        situation: "A forklift travels through a shared loading area.",
      },
      previewImageUrl: "/scenario-images/warehouse.webp",
    });
    expect(preset.task).toEqual({
      title: "Move pallet loads",
      situation: "A forklift travels through a shared loading area.",
      visualStyle: "illustration",
    });
  });

  test("rejects unsafe or externally controlled preset image paths", () => {
    const preset = {
      id: "warehouse-loading",
      name: "Warehouse loading",
      industry: "Logistics",
      task: { title: "Move loads", situation: "A forklift travels." },
    };
    expect(
      taskTemplatePresetSchema.safeParse({
        ...preset,
        previewImageUrl: "https://example.com/image.png",
      }).success,
    ).toBe(false);
    expect(
      taskTemplatePresetSchema.safeParse({ ...preset, previewImageUrl: "/api/files/../secret" })
        .success,
    ).toBe(false);
  });

  test("validates trusted metadata for an existing task image", () => {
    expect(
      sourceImageMetadataSchema.safeParse({
        taskId: "task-1",
        imageVersion: 2,
        imageUrl: "/api/files/task-1-v2.png",
        mimeType: "image/png",
        sizeBytes: 2_500_000,
        width: 1536,
        height: 1024,
        etag: 'W/"task-1-v2"',
      }).success,
    ).toBe(true);
    expect(
      sourceImageMetadataSchema.safeParse({
        taskId: "task-1",
        imageVersion: 2,
        imageUrl: "/api/files/task-1.svg",
        mimeType: "image/svg+xml",
        sizeBytes: 200,
      }).success,
    ).toBe(false);
  });

  test("source-image generation accepts only an owned task/version reference", () => {
    expect(imageGenerationRequestSchema.parse({ mode: "prompt" })).toEqual({ mode: "prompt" });
    expect(
      imageGenerationRequestSchema.parse({
        mode: "source_image",
        sourceTaskId: "task-1",
        sourceImageVersion: 3,
      }),
    ).toEqual({
      mode: "source_image",
      sourceTaskId: "task-1",
      sourceImageVersion: 3,
    });
    expect(
      imageGenerationRequestSchema.safeParse({
        mode: "source_image",
        sourceTaskId: "task-1",
        sourceImageVersion: 3,
        sourceImageUrl: "file:///etc/passwd",
      }).success,
    ).toBe(false);
    expect(
      imageGenerationRequestSchema.safeParse({ mode: "source_image", sourceTaskId: "task-1" })
        .success,
    ).toBe(false);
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
    expect(first).toContain("Professional workplace-safety training image");
    expect(first).toContain("Selected visual style: illustration.");
    expect(first.endsWith(NO_TEXT_DIRECTIVE)).toBe(true);
  });

  test.each([
    ["illustration", "clean, hand-drawn safety-training illustration"],
    ["photorealistic", "photorealistic documentary-style workplace scene"],
    ["training_render", "polished 3D safety-training render"],
  ] as const)("makes the selected %s style explicit", (visualStyle, expectedTreatment) => {
    const prompt = buildImagePrompt({ ...scenario, visualStyle });
    expect(prompt).toContain(`Selected visual style: ${visualStyle}.`);
    expect(prompt).toContain(expectedTreatment);
    expect(prompt.endsWith(NO_TEXT_DIRECTIVE)).toBe(true);
    expect(prompt).toContain("Avoid blood, visible injury, graphic content, or horror.");
  });

  test("keeps the default safety illustration intentionally non-photorealistic", () => {
    const prompt = buildImagePrompt(scenario);
    expect(prompt).toContain("comic or animation style");
    expect(prompt).toContain("Intentionally non-photorealistic");
    expect(prompt).toContain("small rendering imperfections do not distract");
    expect(prompt).not.toContain("realistic editorial illustration");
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
