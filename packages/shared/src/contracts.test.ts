import { describe, expect, test } from "bun:test";
import { buildImagePrompt, NO_TEXT_DIRECTIVE } from "./imagePrompt";
import {
  actionGoalCreateSchema,
  annotationCreateSchema,
  canTransitionImageStatus,
  finalReviewAiOutputSchema,
  hazardCreateSchema,
  type ImageStatus,
  imageGenerationRequestSchema,
  measureUpdateSchema,
  paginationSchema,
  pointingCallingAiOutputSchema,
  sessionCreateSchema,
  sourceImageMetadataSchema,
  taskCreateSchema,
  taskTemplatePresetSchema,
  teamMemberAddSchema,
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
