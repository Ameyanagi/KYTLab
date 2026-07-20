import { describe, expect, test } from "bun:test";

import type { Prisma } from "@prisma/client";

Object.assign(process.env, {
  DATABASE_URL: "postgresql://kytlab:secret@localhost:5432/kytlab",
  REDIS_URL: "redis://localhost:6379",
  WEB_ORIGIN: "https://kyt.example.com",
  BETTER_AUTH_SECRET: "a-development-secret-that-is-long-enough",
  BETTER_AUTH_URL: "https://api.kyt.example.com",
});

const { lockedSessionAccess } = await import("./access");

function transaction(
  session: {
    status: string;
    currentRound: number;
    workflowVersion: number;
  } | null,
  role: string | null = "member",
) {
  const row = session
    ? {
        id: "session-1",
        teamId: "team-1",
        mode: "standard",
        teamCallCompletedAt: null,
        teamCallRevision: 0,
        updatedAt: new Date("2026-07-19T08:00:00.000Z"),
        ...session,
      }
    : null;
  return {
    async $queryRaw() {
      return row ? [row] : [];
    },
    participant: {
      async findUnique() {
        return role ? { role } : null;
      },
    },
  } as unknown as Prisma.TransactionClient;
}

describe("locked session mutation access", () => {
  test("rejects a write after completion while holding the session lock", async () => {
    await expect(
      lockedSessionAccess(
        transaction({ status: "completed", currentRound: 3, workflowVersion: 2 }),
        "session-1",
        "user-1",
        "write",
      ),
    ).rejects.toThrow("complete and read-only");
  });

  test("requires the exact version 2 stage", async () => {
    await expect(
      lockedSessionAccess(
        transaction({ status: "active", currentRound: 4, workflowVersion: 2 }),
        "session-1",
        "user-1",
        "write",
        { v2Rounds: [3], stageMessage: "Return to practical actions." },
      ),
    ).rejects.toThrow("Return to practical actions");
  });

  test("preserves legacy editing and rechecks facilitator role", async () => {
    await expect(
      lockedSessionAccess(
        transaction({ status: "active", currentRound: 4, workflowVersion: 1 }),
        "session-1",
        "user-1",
        "write",
        { v2Rounds: [1] },
      ),
    ).resolves.toMatchObject({ role: "member" });

    await expect(
      lockedSessionAccess(
        transaction({ status: "active", currentRound: 2, workflowVersion: 2 }, "member"),
        "session-1",
        "user-1",
        "facilitate",
      ),
    ).rejects.toThrow("Only the facilitator");
  });
});
