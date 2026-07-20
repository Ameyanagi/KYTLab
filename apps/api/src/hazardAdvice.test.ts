import { describe, expect, test } from "bun:test";

import { Elysia } from "elysia";

import {
  type AiAdviceRouteDependencies,
  buildHazardAdviceSnapshot,
  createAiAdviceRoutes,
  type HazardAdviceRecord,
  requireAiAdviceScope,
} from "./hazardAdvice";
import { PublicError } from "./http";

type EnqueueInput = Parameters<AiAdviceRouteDependencies["enqueueDanger"]>[0];

const savedDanger = (body = "Because the load blocks the route, a worker could be struck.") =>
  ({
    id: "danger-1",
    body,
    cause: "the load blocks the route",
    phenomenon: "a worker could be struck",
    updatedAt: new Date("2026-07-19T08:00:00.000Z"),
    hazardFactor: "blocked route",
    accidentType: "struck by object",
    incidentType: "collision",
    unsafeCondition: "the route is blocked",
    unsafeAction: "walking beside the moving load",
    annotation: {
      id: "marker-1",
      round: 1,
      xRatio: 0.42,
      yRatio: 0.61,
      label: "Blocked route",
      updatedAt: new Date("2026-07-19T08:01:00.000Z"),
    },
    session: {
      mode: "daily",
      workflowVersion: 2,
      task: {
        id: "scenario-1",
        title: "Moving a suspended load",
        situation: "A team is moving a suspended load through a shared work area.",
        background: "The route remains open to foot traffic.",
        location: "Assembly floor",
        people: "Crane operator and nearby workers",
        tools: "Overhead crane and lifting gear",
        notes: "Use the marked route as scene evidence.",
        imageUrl: "/api/files/task-scenario-1-v1.png",
        imageStatus: "ready",
        imageError: null,
        imageVersion: 1,
      },
    },
  }) satisfies HazardAdviceRecord;

function createRouteApp(overrides: Partial<AiAdviceRouteDependencies> = {}) {
  const dependencies: AiAdviceRouteDependencies = {
    requireUser: async () => ({ id: "user-1" }),
    sessionAccess: async () => ({ session: { mode: "standard", workflowVersion: 2 } }),
    rateLimit: async () => undefined,
    aiAvailable: true,
    getRoundSnapshot: async () => ({ round: 1, snapshot: { session: {} } }),
    findHazard: async () => savedDanger(),
    enqueueRound: async () => ({ id: "suggestion-round" }),
    enqueueDanger: async () => ({ id: "suggestion-danger" }),
    publish: async () => undefined,
    ...overrides,
  };
  return new Elysia()
    .onError(({ error, set }) => {
      if (error instanceof PublicError) {
        set.status = error.status;
        return { error: error.message };
      }
      set.status = 500;
      return { error: "Unexpected test error." };
    })
    .use(createAiAdviceRoutes(dependencies));
}

const post = (app: ReturnType<typeof createRouteApp>, path: string) =>
  app.handle(new Request(`http://localhost${path}`, { method: "POST" }));

const responseBody = (response: Response) =>
  response.json() as Promise<{ error?: string; status?: string; suggestionId?: string }>;

describe("per-danger AI advice policy", () => {
  test("accepts saved-danger advice in Daily version 2", () => {
    expect(() =>
      requireAiAdviceScope({ mode: "daily", workflowVersion: 2 }, "danger"),
    ).not.toThrow();
  });

  test("continues to reject round-wide advice in Daily version 2", () => {
    try {
      requireAiAdviceScope({ mode: "daily", workflowVersion: 2 }, "round");
      throw new Error("expected Daily round-wide advice to be rejected");
    } catch (error) {
      expect(error).toBeInstanceOf(PublicError);
      expect((error as PublicError).status).toBe(409);
      expect((error as Error).message).toContain("saved danger");
    }
  });
});

describe("saved-danger AI snapshot", () => {
  test("includes the requested danger fields and linked scene marker", () => {
    const snapshot = buildHazardAdviceSnapshot(savedDanger());

    expect(snapshot).toMatchObject({
      itemId: "danger-1",
      workflow: { mode: "daily", workflowVersion: 2 },
      hazard: {
        id: "danger-1",
        cause: "the load blocks the route",
        phenomenon: "a worker could be struck",
        updatedAt: "2026-07-19T08:00:00.000Z",
        body: "Because the load blocks the route, a worker could be struck.",
        incidentType: "struck by object",
        annotation: {
          id: "marker-1",
          xRatio: 0.42,
          yRatio: 0.61,
          label: "Blocked route",
          updatedAt: "2026-07-19T08:01:00.000Z",
        },
      },
      scenario: {
        id: "scenario-1",
        title: "Moving a suspended load",
        imageStatus: "ready",
      },
    });
  });

  test("does not include another danger body", () => {
    const requested = savedDanger();
    const otherDangerBody =
      "Because a second load is unstable, a different worker could be crushed.";
    const sessionDangers = [requested, savedDanger(otherDangerBody)];

    const snapshot = buildHazardAdviceSnapshot(sessionDangers[0]);
    const serialized = JSON.stringify(snapshot);

    expect(serialized).toContain(requested.body);
    expect(serialized).not.toContain(otherDangerBody);
    expect(Object.keys(snapshot)).toEqual(["itemId", "workflow", "scenario", "hazard"]);
  });
});

describe("per-danger AI advice API", () => {
  test("requires authentication", async () => {
    let accessChecked = false;
    const app = createRouteApp({
      requireUser: async () => {
        throw new PublicError(401, "Sign in to continue.");
      },
      sessionAccess: async () => {
        accessChecked = true;
        return { session: {} };
      },
    });

    const response = await post(app, "/api/sessions/session-1/ai/hazards/danger-1");

    expect(response.status).toBe(401);
    expect(await responseBody(response)).toEqual({ error: "Sign in to continue." });
    expect(accessChecked).toBe(false);
  });

  test("requires session ownership and write access", async () => {
    const accessCalls: Array<[string, string, string]> = [];
    const app = createRouteApp({
      sessionAccess: async (sessionId, userId, mode) => {
        accessCalls.push([sessionId, userId, mode]);
        throw new PublicError(403, "Join this training session before contributing.");
      },
    });

    const response = await post(app, "/api/sessions/session-1/ai/hazards/danger-1");

    expect(response.status).toBe(403);
    expect(accessCalls).toEqual([["session-1", "user-1", "write"]]);
    expect(await responseBody(response)).toEqual({
      error: "Join this training session before contributing.",
    });
  });

  test("rejects a session already marked complete by the initial write check", async () => {
    let hazardRead = false;
    const app = createRouteApp({
      sessionAccess: async () => {
        throw new PublicError(409, "This session is complete and read-only.");
      },
      findHazard: async () => {
        hazardRead = true;
        return savedDanger();
      },
    });

    const response = await post(app, "/api/sessions/session-1/ai/hazards/danger-1");

    expect(response.status).toBe(409);
    expect(hazardRead).toBe(false);
    expect(await responseBody(response)).toEqual({
      error: "This session is complete and read-only.",
    });
  });

  test("rejects enqueue when the fresh transactional guard sees concurrent completion", async () => {
    let suggestionCreated = false;
    const app = createRouteApp({
      enqueueDanger: async () => {
        const freshlyReadStatus = (): string => "completed";
        if (freshlyReadStatus() !== "active")
          throw new PublicError(409, "This session is complete and read-only.");
        suggestionCreated = true;
        return { id: "unreachable" };
      },
    });

    const response = await post(app, "/api/sessions/session-1/ai/hazards/danger-1");

    expect(response.status).toBe(409);
    expect(suggestionCreated).toBe(false);
    expect(await responseBody(response)).toEqual({
      error: "This session is complete and read-only.",
    });
  });

  test("filters the requested danger by both hazard and session IDs", async () => {
    const hazardQueries: Array<[string, string]> = [];
    let enqueued = false;
    const app = createRouteApp({
      findHazard: async (sessionId, hazardId) => {
        hazardQueries.push([sessionId, hazardId]);
        return null;
      },
      enqueueDanger: async () => {
        enqueued = true;
        return { id: "unreachable" };
      },
    });

    const response = await post(app, "/api/sessions/session-1/ai/hazards/other-danger");

    expect(response.status).toBe(404);
    expect(hazardQueries).toEqual([["session-1", "other-danger"]]);
    expect(enqueued).toBe(false);
    expect(await responseBody(response)).toEqual({
      error: "Saved danger not found in this training session.",
    });
  });

  test("allows per-danger advice in Daily mode while rejecting round-wide advice", async () => {
    const app = createRouteApp({
      sessionAccess: async () => ({ session: { mode: "daily", workflowVersion: 2 } }),
    });

    const dangerResponse = await post(app, "/api/sessions/session-1/ai/hazards/danger-1");
    const roundResponse = await post(app, "/api/sessions/session-1/ai/review");

    expect(dangerResponse.status).toBe(200);
    expect(await responseBody(dangerResponse)).toEqual({
      suggestionId: "suggestion-danger",
      status: "pending",
    });
    expect(roundResponse.status).toBe(409);
    expect((await responseBody(roundResponse)).error).toContain("saved danger");
  });

  test("does not pin saved-danger advice to V2 Round 1", async () => {
    let enqueueInput: EnqueueInput | undefined;
    const app = createRouteApp({
      enqueueDanger: async (input) => {
        enqueueInput = input;
        return { id: "suggestion-danger" };
      },
    });

    const response = await post(app, "/api/sessions/session-1/ai/hazards/danger-1");

    expect(response.status).toBe(200);
    expect(enqueueInput).toMatchObject({ round: 1, type: "hazard_review" });
    expect(enqueueInput).not.toHaveProperty("expectedV2Round");
  });
});
