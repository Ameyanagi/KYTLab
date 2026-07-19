import type { SessionMode, WorkflowVersion } from "../contracts";

const product = {
  introduction: "KYTLab supports Hazard Prediction Training.",
  disclaimer:
    "KYTLab supports guided safety training. It does not replace a task-specific risk assessment, safe work procedure, trained supervision, or applicable legal and workplace requirements. The team must check all AI-generated content before use.",
} as const;

const modes = {
  standard: {
    title: "Standard training",
    description:
      "Find several dangers, choose one focus, plan practical actions, and make a team commitment.",
  },
  daily: {
    title: "Daily one-danger practice",
    description: "Choose one danger and finish with one practical action and a three-repeat call.",
  },
} as const;

const feedback = {
  strengthsTitle: "What you did well",
  nextDecisionTitle: "Next decision",
  optionalAiTitle: "Optional AI advice",
  completionNote: "The training steps are complete. This does not approve the work as safe.",
} as const;

const incidentQuestions = [
  {
    key: "caught",
    label: "Pinched or caught",
    question: "Could someone be pinched or caught between objects?",
  },
  { key: "cut", label: "Cut or scrape", question: "Could someone be cut or scraped?" },
  {
    key: "entangled",
    label: "Pulled into equipment",
    question: "Could clothing, hair, or a body part be pulled into moving equipment?",
  },
  {
    key: "fall",
    label: "Fall, slip, or trip",
    question: "Could someone fall from height, slip, or trip?",
  },
  {
    key: "burn",
    label: "Burn",
    question: "Could someone be burned by heat, chemicals, steam, or another source?",
  },
  {
    key: "back",
    label: "Strain or sprain",
    question: "Could the lift, posture, force, or repetition cause a strain or sprain?",
  },
  { key: "shock", label: "Electric shock", question: "Could someone touch live electricity?" },
  {
    key: "collision",
    label: "Hit by something",
    question: "Could a person be hit by a vehicle, load, or falling object?",
  },
  { key: "other", label: "Other", question: "What else could happen?" },
] as const;

const legacyRounds = {
  0: {
    eyebrow: "Preparation",
    title: "Confirm the work",
    question: "Is the illustration accurate enough, and is everyone fit and ready?",
  },
  1: {
    eyebrow: "Round 1",
    title: "Identify the hazards",
    question: "What hazards are hidden in this work situation?",
  },
  2: {
    eyebrow: "Round 2",
    title: "Select the key hazards",
    question: "Which hazards require the team's highest attention today?",
  },
  3: {
    eyebrow: "Round 3",
    title: "Develop countermeasures",
    question: "What will we do to control each key hazard?",
  },
  4: {
    eyebrow: "Round 4",
    title: "Set the team action goal",
    question: "This is what our team will do.",
  },
} as const;

const legacyFacilitatorScript = {
  preparation: [
    "Is everyone fit and ready for today's work?",
    "Let's confirm the task, work area, and anything different from normal.",
  ],
  round1: [
    "What hazards are hidden in this work situation?",
    "Describe the condition, action, and resulting incident.",
  ],
  round2: [
    "Vote for the hazards that deserve the team's highest attention today.",
    "We will select one or two key hazards.",
  ],
  round3: [
    "What will we do to control this key hazard?",
    "Make each control specific: who will do what, when, and how?",
  ],
  round4: [
    "Which adopted control is our priority?",
    "Choose a short condition we can point at and verify.",
  ],
} as const;

const standardV2Rounds = {
  0: {
    eyebrow: "Preparation",
    title: "Confirm the work",
    question: "Is the illustration accurate enough, and is everyone fit and ready?",
  },
  1: {
    eyebrow: "Step 1",
    title: "Find dangers",
    question: "What could go wrong here?",
  },
  2: {
    eyebrow: "Step 2",
    title: "Choose focus",
    question: "Which one or two dangers matter most?",
  },
  3: {
    eyebrow: "Step 3",
    title: "Plan practical actions",
    question: "What will we do?",
  },
  4: {
    eyebrow: "Step 4",
    title: "Team commitment",
    question: "What will we commit to?",
  },
} as const;

const standardV2FacilitatorScript = {
  preparation: legacyFacilitatorScript.preparation,
  round1: ["Write each danger in one clear sentence."],
  round2: ["Choose and rate one or two focus dangers."],
  round3: ["Write and adopt a practical action for each focus."],
  round4: ["Choose a commitment and a short CHECK! call."],
} as const;

const sharedContent = { product, modes, feedback, incidentQuestions } as const;

export const legacyEnContent = {
  ...sharedContent,
  rounds: legacyRounds,
  facilitatorScript: legacyFacilitatorScript,
} as const;

export const standardV2EnContent = {
  ...sharedContent,
  rounds: standardV2Rounds,
  facilitatorScript: standardV2FacilitatorScript,
} as const;

export const dailyV2EnContent = {
  ...standardV2EnContent,
  rounds: {
    ...standardV2Rounds,
    1: {
      eyebrow: "Step 1",
      title: "Choose today's danger",
      question: "What could go wrong today?",
    },
    3: {
      eyebrow: "Step 2",
      title: "Plan one practical action",
      question: "What will we do?",
    },
    4: {
      eyebrow: "Step 3",
      title: "Team commitment",
      question: "What will we commit to?",
    },
  },
  facilitatorScript: {
    ...standardV2FacilitatorScript,
    round1: ["Write today's danger in one clear sentence."],
    round3: ["Write and adopt one practical action."],
  },
} as const;

/** Existing callers keep version 1 round metadata until they select content by mode and version. */
export const enContent = legacyEnContent;

export function getEnContent(mode: SessionMode, version: WorkflowVersion) {
  if (version === 1) return legacyEnContent;
  return mode === "daily" ? dailyV2EnContent : standardV2EnContent;
}
