ALTER TABLE "AiSuggestion"
  ADD COLUMN "decidedById" TEXT,
  ADD COLUMN "decidedAt" TIMESTAMP(3);

ALTER TABLE "AiSuggestion"
  ADD CONSTRAINT "AiSuggestion_decidedById_fkey"
  FOREIGN KEY ("decidedById") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "AiSuggestion_decidedById_idx" ON "AiSuggestion"("decidedById");

INSERT INTO "Team" ("id", "name", "createdAt", "updatedAt")
SELECT
  'starter-team-' || "id",
  CASE WHEN BTRIM("name") = '' THEN 'My Team' ELSE BTRIM("name") || '’s Team' END,
  NOW(),
  NOW()
FROM "User"
ON CONFLICT ("id") DO UPDATE SET "name" = EXCLUDED."name", "updatedAt" = NOW();

INSERT INTO "TeamMember" ("id", "teamId", "userId", "role", "createdAt")
SELECT
  'starter-member-' || "id",
  'starter-team-' || "id",
  "id",
  'owner',
  NOW()
FROM "User"
ON CONFLICT ("teamId", "userId") DO UPDATE SET "role" = 'owner';
