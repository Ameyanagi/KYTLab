ALTER TABLE "AiJob" ADD COLUMN "lockKey" TEXT NOT NULL DEFAULT '';
UPDATE "AiJob" SET "lockKey" = "suggestionId" WHERE "lockKey" = '';
ALTER TABLE "AiJob" ALTER COLUMN "lockKey" DROP DEFAULT;
CREATE INDEX "AiJob_lockKey_status_idx" ON "AiJob"("lockKey", "status");
CREATE UNIQUE INDEX "AiJob_active_lock_key" ON "AiJob"("lockKey") WHERE "status" IN ('queued', 'running');
