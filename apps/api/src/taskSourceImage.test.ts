import { describe, expect, test } from "bun:test";

import { PublicError } from "./http";
import {
  detectTaskSourceImage,
  MAX_TASK_SOURCE_IMAGE_BYTES,
  readTaskSourceImageUpload,
  taskSourceImageObjectKey,
  validateTaskSourceImage,
} from "./taskSourceImage";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0]);
const webp = new TextEncoder().encode("RIFF1234WEBPdata");

describe("task reference image validation", () => {
  test("detects PNG, JPEG, and WebP by file signature", () => {
    expect(detectTaskSourceImage(png)).toEqual({ contentType: "image/png", extension: "png" });
    expect(detectTaskSourceImage(jpeg)).toEqual({ contentType: "image/jpeg", extension: "jpg" });
    expect(detectTaskSourceImage(webp)).toEqual({ contentType: "image/webp", extension: "webp" });
  });

  test("rejects spoofed MIME types and unknown image bytes", () => {
    expect(() => validateTaskSourceImage(png, "image/jpeg")).toThrow("file type does not match");
    expect(() => validateTaskSourceImage(new Uint8Array([1, 2, 3]), "image/png")).toThrow(
      "valid PNG, JPEG, or WebP",
    );
  });

  test("rejects images over the bounded upload size", () => {
    const bytes = new Uint8Array(MAX_TASK_SOURCE_IMAGE_BYTES + 1);
    bytes.set(png);
    try {
      validateTaskSourceImage(bytes, "image/png");
      throw new Error("expected validation failure");
    } catch (error) {
      expect(error).toBeInstanceOf(PublicError);
      expect((error as PublicError).status).toBe(413);
    }
  });

  test("reads a multipart image field and validates its contents", async () => {
    const form = new FormData();
    form.set("image", new File([png], "worksite.png", { type: "image/png" }));
    const uploaded = await readTaskSourceImageUpload(
      new Request("http://localhost/upload", { method: "POST", body: form }),
    );
    expect(uploaded.contentType).toBe("image/png");
    expect(uploaded.fileName).toBe("worksite.png");
    expect(uploaded.bytes).toEqual(png);
  });

  test("creates immutable, task-scoped source object keys", () => {
    expect(taskSourceImageObjectKey("task_123", "webp", "unique-id")).toBe(
      "task-task_123-source-unique-id.webp",
    );
  });
});
