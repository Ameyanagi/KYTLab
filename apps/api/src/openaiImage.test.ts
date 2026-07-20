import { describe, expect, test } from "bun:test";

import {
  AI_PROMPT_VERSION,
  AI_SYSTEM_PROMPT,
  buildSourceGuidedImagePrompt,
  generateWorksiteIllustrationFromPrompt,
  type WorksiteImageProvider,
} from "./openai";

const encoded = Buffer.from("generated-image").toString("base64");

describe("KYT coaching prompt", () => {
  test("teaches a principle and reflection before offering an editable example", () => {
    expect(AI_PROMPT_VERSION).toBe("kyt-en-v4-coach");
    expect(AI_SYSTEM_PROMPT).toContain("not an answer generator");
    expect(AI_SYSTEM_PROMPT).toContain("KYT principle");
    expect(AI_SYSTEM_PROMPT).toContain("reflection question");
    expect(AI_SYSTEM_PROMPT).toContain("editable example");
    expect(AI_SYSTEM_PROMPT).toContain("Do not invent visible details");
  });
});

describe("worksite illustration provider selection", () => {
  test("uses text generation when no source image is supplied", async () => {
    const calls: string[] = [];
    const provider: WorksiteImageProvider = {
      generate: async () => {
        calls.push("generate");
        return { data: [{ b64_json: encoded }] };
      },
      edit: async () => {
        calls.push("edit");
        return { data: [{ b64_json: encoded }] };
      },
    };
    const result = await generateWorksiteIllustrationFromPrompt("prompt", undefined, provider);
    expect(calls).toEqual(["generate"]);
    expect(Buffer.from(result.bytes).toString()).toBe("generated-image");
  });

  test("uses the image edit/reference endpoint when a source image is supplied", async () => {
    const calls: Array<{ operation: string; prompt?: string; image?: unknown }> = [];
    const provider: WorksiteImageProvider = {
      generate: async (input) => {
        calls.push({ operation: "generate", prompt: input.prompt });
        return { data: [{ b64_json: encoded }] };
      },
      edit: async (input) => {
        calls.push({ operation: "edit", prompt: input.prompt, image: input.image });
        return { data: [{ b64_json: encoded }] };
      },
    };
    const prompt = buildSourceGuidedImagePrompt("base prompt");
    await generateWorksiteIllustrationFromPrompt(
      prompt,
      {
        bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
        contentType: "image/png",
        fileName: "reference.png",
      },
      provider,
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]?.operation).toBe("edit");
    expect(calls[0]?.prompt).toContain("Reference image guidance");
    expect(calls[0]?.image).toBeInstanceOf(File);
  });

  test("does not silently accept an empty provider result", async () => {
    const provider: WorksiteImageProvider = {
      generate: async () => ({ data: [] }),
      edit: async () => ({ data: [] }),
    };
    await expect(
      generateWorksiteIllustrationFromPrompt("prompt", undefined, provider),
    ).rejects.toThrow("returned no image data");
  });
});
