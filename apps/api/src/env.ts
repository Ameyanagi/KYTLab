import { z } from "zod";

const optionalString = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().trim().min(1).optional(),
);

const optionalUrl = z.preprocess(
  (value) => (typeof value === "string" && value.trim() === "" ? undefined : value),
  z.string().url().optional(),
);

const booleanString = z.preprocess((value) => {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return value;
  if (value.toLowerCase() === "true") return true;
  if (value.toLowerCase() === "false") return false;
  return value;
}, z.boolean());

const environmentSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    API_HOST: z.string().trim().min(1).default("0.0.0.0"),
    API_PORT: z.coerce.number().int().min(1).max(65_535).default(3001),
    DATABASE_URL: z
      .string()
      .url()
      .refine(
        (value) => value.startsWith("postgresql://") || value.startsWith("postgres://"),
        "must be a PostgreSQL connection URL",
      ),
    REDIS_URL: z
      .string()
      .url()
      .refine(
        (value) => value.startsWith("redis://") || value.startsWith("rediss://"),
        "must be a Redis connection URL",
      ),
    WEB_ORIGIN: z
      .string()
      .trim()
      .min(1)
      .transform((value, context) => {
        const origins = [
          ...new Set(
            value
              .split(",")
              .map((origin) => origin.trim())
              .filter(Boolean),
          ),
        ];
        for (const origin of origins) {
          try {
            const url = new URL(origin);
            if (url.origin !== origin || !["http:", "https:"].includes(url.protocol))
              throw new Error();
          } catch {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              message: `invalid trusted origin: ${origin}`,
            });
          }
        }
        return origins;
      })
      .refine((origins) => origins.length > 0, "must include at least one trusted origin"),
    BETTER_AUTH_SECRET: z.string().min(32, "must contain at least 32 characters"),
    BETTER_AUTH_URL: z.string().url(),
    STORAGE_DIR: z.string().trim().min(1).default("./storage"),
    S3_BUCKET: optionalString,
    S3_ENDPOINT: optionalUrl,
    S3_REGION: z.string().trim().min(1).default("us-east-1"),
    S3_ACCESS_KEY: optionalString,
    S3_SECRET_KEY: optionalString,
    OPENAI_PROVIDER: z.literal("openai").default("openai"),
    OPENAI_API_KEY: optionalString,
    OPENAI_TEXT_MODEL: z.string().trim().min(1).default("gpt-5.6-luna"),
    OPENAI_IMAGE_MODEL: z.string().trim().min(1).default("gpt-image-2"),
    OPENAI_IMAGE_SIZE: z.enum(["1024x1024", "1536x1024", "1024x1536"]).default("1536x1024"),
    OPENAI_STORE_RESPONSES: booleanString.default(false),
    OPENAI_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(600_000).default(240_000),
  })
  .superRefine((value, context) => {
    const hasAccessKey = Boolean(value.S3_ACCESS_KEY);
    const hasSecretKey = Boolean(value.S3_SECRET_KEY);
    if (hasAccessKey !== hasSecretKey) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: hasAccessKey ? ["S3_SECRET_KEY"] : ["S3_ACCESS_KEY"],
        message: "S3 access key and secret key must be configured together",
      });
    }
    if (value.S3_ENDPOINT && !value.S3_BUCKET) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["S3_BUCKET"],
        message: "is required when S3_ENDPOINT is set",
      });
    }
  });

export type Environment = z.infer<typeof environmentSchema>;

export function parseEnvironment(source: Record<string, string | undefined>): Environment {
  const parsed = environmentSchema.safeParse(source);
  if (parsed.success) return parsed.data;
  const summary = parsed.error.issues
    .map((issue) => `${issue.path.join(".") || "environment"}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid KYTLab environment configuration: ${summary}`);
}

export const env = parseEnvironment(process.env);
