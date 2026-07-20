import { describe, expect, test } from "bun:test";

import { enContent, getEnContent, legacyEnContent, standardV2EnContent } from "../index";

describe("English workflow content", () => {
  test("uses Basic Four-Round KYT by default and preserves legacy content by version", () => {
    expect(enContent).toBe(standardV2EnContent);
    expect(getEnContent("daily", 1)).toBe(legacyEnContent);
    expect(legacyEnContent.rounds[1]).toEqual({
      eyebrow: "Round 1",
      title: "Identify the hazards",
      question: "What hazards are hidden in this work situation?",
    });
    expect(legacyEnContent.facilitatorScript.round3).toEqual([
      "What will we do to control this key hazard?",
      "Make each control specific: who will do what, when, and how?",
    ]);
    expect(enContent.product.introduction).toBe(
      "KYTLab guides teams through Basic Four-Round KYT.",
    );
    expect(enContent.feedback.nextDecisionTitle).toBe("Next decision");
  });

  test("selects version 2 questions and facilitator prompts by mode", () => {
    const standard = getEnContent("standard", 2);
    const daily = getEnContent("daily", 2);

    expect([
      standard.rounds[1],
      standard.rounds[2],
      standard.rounds[3],
      standard.rounds[4],
    ]).toEqual([
      {
        eyebrow: "Round 1",
        title: "Understand the situation",
        question: "What hazards are hidden here?",
      },
      {
        eyebrow: "Round 2",
        title: "Identify the priority hazard",
        question: "Which hazard matters most?",
      },
      {
        eyebrow: "Round 3",
        title: "Develop control actions",
        question: "What 2–3 actions will control it?",
      },
      {
        eyebrow: "Round 4",
        title: "Set the team action goal",
        question: "What will we do and check?",
      },
    ]);
    expect(standard.facilitatorScript.round1).toEqual(["Describe at least three hazards."]);
    expect(standard.facilitatorScript.round2).toEqual(["Choose one priority hazard."]);
    expect(standard.facilitatorScript.round3).toEqual([
      "Define 2–3 actions: who, what, when, and how to verify.",
    ]);
    expect(daily.rounds[1].question).toBe("What could go wrong today?");
    expect(daily.rounds[3]).toEqual({
      eyebrow: "Step 2",
      title: "Plan one practical action",
      question: "What will we do?",
    });
    expect(daily.facilitatorScript.round3).toEqual(["Write and adopt one practical action."]);
  });
});
