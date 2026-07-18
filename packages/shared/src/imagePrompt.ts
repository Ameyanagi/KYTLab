export interface ImagePromptScenario {
  title: string;
  situation: string;
  location: string;
  people: string;
  tools: string;
  notes: string;
}

export const NO_TEXT_DIRECTIVE =
  "CRITICAL: Do not include any text, letters, words, numbers, captions, labels, speech bubbles, written signs, logos, or watermarks anywhere in the image. Use blank signs or text-free pictograms where necessary.";

const value = (input: string) => input.trim() || "Not specified";

export function buildImagePrompt(scenario: ImagePromptScenario) {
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
- Realistic, professional workplace-safety training image.
- Legible people, equipment, worksite structure, and potential hazard locations.
- Landscape 3:2 composition with a slightly elevated viewpoint.

${NO_TEXT_DIRECTIVE}`;
}
