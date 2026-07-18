ALTER TABLE "KytSession" ADD COLUMN "review" JSONB;

ALTER TABLE "TeamMember" ADD CONSTRAINT "TeamMember_role_check" CHECK ("role" IN ('owner', 'member'));
ALTER TABLE "Participant" ADD CONSTRAINT "Participant_role_check" CHECK ("role" IN ('facilitator', 'member'));
ALTER TABLE "Task" ADD CONSTRAINT "Task_title_nonempty" CHECK (length(btrim("title")) > 0);
ALTER TABLE "Task" ADD CONSTRAINT "Task_situation_nonempty" CHECK (length(btrim("situation")) > 0);
ALTER TABLE "Task" ADD CONSTRAINT "Task_image_status_check" CHECK ("imageStatus" IN ('pending', 'generating', 'ready', 'failed'));
ALTER TABLE "KytSession" ADD CONSTRAINT "KytSession_round_check" CHECK ("currentRound" BETWEEN 1 AND 4);
ALTER TABLE "KytSession" ADD CONSTRAINT "KytSession_status_check" CHECK ("status" IN ('active', 'completed', 'archived'));
ALTER TABLE "Hazard" ADD CONSTRAINT "Hazard_body_nonempty" CHECK (length(btrim("body")) > 0);
ALTER TABLE "Hazard" ADD CONSTRAINT "Hazard_x_ratio_check" CHECK ("xRatio" IS NULL OR ("xRatio" BETWEEN 0 AND 1));
ALTER TABLE "Hazard" ADD CONSTRAINT "Hazard_y_ratio_check" CHECK ("yRatio" IS NULL OR ("yRatio" BETWEEN 0 AND 1));
ALTER TABLE "Hazard" ADD CONSTRAINT "Hazard_severity_check" CHECK ("severity" IS NULL OR "severity" BETWEEN 1 AND 3);
ALTER TABLE "Hazard" ADD CONSTRAINT "Hazard_likelihood_check" CHECK ("likelihood" IS NULL OR "likelihood" BETWEEN 1 AND 3);
ALTER TABLE "Measure" ADD CONSTRAINT "Measure_title_nonempty" CHECK (length(btrim("title")) > 0);
ALTER TABLE "Measure" ADD CONSTRAINT "Measure_category_check" CHECK ("category" IN ('equipment', 'procedure', 'signage', 'training', 'ppe', 'call', 'isolation', 'other'));
ALTER TABLE "ActionGoal" ADD CONSTRAINT "ActionGoal_body_nonempty" CHECK (length(btrim("body")) > 0);
ALTER TABLE "AiSuggestion" ADD CONSTRAINT "AiSuggestion_round_check" CHECK ("round" BETWEEN 1 AND 4);
ALTER TABLE "AiSuggestion" ADD CONSTRAINT "AiSuggestion_status_check" CHECK ("status" IN ('pending', 'adopted', 'rejected'));
