import { describe, expect, test } from "bun:test";

Object.assign(process.env, {
  DATABASE_URL: "postgresql://kytlab:secret@localhost:5432/kytlab",
  REDIS_URL: "redis://localhost:6379",
  WEB_ORIGIN: "https://kyt.example.com",
  BETTER_AUTH_SECRET: "a-development-secret-that-is-long-enough",
  BETTER_AUTH_URL: "https://api.kyt.example.com",
});

const {
  authOptions,
  createStarterTeamDatabaseHooks,
  ensureStarterTeam,
  ensureStarterTeamForUserId,
  starterTeamDatabaseHooks,
  starterTeamId,
  starterTeamName,
} = await import("./auth");
type StarterTeamDatabase = import("./auth").StarterTeamDatabase;

type StoredTeam = { id: string; name: string };
type StoredMembership = { teamId: string; userId: string; role: string };

function createDatabase() {
  const teams = new Map<string, StoredTeam>();
  const memberships = new Map<string, StoredMembership>();
  const users = new Map<string, { id: string; name: string }>();
  let failuresRemaining = 0;
  const database: StarterTeamDatabase = {
    async $transaction(operation) {
      if (failuresRemaining > 0) {
        failuresRemaining -= 1;
        throw new Error("temporary provisioning failure");
      }
      return operation({
        user: {
          async findUnique(input) {
            return users.get(input.where.id) ?? null;
          },
        },
        team: {
          async upsert(input) {
            const existing = teams.get(input.where.id);
            const team = existing ? { ...existing, ...input.update } : { ...input.create };
            teams.set(team.id, team);
            return team;
          },
        },
        teamMember: {
          async upsert(input) {
            const { teamId, userId } = input.where.teamId_userId;
            const key = `${teamId}:${userId}`;
            const existing = memberships.get(key);
            const membership = existing ? { ...existing, ...input.update } : { ...input.create };
            memberships.set(key, membership);
            return membership;
          },
        },
      });
    },
  };
  return {
    database,
    failTransactions(count: number) {
      failuresRemaining = count;
    },
    memberships,
    teams,
    users,
  };
}

describe("starter team creation", () => {
  test("builds a team name from the trimmed user name", () => {
    expect(starterTeamName("  Ryuichi  ")).toBe("Ryuichi’s Team");
    expect(starterTeamName("   ")).toBe("My Team");
  });

  test("creates the user as the starter team's owner and first member", async () => {
    const { database, memberships, teams } = createDatabase();

    const team = await ensureStarterTeam(database, { id: "user-1", name: "Ryuichi" });

    expect(team).toEqual({ id: starterTeamId("user-1"), name: "Ryuichi’s Team" });
    expect([...teams.values()]).toEqual([team]);
    expect([...memberships.values()]).toEqual([
      { teamId: team.id, userId: "user-1", role: "owner" },
    ]);
  });

  test("repairs and returns the same deterministic team on retries", async () => {
    const { database, memberships, teams } = createDatabase();
    const user = { id: "user-1", name: "Ryuichi" };

    const first = await ensureStarterTeam(database, user);
    memberships.set(`${first.id}:${user.id}`, {
      teamId: first.id,
      userId: user.id,
      role: "member",
    });
    const retried = await ensureStarterTeam(database, user);

    expect(retried).toEqual(first);
    expect(teams.size).toBe(1);
    expect(memberships.size).toBe(1);
    expect(memberships.get(`${first.id}:${user.id}`)?.role).toBe("owner");
  });

  test("repairs missing provisioning after a later sign-in creates a session", async () => {
    const { database, failTransactions, memberships, teams, users } = createDatabase();
    users.set("user-1", { id: "user-1", name: "Ryuichi" });
    failTransactions(2);
    const reported: unknown[] = [];
    const hooks = createStarterTeamDatabaseHooks(database, (error) => reported.push(error));

    await hooks.user.create.after({ id: "user-1", name: "Ryuichi" });
    expect(reported).toHaveLength(1);
    expect(teams.size).toBe(0);

    await hooks.session.create.after({ userId: "user-1" });
    expect(reported).toHaveLength(2);
    expect(teams.size).toBe(0);

    await hooks.session.create.after({ userId: "user-1" });
    expect([...teams.values()]).toEqual([{ id: starterTeamId("user-1"), name: "Ryuichi’s Team" }]);
    expect([...memberships.values()]).toEqual([
      { teamId: starterTeamId("user-1"), userId: "user-1", role: "owner" },
    ]);
  });

  test("looks up the persisted user when repairing provisioning", async () => {
    const { database, users } = createDatabase();
    users.set("user-1", { id: "user-1", name: "  Ryuichi  " });

    await expect(ensureStarterTeamForUserId(database, "user-1")).resolves.toEqual({
      id: starterTeamId("user-1"),
      name: "Ryuichi’s Team",
    });
    await expect(ensureStarterTeamForUserId(database, "missing-user")).rejects.toThrow(
      "missing user",
    );
  });

  test("wires best-effort provisioning to user and session creation", async () => {
    const { database, teams, users } = createDatabase();
    users.set("new-user", { id: "new-user", name: "New User" });
    const hooks = createStarterTeamDatabaseHooks(database);

    expect(authOptions.databaseHooks).toBe(starterTeamDatabaseHooks);
    expect(hooks.user.create.after).toBeFunction();
    expect("update" in hooks.user).toBe(false);
    expect(hooks.session.create.after).toBeFunction();
    expect("before" in hooks.session.create).toBe(false);
    expect(authOptions.emailAndPassword).toEqual({ enabled: true, minPasswordLength: 8 });

    await hooks.user.create.after({ id: "new-user", name: "New User" });
    await hooks.session.create.after({ userId: "new-user" });
    expect([...teams.values()]).toEqual([
      { id: starterTeamId("new-user"), name: "New User’s Team" },
    ]);
  });
});
