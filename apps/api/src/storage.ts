import { constants } from "node:fs";
import { access, mkdir, stat, unlink } from "node:fs/promises";
import { basename, resolve } from "node:path";

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";

import { env } from "./env";

export const storageDir = resolve(env.STORAGE_DIR);
const bucket = env.S3_BUCKET;
let s3: S3Client | null = null;

function safeObjectName(name: string) {
  if (name !== basename(name) || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,254}$/.test(name))
    throw new Error("Invalid storage object name.");
  return name;
}

function client() {
  if (!s3)
    s3 = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      forcePathStyle: Boolean(env.S3_ENDPOINT),
      credentials:
        env.S3_ACCESS_KEY && env.S3_SECRET_KEY
          ? { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY }
          : undefined,
    });
  return s3;
}

export async function putStoredFile(name: string, bytes: Uint8Array, contentType = "image/png") {
  const objectName = safeObjectName(name);
  if (bucket) {
    await client().send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: objectName,
        Body: bytes,
        ContentType: contentType,
      }),
    );
    return;
  }
  await mkdir(storageDir, { recursive: true });
  await Bun.write(resolve(storageDir, objectName), bytes);
}

export async function getStoredFile(name: string) {
  const objectName = safeObjectName(name);
  if (bucket) {
    try {
      const result = await client().send(new GetObjectCommand({ Bucket: bucket, Key: objectName }));
      const bytes = await result.Body?.transformToByteArray();
      if (!bytes) return null;
      return {
        bytes,
        etag: result.ETag,
        contentType: result.ContentType ?? "application/octet-stream",
        size: result.ContentLength ?? bytes.byteLength,
      };
    } catch (error) {
      if ((error as { name?: string }).name === "NoSuchKey") return null;
      throw error;
    }
  }
  const path = resolve(storageDir, objectName);
  const file = Bun.file(path);
  if (!(await file.exists())) return null;
  const metadata = await stat(path);
  return {
    bytes: new Uint8Array(await file.arrayBuffer()),
    etag: `W/"${file.size}-${Math.floor(metadata.mtimeMs)}-${objectName}"`,
    contentType: file.type || "application/octet-stream",
    size: file.size,
  };
}

export async function deleteStoredFile(name: string) {
  const objectName = safeObjectName(name);
  if (bucket) {
    await client().send(new DeleteObjectCommand({ Bucket: bucket, Key: objectName }));
    return;
  }
  try {
    await unlink(resolve(storageDir, objectName));
  } catch (error) {
    if ((error as { code?: string }).code !== "ENOENT") throw error;
  }
}

export async function storageReady() {
  try {
    if (bucket) {
      await client().send(new HeadBucketCommand({ Bucket: bucket }));
      return true;
    }
    await mkdir(storageDir, { recursive: true });
    await access(storageDir, constants.R_OK | constants.W_OK);
    return true;
  } catch {
    return false;
  }
}
