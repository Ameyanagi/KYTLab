import { PublicError } from "./http";

export const MAX_TASK_SOURCE_IMAGE_BYTES = 10 * 1024 * 1024;
const MULTIPART_OVERHEAD_ALLOWANCE = 256 * 1024;

export type TaskSourceImage = {
  bytes: Uint8Array;
  contentType: "image/png" | "image/jpeg" | "image/webp";
  extension: "png" | "jpg" | "webp";
  fileName: string;
};

const normalizeMime = (value: string) => {
  const mime = value.split(";", 1)[0]?.trim().toLowerCase();
  return mime === "image/jpg" ? "image/jpeg" : mime;
};

export function detectTaskSourceImage(bytes: Uint8Array) {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  )
    return { contentType: "image/png", extension: "png" } as const;
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    return { contentType: "image/jpeg", extension: "jpg" } as const;
  if (
    bytes.length >= 12 &&
    String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP"
  )
    return { contentType: "image/webp", extension: "webp" } as const;
  return null;
}

export function validateTaskSourceImage(
  bytes: Uint8Array,
  declaredContentType: string,
  originalFileName?: string,
): TaskSourceImage {
  if (bytes.byteLength === 0) throw new PublicError(400, "Choose a non-empty image file.");
  if (bytes.byteLength > MAX_TASK_SOURCE_IMAGE_BYTES)
    throw new PublicError(413, "The reference image must be 10 MB or smaller.");
  const detected = detectTaskSourceImage(bytes);
  if (!detected) throw new PublicError(400, "Upload a valid PNG, JPEG, or WebP reference image.");
  if (normalizeMime(declaredContentType) !== detected.contentType)
    throw new PublicError(400, "The image file type does not match its contents.");
  const rawFileName = originalFileName?.split(/[\\/]/).pop();
  const fileName = rawFileName
    ? [...rawFileName]
        .filter((character) => {
          const code = character.charCodeAt(0);
          return code > 31 && code !== 127;
        })
        .join("")
        .trim()
        .slice(0, 255)
    : undefined;
  return { bytes, ...detected, fileName: fileName || `reference.${detected.extension}` };
}

export async function readTaskSourceImageUpload(request: Request): Promise<TaskSourceImage> {
  const requestContentType = request.headers.get("content-type") ?? "";
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  const multipart = normalizeMime(requestContentType) === "multipart/form-data";
  const maximumRequestBytes =
    MAX_TASK_SOURCE_IMAGE_BYTES + (multipart ? MULTIPART_OVERHEAD_ALLOWANCE : 0);
  if (Number.isFinite(declaredLength) && declaredLength > maximumRequestBytes)
    throw new PublicError(413, "The reference image must be 10 MB or smaller.");

  if (multipart) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new PublicError(400, "Upload the reference image as multipart form data.");
    }
    const value = form.get("image");
    if (!(value instanceof Blob))
      throw new PublicError(400, "Add the reference image in the image form field.");
    return validateTaskSourceImage(
      new Uint8Array(await value.arrayBuffer()),
      value.type,
      value instanceof File ? value.name : undefined,
    );
  }

  return validateTaskSourceImage(
    new Uint8Array(await request.arrayBuffer()),
    requestContentType,
    request.headers.get("x-file-name") ?? undefined,
  );
}

export function taskSourceImageObjectKey(
  taskId: string,
  extension: TaskSourceImage["extension"],
  uniqueId: string = crypto.randomUUID(),
) {
  if (!/^[a-zA-Z0-9_-]+$/.test(taskId) || !/^[a-zA-Z0-9-]+$/.test(uniqueId))
    throw new Error("Invalid task source image identifier.");
  return `task-${taskId}-source-${uniqueId}.${extension}`;
}
