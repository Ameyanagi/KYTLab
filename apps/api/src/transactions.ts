import { Prisma } from "@prisma/client";

import { prisma } from "./prisma";

export async function serializable<T>(
  work: (tx: Prisma.TransactionClient) => Promise<T>,
  attempts = 8,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await prisma.$transaction(work, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      });
    } catch (error) {
      if (
        !(error instanceof Prisma.PrismaClientKnownRequestError) ||
        error.code !== "P2034" ||
        attempt >= attempts
      )
        throw error;
      await Bun.sleep(Math.min(100, attempt * 8 + Math.random() * 12));
    }
  }
}
