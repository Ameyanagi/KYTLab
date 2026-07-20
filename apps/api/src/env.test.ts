import { describe, expect, test } from "bun:test";

import { parseEnvironment } from "./env";

const base = {
  DATABASE_URL: "postgresql://kytlab:secret@localhost:5432/kytlab",
  REDIS_URL: "redis://localhost:6379",
  WEB_ORIGIN: "https://kyt.example.com",
  BETTER_AUTH_SECRET: "a-development-secret-that-is-long-enough",
  BETTER_AUTH_URL: "https://api.kyt.example.com",
};

describe("environment validation", () => {
  test("applies the required OpenAI model defaults", () => {
    const parsed = parseEnvironment(base);
    expect(parsed.OPENAI_PROVIDER).toBe("openai");
    expect(parsed.OPENAI_TEXT_MODEL).toBe("gpt-5.6-luna");
    expect(parsed.OPENAI_IMAGE_MODEL).toBe("gpt-image-2");
    expect(parsed.OPENAI_STORE_RESPONSES).toBe(false);
  });

  test("normalizes and deduplicates trusted origins", () => {
    const parsed = parseEnvironment({
      ...base,
      WEB_ORIGIN: "https://kyt.example.com, http://localhost:3000,https://kyt.example.com",
    });
    expect(parsed.WEB_ORIGIN).toEqual(["https://kyt.example.com", "http://localhost:3000"]);
  });

  test("rejects weak secrets and partial S3 credentials", () => {
    expect(() => parseEnvironment({ ...base, BETTER_AUTH_SECRET: "too-short" })).toThrow(
      "at least 32 characters",
    );
    expect(() =>
      parseEnvironment({ ...base, S3_BUCKET: "kytlab", S3_ACCESS_KEY: "access" }),
    ).toThrow("configured together");
  });

  test("does not include secret values in validation errors", () => {
    const badSecret = "do-not-print-this";
    try {
      parseEnvironment({ ...base, BETTER_AUTH_SECRET: badSecret });
      throw new Error("expected validation failure");
    } catch (error) {
      expect(String(error)).not.toContain(badSecret);
    }
  });
});
