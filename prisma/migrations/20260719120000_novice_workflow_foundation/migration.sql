-- Existing sessions stay on the legacy standard workflow. New sessions use version 2.
ALTER TABLE "KytSession"
  ADD COLUMN "mode" TEXT NOT NULL DEFAULT 'standard',
  ADD COLUMN "workflowVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "teamCallCompletedAt" TIMESTAMP(3);
ALTER TABLE "KytSession" ALTER COLUMN "workflowVersion" SET DEFAULT 2;

ALTER TABLE "Hazard"
  ADD COLUMN "cause" TEXT,
  ADD COLUMN "phenomenon" TEXT;

ALTER TABLE "Measure"
  ADD COLUMN "timing" TEXT,
  ADD COLUMN "verification" TEXT;

ALTER TABLE "KytSession"
  ADD CONSTRAINT "KytSession_mode_check" CHECK ("mode" IN ('standard', 'daily')),
  ADD CONSTRAINT "KytSession_workflow_version_check" CHECK ("workflowVersion" IN (1, 2));

ALTER TABLE "Hazard"
  ADD CONSTRAINT "Hazard_cause_nonempty" CHECK ("cause" IS NULL OR length(btrim("cause")) > 0),
  ADD CONSTRAINT "Hazard_phenomenon_nonempty" CHECK ("phenomenon" IS NULL OR length(btrim("phenomenon")) > 0);

ALTER TABLE "Measure"
  ADD CONSTRAINT "Measure_timing_nonempty" CHECK ("timing" IS NULL OR length(btrim("timing")) > 0),
  ADD CONSTRAINT "Measure_verification_nonempty" CHECK ("verification" IS NULL OR length(btrim("verification")) > 0);
