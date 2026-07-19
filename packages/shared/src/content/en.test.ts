import { describe, expect, test } from "bun:test";
import { enContent, getEnContent, legacyEnContent } from "../index";

describe("English workflow content", () => {
  test("keeps the original round metadata and prompts as the legacy default", () => {
    expect(enContent).toBe(legacyEnContent);
    expect(getEnContent("daily", 1)).toBe(legacyEnContent);
    expect(enContent.rounds[1]).toEqual({
      eyebrow: "Round 1",
      title: "Identify the hazards",
      question: "What hazards are hidden in this work situation?",
    });
    expect(enContent.facilitatorScript.round3).toEqual([
      "What will we do to control this key hazard?",
      "Make each control specific: who will do what, when, and how?",
    ]);
    expect(enContent.product.introduction).toBe("KYTLab supports Hazard Prediction Training.");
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
      { eyebrow: "Step 1", title: "Find dangers", question: "What could go wrong here?" },
      {
        eyebrow: "Step 2",
        title: "Choose focus",
        question: "Which one or two dangers matter most?",
      },
      { eyebrow: "Step 3", title: "Plan practical actions", question: "What will we do?" },
      {
        eyebrow: "Step 4",
        title: "Team commitment",
        question: "What will we commit to?",
      },
    ]);
    expect(standard.facilitatorScript.round1).toEqual(["Write each danger in one clear sentence."]);
    expect(standard.facilitatorScript.round3).toEqual([
      "Write and adopt a practical action for each focus.",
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
