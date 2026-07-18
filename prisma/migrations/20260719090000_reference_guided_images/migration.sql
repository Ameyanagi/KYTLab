ALTER TABLE "Task"
  ADD COLUMN "sourceImageKey" TEXT,
  ADD COLUMN "sourceImageUrl" TEXT,
  ADD COLUMN "imageGenerationMode" TEXT NOT NULL DEFAULT 'prompt';

CREATE UNIQUE INDEX "Task_sourceImageKey_key" ON "Task"("sourceImageKey");

ALTER TABLE "Task"
  ADD CONSTRAINT "Task_image_generation_mode_check"
    CHECK ("imageGenerationMode" IN ('prompt', 'source_image')),
  ADD CONSTRAINT "Task_source_image_pair_check"
    CHECK (("sourceImageKey" IS NULL) = ("sourceImageUrl" IS NULL)),
  ADD CONSTRAINT "Task_source_image_mode_check"
    CHECK ("imageGenerationMode" <> 'source_image' OR "sourceImageKey" IS NOT NULL);

ALTER TABLE "ImageJob"
  ADD COLUMN "sourceImageKey" TEXT,
  ADD COLUMN "generationMode" TEXT NOT NULL DEFAULT 'prompt';

ALTER TABLE "ImageJob"
  ADD CONSTRAINT "ImageJob_generation_mode_check"
    CHECK ("generationMode" IN ('prompt', 'source_image')),
  ADD CONSTRAINT "ImageJob_source_image_mode_check"
    CHECK ("generationMode" <> 'source_image' OR "sourceImageKey" IS NOT NULL);

CREATE INDEX "ImageJob_sourceImageKey_idx" ON "ImageJob"("sourceImageKey");
