import { z } from "zod";

export const idSchema = z.string().min(1).max(200);
export const ratioSchema = z.number().finite().min(0).max(1);
export const riskScoreSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export const roundSchema = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
]);
export const imageStatusSchema = z.enum(["pending", "generating", "ready", "failed"]);
export const visualStyleSchema = z.enum(["illustration", "photorealistic", "training_render"]);
export type VisualStyle = z.infer<typeof visualStyleSchema>;
export const sessionStatusSchema = z.enum(["active", "completed", "archived"]);
export const aiSuggestionStatusSchema = z.enum(["pending", "adopted", "rejected"]);
export const controlCategorySchema = z.enum([
  "equipment",
  "procedure",
  "signage",
  "training",
  "ppe",
  "call",
  "isolation",
  "other",
]);

export const paginationSchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(10),
    offset: z.coerce.number().int().min(0).default(0),
  })
  .strict();

export const teamCreateSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
  })
  .strict();

export const teamMemberAddSchema = z
  .object({
    email: z
      .string()
      .trim()
      .email()
      .max(320)
      .transform((email) => email.toLowerCase()),
  })
  .strict();

const optionalContext = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => value || undefined)
    .optional();

export const taskCreateSchema = z
  .object({
    title: z.string().trim().min(1).max(200),
    situation: z.string().trim().min(1).max(3000),
    visualStyle: visualStyleSchema.default("illustration"),
    background: optionalContext(3000),
    location: optionalContext(500),
    people: optionalContext(500),
    tools: optionalContext(1000),
    notes: optionalContext(2000),
  })
  .strict();

export type TaskCreateInput = z.infer<typeof taskCreateSchema>;

const internalImageUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(
    (value) =>
      value.startsWith("/") &&
      !value.startsWith("//") &&
      !value.includes("..") &&
      !value.includes("\\") &&
      [...value].every((character) => {
        const code = character.charCodeAt(0);
        return code > 31 && code !== 127;
      }),
    "Image URL must be a safe application-relative path.",
  );

/** A curated, server-owned preset that may safely prefill task creation. */
export const taskTemplatePresetSchema = z
  .object({
    id: idSchema,
    name: z.string().trim().min(1).max(100),
    industry: z.string().trim().min(1).max(100),
    description: z.string().trim().max(500).optional(),
    task: taskCreateSchema,
    previewImageUrl: internalImageUrlSchema.optional(),
  })
  .strict();

export type TaskTemplatePreset = z.infer<typeof taskTemplatePresetSchema>;

/** Metadata returned by the server for an image already owned by a task. */
export const sourceImageMetadataSchema = z
  .object({
    taskId: idSchema,
    imageVersion: z.number().int().min(1),
    imageUrl: internalImageUrlSchema,
    mimeType: z.enum(["image/png", "image/jpeg", "image/webp"]),
    sizeBytes: z
      .number()
      .int()
      .positive()
      .max(25 * 1024 * 1024),
    width: z.number().int().positive().max(16_384).optional(),
    height: z.number().int().positive().max(16_384).optional(),
    etag: z.string().min(1).max(300).optional(),
  })
  .strict();

export type SourceImageMetadata = z.infer<typeof sourceImageMetadataSchema>;

/**
 * Generation intent accepted from the browser. Source mode uses only an owned
 * task/version reference; storage paths and remote URLs are never client input.
 */
export const imageGenerationRequestSchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("prompt") }).strict(),
  z
    .object({
      mode: z.literal("source_image"),
      sourceTaskId: idSchema,
      sourceImageVersion: z.number().int().min(1),
    })
    .strict(),
]);

export type ImageGenerationRequest = z.infer<typeof imageGenerationRequestSchema>;

export const sessionCreateSchema = z
  .object({
    taskId: idSchema,
    teamId: idSchema,
    title: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

export const sessionJoinSchema = z
  .object({
    token: z.string().min(8).max(200),
  })
  .strict();

export const riskRatingSchema = z
  .object({
    severity: riskScoreSchema.nullable(),
    likelihood: riskScoreSchema.nullable(),
  })
  .strict();

export const keyHazardSchema = z
  .object({
    isKey: z.boolean(),
    override: z.boolean().optional(),
  })
  .strict();

export const annotationCreateSchema = z
  .object({
    xRatio: ratioSchema,
    yRatio: ratioSchema,
    label: z.string().trim().max(40).default(""),
  })
  .strict();

export const annotationUpdateSchema = annotationCreateSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, "At least one annotation field is required.");

export const hazardCreateSchema = z
  .object({
    annotationId: idSchema.nullish(),
    body: z.string().trim().min(1).max(1000),
    hazardFactor: z.string().trim().max(500).default(""),
    accidentType: z.string().trim().max(100).default(""),
    unsafeState: z.string().trim().max(500).default(""),
    unsafeAction: z.string().trim().max(500).default(""),
  })
  .strict();

export const hazardUpdateSchema = hazardCreateSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, "At least one hazard field is required.");

export const measureCreateSchema = z
  .object({
    hazardId: idSchema,
    title: z.string().trim().min(1).max(500),
    detail: z.string().trim().max(2000).default(""),
    category: controlCategorySchema.default("other"),
    owner: z.string().trim().max(200).nullish(),
    dueDate: z.string().datetime().nullish(),
  })
  .strict();

export const measureUpdateSchema = measureCreateSchema
  .omit({ hazardId: true })
  .partial()
  .refine(
    (value) => Object.keys(value).length > 0,
    "At least one countermeasure field is required.",
  );

export const actionGoalCreateSchema = z
  .object({
    body: z.string().trim().min(1).max(1000),
    callout: z.string().trim().max(300).default(""),
    measureId: idSchema.nullish(),
    primary: z.boolean().default(false),
    owner: z.string().trim().max(200).nullish(),
    dueDate: z.string().datetime().nullish(),
  })
  .strict();

export const actionGoalUpdateSchema = actionGoalCreateSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, "At least one goal field is required.");

export const sessionNoteCreateSchema = z
  .object({
    body: z.string().trim().min(1).max(2000),
  })
  .strict();

export const roundOneAiOutputSchema = z
  .object({
    summary: z.string().max(240),
    missing_hazards: z
      .array(
        z
          .object({
            title: z.string().max(100),
            reason: z.string().max(180),
            risk_level: z.enum(["low", "medium", "high"]),
          })
          .strict(),
      )
      .max(3),
    rewrite_suggestions: z
      .array(z.object({ original: z.string().max(500), improved: z.string().max(500) }).strict())
      .max(3),
    questions: z.array(z.string().max(160)).max(3),
  })
  .strict();

export const roundThreeAiOutputSchema = z
  .object({
    improvement_summary: z.string().max(240),
    additional_measures: z
      .array(
        z
          .object({
            title: z.string().max(120),
            category: controlCategorySchema,
            effect: z.string().max(180),
            difficulty: z.enum(["low", "medium", "high"]),
          })
          .strict(),
      )
      .max(3),
    weak_measures: z
      .array(
        z
          .object({
            measure: z.string().max(200),
            reason: z.string().max(180),
            rewrite: z.string().max(500),
          })
          .strict(),
      )
      .max(3),
  })
  .strict();

export const roundFourAiOutputSchema = z
  .object({
    is_specific: z.boolean(),
    feedback: z.string().max(200),
    rewrite: z.string().max(500),
    pointing_calling_suggestion: z.string().max(120),
  })
  .strict();

export const hazardReviewAiOutputSchema = z
  .object({
    good: z.boolean(),
    praise: z.string().max(140),
    fix_target: z.string().max(120),
    assessment: z.string().max(200),
    improved_hazard_factor: z.string().max(200),
    improved_body: z.string().max(500),
    unsafe_state: z.string().max(250),
    unsafe_act: z.string().max(250),
    accident_type: z.string().max(100),
    severity: z.enum(["low", "medium", "high"]),
  })
  .strict();

export const measureRewriteAiOutputSchema = z
  .object({ title: z.string().max(140), detail: z.string().max(350), reason: z.string().max(180) })
  .strict();
export const goalRewriteAiOutputSchema = z
  .object({ rewrite: z.string().max(500), feedback: z.string().max(180) })
  .strict();
export const pointingCallingAiOutputSchema = z
  .object({ candidates: z.array(z.string().max(100)).length(5) })
  .strict();
export const finalReviewAiOutputSchema = z
  .object({
    overall: z.string().max(400),
    strengths: z.array(z.string().max(180)).max(3),
    improvements: z.array(z.string().max(180)).max(3),
    checklist: z
      .array(
        z
          .object({
            item: z.string().max(160),
            met: z.boolean(),
            evidence: z.string().max(180),
            advice: z.string().max(180),
          })
          .strict(),
      )
      .length(8),
  })
  .strict();
