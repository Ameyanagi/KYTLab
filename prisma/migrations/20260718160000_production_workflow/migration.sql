-- Persistent preparation, separated annotations/key hazards, durable AI work, and
-- database-enforced same-session references.
ALTER TABLE "Task" ADD COLUMN "imageVersion" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Task" ADD COLUMN "shareToken" TEXT;
UPDATE "Task" SET "shareToken" = 'legacy_' || "id" WHERE "shareToken" IS NULL;
ALTER TABLE "Task" ALTER COLUMN "shareToken" SET NOT NULL;
CREATE UNIQUE INDEX "Task_shareToken_key" ON "Task"("shareToken");

ALTER TABLE "KytSession" DROP CONSTRAINT IF EXISTS "KytSession_round_check";
ALTER TABLE "KytSession" ALTER COLUMN "currentRound" SET DEFAULT 0;
ALTER TABLE "KytSession" ADD COLUMN "imageConfirmedAt" TIMESTAMP(3);
ALTER TABLE "KytSession" ADD COLUMN "startedAt" TIMESTAMP(3);
ALTER TABLE "KytSession" ADD CONSTRAINT "KytSession_round_check" CHECK ("currentRound" BETWEEN 0 AND 4);

ALTER TABLE "ImageJob" ADD COLUMN "prompt" TEXT NOT NULL DEFAULT '';
ALTER TABLE "ImageJob" ADD COLUMN "imageKey" TEXT NOT NULL DEFAULT '';
ALTER TABLE "ImageJob" ADD COLUMN "imageVersion" INTEGER NOT NULL DEFAULT 1;
UPDATE "ImageJob" j SET
  "prompt" = t."imagePrompt",
  "imageKey" = 'task-' || j."taskId" || '-v1.png'
FROM "Task" t WHERE t."id" = j."taskId";
ALTER TABLE "ImageJob" ALTER COLUMN "prompt" DROP DEFAULT;
ALTER TABLE "ImageJob" ALTER COLUMN "imageKey" DROP DEFAULT;
CREATE UNIQUE INDEX "ImageJob_active_task_key" ON "ImageJob"("taskId") WHERE "status" IN ('queued', 'running');

CREATE TABLE "ParticipantHealthCheck" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "fitForWork" BOOLEAN NOT NULL,
  "ready" BOOLEAN NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "recordedById" TEXT NOT NULL,
  "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ParticipantHealthCheck_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ParticipantHealthCheck_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "KytSession"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ParticipantHealthCheck_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "ParticipantHealthCheck_recordedById_fkey" FOREIGN KEY ("recordedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "ParticipantHealthCheck_sessionId_userId_key" ON "ParticipantHealthCheck"("sessionId", "userId");
CREATE INDEX "ParticipantHealthCheck_sessionId_idx" ON "ParticipantHealthCheck"("sessionId");

CREATE TABLE "Annotation" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "round" INTEGER NOT NULL DEFAULT 1,
  "xRatio" DOUBLE PRECISION NOT NULL,
  "yRatio" DOUBLE PRECISION NOT NULL,
  "label" TEXT NOT NULL DEFAULT '',
  "authorId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Annotation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Annotation_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "KytSession"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Annotation_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Annotation_ratio_check" CHECK ("xRatio" BETWEEN 0 AND 1 AND "yRatio" BETWEEN 0 AND 1),
  CONSTRAINT "Annotation_round_check" CHECK ("round" BETWEEN 1 AND 4)
);
CREATE UNIQUE INDEX "Annotation_id_sessionId_key" ON "Annotation"("id", "sessionId");
CREATE INDEX "Annotation_sessionId_round_createdAt_idx" ON "Annotation"("sessionId", "round", "createdAt");

ALTER TABLE "Hazard" ADD COLUMN "annotationId" TEXT;
ALTER TABLE "Hazard" ADD COLUMN "hazardFactor" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Hazard" ADD COLUMN "accidentType" TEXT NOT NULL DEFAULT '';
INSERT INTO "Annotation" ("id", "sessionId", "round", "xRatio", "yRatio", "authorId", "createdAt", "updatedAt")
SELECT 'ann_' || "id", "sessionId", 1, "xRatio", "yRatio", "authorId", "createdAt", "updatedAt"
FROM "Hazard" WHERE "xRatio" IS NOT NULL AND "yRatio" IS NOT NULL;
UPDATE "Hazard" SET "annotationId" = 'ann_' || "id" WHERE "xRatio" IS NOT NULL AND "yRatio" IS NOT NULL;
UPDATE "Hazard" SET "accidentType" = "incidentType" WHERE "accidentType" = '';
ALTER TABLE "Hazard" DROP CONSTRAINT IF EXISTS "Hazard_x_ratio_check";
ALTER TABLE "Hazard" DROP CONSTRAINT IF EXISTS "Hazard_y_ratio_check";
ALTER TABLE "Hazard" DROP COLUMN "xRatio";
ALTER TABLE "Hazard" DROP COLUMN "yRatio";
CREATE UNIQUE INDEX "Hazard_id_sessionId_key" ON "Hazard"("id", "sessionId");
CREATE INDEX "Hazard_annotationId_idx" ON "Hazard"("annotationId");
ALTER TABLE "Hazard" ADD CONSTRAINT "Hazard_annotationId_sessionId_fkey" FOREIGN KEY ("annotationId", "sessionId") REFERENCES "Annotation"("id", "sessionId") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "HazardPoint" (
  "id" TEXT NOT NULL,
  "sessionId" TEXT NOT NULL,
  "hazardId" TEXT NOT NULL,
  "severity" INTEGER,
  "likelihood" INTEGER,
  "createdById" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "HazardPoint_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "HazardPoint_risk_check" CHECK (("severity" IS NULL OR "severity" BETWEEN 1 AND 3) AND ("likelihood" IS NULL OR "likelihood" BETWEEN 1 AND 3)),
  CONSTRAINT "HazardPoint_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "KytSession"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "HazardPoint_hazardId_sessionId_fkey" FOREIGN KEY ("hazardId", "sessionId") REFERENCES "Hazard"("id", "sessionId") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "HazardPoint_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "HazardPoint" ("id", "sessionId", "hazardId", "severity", "likelihood", "createdById", "createdAt", "updatedAt")
SELECT 'hp_' || h."id", h."sessionId", h."id", h."severity", h."likelihood",
  COALESCE((SELECT p."userId" FROM "Participant" p WHERE p."sessionId" = h."sessionId" AND p."role" = 'facilitator' LIMIT 1), h."authorId"),
  h."createdAt", h."updatedAt"
FROM "Hazard" h WHERE h."isKey" = true;
CREATE UNIQUE INDEX "HazardPoint_hazardId_key" ON "HazardPoint"("hazardId");
CREATE UNIQUE INDEX "HazardPoint_hazardId_sessionId_key" ON "HazardPoint"("hazardId", "sessionId");
CREATE INDEX "HazardPoint_sessionId_idx" ON "HazardPoint"("sessionId");

ALTER TABLE "Vote" DROP CONSTRAINT "Vote_hazardId_fkey";
ALTER TABLE "Vote" ADD CONSTRAINT "Vote_hazardId_sessionId_fkey" FOREIGN KEY ("hazardId", "sessionId") REFERENCES "Hazard"("id", "sessionId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Vote" ADD CONSTRAINT "Vote_voterId_fkey" FOREIGN KEY ("voterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE UNIQUE INDEX "Measure_id_sessionId_key" ON "Measure"("id", "sessionId");
ALTER TABLE "Measure" DROP CONSTRAINT "Measure_hazardId_fkey";
ALTER TABLE "Measure" ADD CONSTRAINT "Measure_hazardId_sessionId_fkey" FOREIGN KEY ("hazardId", "sessionId") REFERENCES "Hazard"("id", "sessionId") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ActionGoal" ADD COLUMN "authorId" TEXT;
UPDATE "ActionGoal" g SET "authorId" = (
  SELECT p."userId" FROM "Participant" p WHERE p."sessionId" = g."sessionId" ORDER BY (p."role" = 'facilitator') DESC, p."createdAt" ASC LIMIT 1
);
ALTER TABLE "ActionGoal" ALTER COLUMN "authorId" SET NOT NULL;
ALTER TABLE "ActionGoal" ADD CONSTRAINT "ActionGoal_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ActionGoal" DROP CONSTRAINT "ActionGoal_measureId_fkey";
ALTER TABLE "ActionGoal" ADD CONSTRAINT "ActionGoal_measureId_sessionId_fkey" FOREIGN KEY ("measureId", "sessionId") REFERENCES "Measure"("id", "sessionId") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "AiJob" (
  "id" TEXT NOT NULL,
  "suggestionId" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'queued',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "runAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "error" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "AiJob_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AiJob_suggestionId_fkey" FOREIGN KEY ("suggestionId") REFERENCES "AiSuggestion"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "AiJob_suggestionId_key" ON "AiJob"("suggestionId");
CREATE INDEX "AiJob_status_runAt_idx" ON "AiJob"("status", "runAt");
