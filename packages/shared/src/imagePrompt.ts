import type { VisualStyle } from "./contracts";

export interface ImagePromptScenario {
  title: string;
  situation: string;
  visualStyle?: VisualStyle;
  location?: string;
  people?: string;
  tools?: string;
  notes?: string;
}

export const NO_TEXT_DIRECTIVE =
  "CRITICAL: Do not include any text, letters, words, numbers, captions, labels, speech bubbles, written signs, logos, or watermarks anywhere in the image. Use blank signs or text-free pictograms where necessary.";

const value = (input?: string) => input?.trim() || "Not specified";

const styleInstructions: Record<VisualStyle, string[]> = {
  illustration: [
    "A clean, hand-drawn safety-training illustration in a restrained comic or animation style, with simplified forms, clear silhouettes, expressive but credible poses, and flat-to-soft shading.",
    "Intentionally non-photorealistic: simplify surface detail and texture so small rendering imperfections do not distract from the work activity, unsafe conditions, and spatial relationships.",
  ],
  photorealistic: [
    "A photorealistic documentary-style workplace scene with natural lighting, credible materials, and lifelike people.",
  ],
  training_render: [
    "A polished 3D safety-training render with realistic proportions, clear depth, and highly legible equipment and body posture.",
  ],
};

export function buildImagePrompt(scenario: ImagePromptScenario) {
  const visualStyle = scenario.visualStyle ?? "illustration";
  return `You create clear worksite illustrations for workplace-safety training.

Create a landscape illustration for a KYT (Hazard Prediction Training) discussion.

Objectives:
- Give participants enough visual information to identify and discuss hazards.
- Show a normal work activity, not only the instant before an accident.
- Include relevant equipment, tools, people, posture, work-area layout, and surrounding conditions.
- Avoid blood, visible injury, graphic content, or horror.
- Make important spatial relationships easy to understand.
- Do not place explanatory text in the image.

Work activity: ${value(scenario.title)}
Situation: ${value(scenario.situation)}
Location: ${value(scenario.location)}
People involved: ${value(scenario.people)}
Machinery and tools: ${value(scenario.tools)}
Additional context: ${value(scenario.notes)}

Visual style:
- Selected visual style: ${visualStyle}.
${styleInstructions[visualStyle].map((instruction) => `- ${instruction}`).join("\n")}
- Professional workplace-safety training image; never glamorize unsafe behavior.
- Legible people, equipment, worksite structure, and potential hazard locations.
- Landscape 3:2 composition with a slightly elevated viewpoint.

${NO_TEXT_DIRECTIVE}`;
}
