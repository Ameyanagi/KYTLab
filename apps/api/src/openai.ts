import {
  buildImagePrompt,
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

export const AI_PROMPT_VERSION = "kyt-en-v2-concise";
export const AI_SCHEMA_VERSION = "2";

const textModel = () => env.OPENAI_TEXT_MODEL;
const imageModel = () => env.OPENAI_IMAGE_MODEL;
const storeResponses = () => env.OPENAI_STORE_RESPONSES;
const client = () => {
  if (!env.OPENAI_API_KEY)
    throw new PublicError(503, "AI assistance is unavailable because OpenAI is not configured.");
  return new OpenAI({ apiKey: env.OPENAI_API_KEY, timeout: env.OPENAI_TIMEOUT_MS });
};

const AI_SYSTEM_PROMPT = `You are an experienced facilitator of workplace Hazard Prediction Training. Help the team improve workplace safety by identifying overlooked dangers, vague danger statements, and missing or weak controls. Treat the supplied scenario and illustration as training context, not as definitive evidence. Make concrete suggestions without claiming certainty. The team must review and decide whether to use every suggestion. For item-level advice, state a specific strength before improvement advice. Be concise, use one short reason, avoid repeating the scenario, and stay within every schema length limit. Respond strictly according to the provided JSON Schema and write all user-facing content in clear workplace-safety English.`;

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
      `Round 1 — Identify the Hazards. Review the team's current hazard statements. Identify important hazards that may have been overlooked, suggest clearer rewrites, and list questions the facilitator should ask. Separate what is visible or stated from what you are inferring.\n\n# Current session state (JSON)\n${snapshot}`,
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
      `Round 3 — Develop Countermeasures. Review the controls proposed for each key hazard. Identify missing controls and rewrite weak or vague measures so they are specific, practical, and verifiable. Prefer elimination, substitution, isolation, and engineering controls where feasible; do not assume that training or PPE alone is sufficient.\n\n# Current session state (JSON)\n${snapshot}`,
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
    `Round 4 — Set the Team Action Goal. Evaluate whether each team action goal and pointing-and-calling phrase is specific, practical, observable, and connected to an adopted control. Suggest an improved goal and a concise callout where needed.\n\n# Current session state (JSON)\n${snapshot}`,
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
  const prompt = `Review one saved danger statement from a Hazard Prediction Training session using these seven rules: (1) worker viewpoint; (2) condition or source → action or exposure → incident type; (3) end with a specific incident type; (4) consider unsafe condition and unsafe action; (5) explain the underlying exposure; (6) use observable specific wording; (7) describe what is happening rather than only what is absent. Review only the supplied danger. Do not add, summarize, or rewrite any other dangers. Do not claim that something is present unless it is visible or stated. Start with one specific strength in the praise field before giving improvement advice. Treat improved_body as optional, editable suggested wording that preserves the participant's intended cause and possible outcome. Use empty strings for fields that do not apply.\n\n# Scenario description\n${scenario.situation}\n\n# Work information (JSON)\n${JSON.stringify(scenario)}\n\n# Saved danger and linked marker context (JSON)\n${JSON.stringify(hazard)}`;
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
    `Round 3 — Develop Countermeasures. Rewrite the following control for the key hazard so it is specific, practical, and verifiable. Make clear who will do what, when, and how. Return a concise title, supporting detail, and a short reason for the improvement.\n\n# Target context (JSON)\n${JSON.stringify(context)}`,
  );
export const improveGoal = (context: unknown) =>
  parse(
    goalRewriteAiOutputSchema,
    "kyt_goal_rewrite",
    `Round 4 — Set the Team Action Goal. Rewrite the following goal so it can be applied at the worksite. Use the pattern “When [task or trigger], we will [specific control/action] and [verification or safe behavior].” Return the improved goal and a brief explanation.\n\n# Target context (JSON)\n${JSON.stringify(context)}`,
  );
export const suggestCallouts = (context: unknown) =>
  parse(
    pointingCallingAiOutputSchema,
    "kyt_callout_candidates",
    `Round 4 — Set the Team Action Goal. Suggest five short pointing-and-calling phrases that support the following goal. Each phrase must name a visible or verifiable condition, be easy to say aloud, and normally end with “CHECK!” Aim for two to eight words before “CHECK!”\n\n# Target context (JSON)\n${JSON.stringify(context)}`,
  );

const reviewChecklist = [
  "At least three specific hazards were identified.",
  "Hazard statements connect a condition or action to a named incident type.",
  "The team selected one or two key hazards.",
  "Severity and likelihood were discussed for each key hazard.",
  "Controls are specific, practical, and connected to the key hazards.",
  "Higher-order controls were considered before reminders or PPE.",
  "The priority control is linked to a concrete team action goal.",
  "The pointing-and-calling phrase verifies an observable condition.",
];
export const reviewCompletedSession = (context: SessionState) =>
  parse(
    finalReviewAiOutputSchema,
    "kyt_session_review",
    `You are reviewing a completed standard four-round KYT session. Assess the session against every checklist item. Cite evidence from the supplied session record, give practical advice, and keep the tone constructive. Do not invent evidence. Return an overall review in two or three sentences, strengths, improvements for the next session, and exactly one result for every checklist item.\n\n# Checklist\n${reviewChecklist.map((item, index) => `${index + 1}. ${item}`).join("\n")}\n\n# Session record (JSON)\n${JSON.stringify(context)}`,
  );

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
