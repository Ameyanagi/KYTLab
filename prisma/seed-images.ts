import { PrismaClient } from "@prisma/client";

import { env } from "../apps/api/src/env";
import { generateWorksiteIllustration } from "../apps/api/src/openai";
import { putStoredFile } from "../apps/api/src/storage";
import { buildImagePrompt } from "../packages/shared/src/imagePrompt";

const prisma = new PrismaClient();
const delay = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function generateWithRetry(scenario: Parameters<typeof generateWorksiteIllustration>[0]) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await generateWorksiteIllustration(scenario);
    } catch (error) {
      lastError = error;
      const status = (error as { status?: number }).status;
      if (attempt === 3 || (status && status !== 429 && status < 500)) break;
      await delay(2 ** (attempt - 1) * 5_000);
    }
  }
  throw lastError;
}

try {
  if (!env.OPENAI_API_KEY)
    throw new Error("OPENAI_API_KEY is required to seed curated scenario images.");
  const scenarios = await prisma.scenario.findMany({ orderBy: { id: "asc" } });
  for (const scenario of scenarios) {
    if (scenario.imageUrl) {
      console.log(`skip ${scenario.id}: image already exists`);
      continue;
    }
    console.log(`generate ${scenario.id}`);
    const generated = await generateWithRetry(scenario);
    const name = `scenario-${scenario.id}.png`;
    await putStoredFile(name, generated.bytes, "image/png");
    await prisma.scenario.update({
      where: { id: scenario.id },
      data: { imageUrl: `/api/files/${name}`, imagePrompt: buildImagePrompt(scenario) },
    });
  }
} finally {
  await prisma.$disconnect();
}
