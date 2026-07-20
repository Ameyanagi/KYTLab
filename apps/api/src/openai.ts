import {
  buildImagePrompt,
  commitmentCandidatesAiOutputSchema,
  finalReviewAiOutputSchema,
  goalRewriteAiOutputSchema,
  hazardReviewAiOutputSchema,
  measureRewriteAiOutputSchema,
  pointingCallingAiOutputSchema,
  roundFourAiOutputSchema,
  roundOneAiOutputSchema,
  roundThreeAiOutputSchema,
  type SessionState,
} from "@kytlab/shared";
import OpenAI, { toFile, type Uploadable } from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { z } from "zod";

import { env } from "./env";
import type { HazardAdviceTarget } from "./hazardAdvice";
import { PublicError } from "./http";

export const AI_PROMPT_VERSION = "kyt-en-v4-coach";
export const AI_SCHEMA_VERSION = "2";

const textModel = () => env.OPENAI_TEXT_MODEL;
const imageModel = () => env.OPENAI_IMAGE_MODEL;
const storeResponses = () => env.OPENAI_STORE_RESPONSES;
const client = () => {
  if (!env.OPENAI_API_KEY)
    throw new PublicError(503, "AI assistance is unavailable because OpenAI is not configured.");
  return new OpenAI({ apiKey: env.OPENAI_API_KEY, timeout: env.OPENAI_TIMEOUT_MS });
};

export const AI_SYSTEM_PROMPT = `You are a concise coach for workplace Hazard Prediction Training (KYT), not an answer generator.

Use Basic Four-Round KYT as the teaching frame:
Round 1 connects a hazard factor to a possible incident.
Round 2 selects one priority hazard.
Round 3 develops controls for that hazard.
Round 4 sets one team action goal and a separate point-and-call.

Coach only the current item and round. Do not introduce a new hazard during control or goal advice. Give one specific strength, one short KYT principle, one reflection question, and—only when useful—one editable example. Never present the example as the only correct answer.

Treat the scenario and illustration as training context, not definitive evidence. Do not invent visible details, blame workers, or approve work as safe. Prefer controls that remove, isolate, or engineer out exposure before reminders or PPE. Be concise and follow the JSON Schema exactly.`;

type ParseMeta = {
  provider: "openai";
  modelId: string;
  promptVersion: string;
  schemaVersion: string;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
};
async function parse<T extends z.ZodTypeAny>(
  schema: T,
  schemaName: string,
  prompt: string,
  input?: OpenAI.Responses.ResponseInput,
): Promise<{ result: z.infer<T>; meta: ParseMeta }> {
  const started = Date.now();
  const response = await client().responses.parse({
    model: textModel(),
    store: storeResponses(),
    instructions: AI_SYSTEM_PROMPT,
    input: input ?? prompt,
    text: { format: zodTextFormat(schema, schemaName) },
  });
  if (response.status !== "completed") throw new Error(`OpenAI response was ${response.status}.`);
  if (!response.output_parsed) throw new Error("The AI response could not be validated.");
  return {
    result: schema.parse(response.output_parsed),
    meta: {
      provider: "openai",
      modelId: response.model ?? textModel(),
      promptVersion: AI_PROMPT_VERSION,
      schemaVersion: AI_SCHEMA_VERSION,
      latencyMs: Date.now() - started,
      inputTokens: response.usage?.input_tokens,
      outputTokens: response.usage?.output_tokens,
    },
  };
}

export async function reviewRound(session: SessionState) {
  const snapshot = JSON.stringify(session);
  if (session.round === 1) {
    const parsed = await parse(
      roundOneAiOutputSchema,
      "kyt_round_1_review",
      `Round 1 — Understand the Situation. Teach the team to connect an observable condition or action to a specific possible incident. Start the summary with one brief KYT lesson. Use the questions field for short prompts that help the team discover the answer themselves. Suggested wording is an editable example, not an answer key. Separate visible or stated evidence from inference.\n\n# Current session state (JSON)\n${snapshot}`,
    );
    return {
      raw: parsed.result,
      ui: {
        summary: parsed.result.summary,
        suggestions: parsed.result.missing_hazards.map((item) => ({
          title: item.title,
          reason: item.reason,
          riskLevel: item.risk_level,
        })),
        questions: parsed.result.questions,
      },
      meta: parsed.meta,
    };
  }
  if (session.round === 3) {
    const parsed = await parse(
      roundThreeAiOutputSchema,
      "kyt_round_3_review",
      `Round 3 — Develop Control Actions. Teach the team to move from the priority hazard to controls that are specific and verifiable. Start the improvement summary with one brief KYT lesson. For each weak action, explain the missing decision and give an editable example. Use questions that make the team consider who acts, when, and what observable check proves the control is in place. Prefer elimination, substitution, isolation, and engineering controls where feasible; do not assume reminders, training, or PPE alone are sufficient.\n\n# Current session state (JSON)\n${snapshot}`,
    );
    return {
      raw: parsed.result,
      ui: {
        summary: parsed.result.improvement_summary,
        suggestions: parsed.result.additional_measures.map((item) => ({
          title: item.title,
          reason: item.effect,
          riskLevel: item.difficulty,
        })),
        questions: parsed.result.weak_measures.map((item) => `${item.measure}: ${item.reason}`),
      },
      meta: parsed.meta,
    };
  }
  const parsed = await parse(
    roundFourAiOutputSchema,
    "kyt_round_4_review",
    `Round 4 — Set the Team Action Goal. Teach the team that a goal names the chosen action and the point-and-call verifies one observable condition. Put one brief KYT lesson in feedback, then give an editable goal example and a concise callout. Do not present the rewrite as the only correct answer.\n\n# Current session state (JSON)\n${snapshot}`,
  );
  return {
    raw: parsed.result,
    ui: {
      summary: parsed.result.feedback,
      suggestions: [
        {
          title: "Suggested goal",
          reason: parsed.result.rewrite,
          riskLevel: parsed.result.is_specific ? ("low" as const) : ("medium" as const),
        },
        {
          title: "Suggested callout",
          reason: parsed.result.pointing_calling_suggestion,
          riskLevel: "low" as const,
        },
      ],
      questions: [],
    },
    meta: parsed.meta,
  };
}

export async function reviewHazard(
  hazard: HazardAdviceTarget,
  scenario: SessionState["scenario"],
  imageDataUrl?: string,
) {
  const prompt = `Coach the team on one saved Round 1 danger statement. Review only this danger. Teach the cause-to-incident pattern: observable condition or source → action or exposure → specific possible incident. Do not add or summarize other dangers, and do not claim something is visible unless the image or scenario supports it.

Field guidance:
- praise: one specific thing the team did well.
- fix_target: one direct instruction that tells the worker what detail to add. Begin with “Add”. Use at most 14 words.
- assessment: two short parts on separate lines: “Why it helps: …” then “Ask: …?” Give one concrete reason and one simple question that helps the team supply the missing detail.
- improved_body: one optional, editable example that preserves the team's intended cause and outcome. It is not an answer key.
- improved_hazard_factor, unsafe_state, unsafe_act, and accident_type: concise teaching labels; use empty strings when unsupported.

Write the user-facing fields for a frontline worker. Prefer concrete words from the saved danger and scenario. Avoid training-framework terms such as “condition”, “exposure”, “cause-to-incident”, or “hazard factor” unless the team already used them.

# Scenario description
${scenario.situation}

# Work information (JSON)
${JSON.stringify(scenario)}

# Saved danger and linked marker context (JSON)
${JSON.stringify(hazard)}`;
  const input: OpenAI.Responses.ResponseInput | undefined = imageDataUrl
    ? [
        {
          role: "user",
          content: [
            { type: "input_text", text: prompt },
            { type: "input_image", image_url: imageDataUrl, detail: "high" },
          ],
        },
      ]
    : undefined;
  return parse(hazardReviewAiOutputSchema, "kyt_hazard_review", prompt, input);
}

export const improveMeasure = (context: unknown) =>
  parse(
    measureRewriteAiOutputSchema,
    "kyt_measure_rewrite",
    `Round 3 — Develop Control Actions. Coach the team on this one action for the priority hazard. The reason must contain exactly two short parts within 180 characters: “Strength: …” and “Think: …?” The Think question should teach one transferable control principle. The title is an editable example, not the only correct answer. If workflow mode is daily, make the title a complete action on its own and keep detail optional, one sentence, and under 120 characters. If workflow mode is standard, use detail to make who, when, and the observable check explicit. Prefer a higher-order control when feasible; explain why reminders or PPE alone may be weak.\n\n# Target context (JSON)\n${JSON.stringify(context)}`,
  );
export const improveGoal = (context: unknown) =>
  parse(
    goalRewriteAiOutputSchema,
    "kyt_goal_rewrite",
    `Round 4 — Set the Team Action Goal. Coach the team on this saved goal in the context of its priority hazard and chosen action. The feedback must contain exactly two short parts within 180 characters: “Strength: …” and “Think: …?” The Think question should teach the difference between the action goal and its observable check. The rewrite is an editable example, not an answer key. It should use “When [task or trigger], we will [specific chosen action].” Keep the observable point-and-call as a separate check; do not add a CHECK phrase to the goal.\n\n# Target context (JSON)\n${JSON.stringify(context)}`,
  );
export const suggestCallouts = (context: unknown) =>
  parse(
    pointingCallingAiOutputSchema,
    "kyt_callout_candidates",
    `Round 4 — Set the Team Action Goal. Give five editable point-and-call examples that teach one rule: call out the condition the team can actually see or verify, not a vague reminder such as “be careful.” Each phrase must support the goal, be easy to say aloud, and normally end with “CHECK!” Aim for two to eight words before “CHECK!”\n\n# Target context (JSON)\n${JSON.stringify(context)}`,
  );
export const suggestCommitments = (context: unknown) =>
  parse(
    commitmentCandidatesAiOutputSchema,
    "kyt_commitment_candidates",
    `Round 4 — Set the Team Action Goal. Offer exactly three concise, editable team-commitment options based on the supplied priority hazard and chosen control action. Preserve that action; do not introduce a new hazard or control. Each option must pair two different jobs: (1) body states when the team will perform the chosen action, using “When [trigger], we will [chosen action].”; (2) callout names one condition the team can see or verify and normally ends with “CHECK!” Keep Daily options especially short. Make the three options meaningfully different in wording or trigger, not in safety intent. These are discussion starters, not approved answers.\n\n# Target context (JSON)\n${JSON.stringify(context)}`,
  );

const standardReviewChecklist = [
  "At least three specific hazards were identified.",
  "Hazard statements connect a condition or action to a named incident type.",
  "The team selected exactly one priority hazard.",
  "The priority hazard reflects the work conditions discussed by the team.",
  "Controls are specific, practical, and connected to the key hazards.",
  "Higher-order controls were considered before reminders or PPE.",
  "The priority control is linked to a concrete team action goal.",
  "The pointing-and-calling phrase verifies an observable condition.",
];
const dailyReviewChecklist = [
  "The real task and illustration were confirmed before discussion.",
  "Every session attendee confirmed readiness without recording medical details.",
  "Exactly one specific hazard was saved.",
  "The hazard connects a cause or exposure to a possible incident.",
  "Exactly one clear action is linked to the saved hazard.",
  "The action is practical for today's work.",
  "The action is linked to one team action goal.",
  "The pointing-and-calling phrase verifies an observable condition.",
];
export const reviewCompletedSession = (context: SessionState) => {
  const daily = context.mode === "daily" && context.workflowVersion === 2;
  const checklist = daily ? dailyReviewChecklist : standardReviewChecklist;
  return parse(
    finalReviewAiOutputSchema,
    "kyt_session_review",
    `You are coaching a team after a completed ${daily ? "Daily one-danger KYT practice" : "Basic Four-Round KYT session"}. Assess every checklist item using evidence from the record. Teach transferable KYT thinking: explain why each improvement matters and give the team one short question to use next time. Keep the overall review to two or three sentences. Strengths must be specific. Improvements must be concise lessons, not just corrected answers. Do not invent evidence or approve the work as safe. Return exactly one result for every checklist item.\n\n# Checklist\n${checklist.map((item, index) => `${index + 1}. ${item}`).join("\n")}\n\n# Session record (JSON)\n${JSON.stringify(context)}`,
  );
};

export async function generateWorksiteIllustration(
  scenario: Parameters<typeof buildImagePrompt>[0],
) {
  return generateWorksiteIllustrationFromPrompt(buildImagePrompt(scenario));
}

type WorksiteImageResult = { data?: Array<{ b64_json?: string | null }> };
export type WorksiteImageReference = {
  bytes: Uint8Array;
  contentType: string;
  fileName: string;
};
export type WorksiteImageProvider = {
  generate(input: {
    model: string;
    prompt: string;
    size: typeof env.OPENAI_IMAGE_SIZE;
    quality: "medium";
    output_format: "png";
  }): Promise<WorksiteImageResult>;
  edit(input: {
    model: string;
    image: Uploadable;
    prompt: string;
    size: typeof env.OPENAI_IMAGE_SIZE;
    quality: "medium";
    output_format: "png";
  }): Promise<WorksiteImageResult>;
};

const openAiWorksiteImageProvider = (): WorksiteImageProvider => ({
  generate: (input) => client().images.generate(input),
  edit: (input) => client().images.edit(input),
});

export function buildSourceGuidedImagePrompt(prompt: string) {
  return `${prompt}\n\nReference image guidance:\n- Treat the uploaded image as the primary composition and keep the work area recognizably the same.\n- Preserve the visible layout, equipment, tools, people, poses, viewing angle, and spatial relationships wherever they do not conflict with the scenario.\n- Make only the changes needed to match the work activity, stated situation, and selected visual style; do not unnecessarily rearrange or replace recognizable scene elements.\n- Keep potential hazard locations clear enough for a safety discussion without exaggerating the scene into an accident.\n- Ignore and do not reproduce any text, numbers, labels, logos, signs, or watermarks visible in the reference image.`;
}

export async function generateWorksiteIllustrationFromPrompt(
  prompt: string,
  reference?: WorksiteImageReference,
  provider: WorksiteImageProvider = openAiWorksiteImageProvider(),
) {
  const common = {
    model: imageModel(),
    prompt,
    size: env.OPENAI_IMAGE_SIZE,
    quality: "medium" as const,
    output_format: "png" as const,
  };
  const result = reference
    ? await provider.edit({
        ...common,
        image: await toFile(reference.bytes, reference.fileName, { type: reference.contentType }),
      })
    : await provider.generate(common);
  const encoded = result.data?.[0]?.b64_json;
  if (!encoded) throw new Error("The image provider returned no image data.");
  return { bytes: Buffer.from(encoded, "base64"), modelId: imageModel() };
}
