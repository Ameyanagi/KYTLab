export const enContent = {
  product: {
    introduction: "Hazard Prediction Training (KYT; from Japanese Kiken Yochi Training)",
    disclaimer:
      "KYTLab supports facilitated safety training. It does not replace a task-specific risk assessment, safe work procedure, competent supervision, or applicable legal and organizational requirements. The team must verify all AI-generated content before use.",
  },
  rounds: {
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
  },
  incidentQuestions: [
    {
      key: "caught",
      label: "Pinched / caught between",
      question: "Could someone be pinched or caught between objects?",
    },
    { key: "cut", label: "Cut / abrasion", question: "Could someone be cut or scraped?" },
    {
      key: "entangled",
      label: "Entanglement",
      question: "Could clothing, hair, or a body part be pulled into moving equipment?",
    },
    {
      key: "fall",
      label: "Fall / slip / trip",
      question: "Could someone fall from height, slip, or trip?",
    },
    {
      key: "burn",
      label: "Burn",
      question: "Could someone be burned by heat, chemicals, steam, or another source?",
    },
    {
      key: "back",
      label: "Back strain / musculoskeletal injury",
      question: "Could the lift, posture, force, or repetition cause strain?",
    },
    { key: "shock", label: "Electric shock", question: "Could someone contact live electricity?" },
    {
      key: "collision",
      label: "Collision / struck-by",
      question: "Could a person be hit by a vehicle, load, or falling object?",
    },
    { key: "other", label: "Other", question: "What other incident could occur?" },
  ],
  facilitatorScript: {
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
  },
} as const;
