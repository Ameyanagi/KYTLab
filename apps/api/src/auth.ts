import { betterAuth, type BetterAuthOptions } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";

import { env } from "./env";
import { prisma } from "./prisma";

type StarterTeam = { id: string; name: string };
type StarterTeamUser = { id: string; name: string };
type StarterTeamSession = { userId: string };

type UserFindUniqueInput = {
  where: { id: string };
  select: { id: true; name: true };
};

type TeamUpsertInput = {
  where: { id: string };
  update: { name: string };
  create: { id: string; name: string };
  select: { id: true; name: true };
};

type TeamMemberUpsertInput = {
  where: { teamId_userId: { teamId: string; userId: string } };
  update: { role: "owner" };
  create: { teamId: string; userId: string; role: "owner" };
};

export interface StarterTeamTransaction {
  user: {
    findUnique(input: UserFindUniqueInput): Promise<StarterTeamUser | null>;
  };
  team: {
    upsert(input: TeamUpsertInput): Promise<StarterTeam>;
  };
  teamMember: {
    upsert(input: TeamMemberUpsertInput): Promise<unknown>;
  };
}

export interface StarterTeamDatabase {
  $transaction<Result>(
    operation: (transaction: StarterTeamTransaction) => Promise<Result>,
  ): Promise<Result>;
}

export function starterTeamId(userId: string): string {
  return `starter-team-${userId}`;
}

export function starterTeamName(userName: string): string {
  const name = userName.trim();
  return name ? `${name}’s Team` : "My Team";
}

export async function ensureStarterTeam(
  database: StarterTeamDatabase,
  user: StarterTeamUser,
): Promise<StarterTeam> {
  const teamId = starterTeamId(user.id);
  const name = starterTeamName(user.name);

  return database.$transaction(async (transaction) => {
    const team = await transaction.team.upsert({
      where: { id: teamId },
      update: { name },
      create: { id: teamId, name },
      select: { id: true, name: true },
    });
    await transaction.teamMember.upsert({
      where: { teamId_userId: { teamId, userId: user.id } },
      update: { role: "owner" },
      create: { teamId, userId: user.id, role: "owner" },
    });
    return team;
  });
}

export async function ensureStarterTeamForUserId(
  database: StarterTeamDatabase,
  userId: string,
): Promise<StarterTeam> {
  return database.$transaction(async (transaction) => {
    const user = await transaction.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true },
    });
    if (!user) throw new Error("Cannot provision a starter team for a missing user.");

    const teamId = starterTeamId(user.id);
    const name = starterTeamName(user.name);
    const team = await transaction.team.upsert({
      where: { id: teamId },
      update: { name },
      create: { id: teamId, name },
      select: { id: true, name: true },
    });
    await transaction.teamMember.upsert({
      where: { teamId_userId: { teamId, userId: user.id } },
      update: { role: "owner" },
      create: { teamId, userId: user.id, role: "owner" },
    });
    return team;
  });
}

export function createStarterTeamDatabaseHooks(
  database: StarterTeamDatabase,
  reportError: (error: unknown) => void = (error) =>
    console.error("Starter team provisioning failed.", error),
) {
  const provision = async (operation: () => Promise<StarterTeam>) => {
    try {
      await operation();
    } catch (error) {
      reportError(error);
    }
  };

  return {
    user: {
      create: {
        after: (user: StarterTeamUser) => provision(() => ensureStarterTeam(database, user)),
      },
    },
    session: {
      create: {
        after: (session: StarterTeamSession) =>
          provision(() => ensureStarterTeamForUserId(database, session.userId)),
      },
    },
  } satisfies NonNullable<BetterAuthOptions["databaseHooks"]>;
}

const starterTeamDatabase: StarterTeamDatabase = {
  $transaction: (operation) => prisma.$transaction((transaction) => operation(transaction)),
};

export const repairStarterTeamForUserId = (userId: string) =>
  ensureStarterTeamForUserId(starterTeamDatabase, userId);

export const starterTeamDatabaseHooks = createStarterTeamDatabaseHooks(starterTeamDatabase);

export const authOptions = {
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: env.WEB_ORIGIN,
  emailAndPassword: { enabled: true, minPasswordLength: 8 },
  databaseHooks: starterTeamDatabaseHooks,
  session: {
    expiresIn: 60 * 60 * 24 * 14,
    updateAge: 60 * 60 * 24,
    cookieCache: { enabled: true, maxAge: 60 * 5 },
  },
  advanced: {
    cookiePrefix: "kytlab",
    useSecureCookies: env.NODE_ENV === "production",
  },
} satisfies BetterAuthOptions;

export const auth = betterAuth(authOptions);
