ALTER TABLE "Task"
  ADD COLUMN "sourceImageName" TEXT,
  ADD COLUMN "sourceImageMimeType" TEXT,
  ADD COLUMN "sourceImageSizeBytes" INTEGER,
  ADD COLUMN "sourceImageVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "visualStyle" TEXT NOT NULL DEFAULT 'illustration';

ALTER TABLE "Task"
  ADD CONSTRAINT "Task_source_image_metadata_check" CHECK (
    ("sourceImageKey" IS NULL AND "sourceImageName" IS NULL AND "sourceImageMimeType" IS NULL AND "sourceImageSizeBytes" IS NULL AND "sourceImageVersion" = 0)
    OR
    ("sourceImageKey" IS NOT NULL AND "sourceImageName" IS NOT NULL AND "sourceImageMimeType" IN ('image/png', 'image/jpeg', 'image/webp') AND "sourceImageSizeBytes" BETWEEN 1 AND 10485760 AND "sourceImageVersion" >= 1)
  ),
  ADD CONSTRAINT "Task_visual_style_check"
    CHECK ("visualStyle" IN ('illustration', 'photorealistic', 'training_render'));

ALTER TABLE "Scenario"
  ADD COLUMN "visualStyle" TEXT NOT NULL DEFAULT 'illustration';

ALTER TABLE "Scenario"
  ADD CONSTRAINT "Scenario_visual_style_check"
    CHECK ("visualStyle" IN ('illustration', 'photorealistic', 'training_render'));
