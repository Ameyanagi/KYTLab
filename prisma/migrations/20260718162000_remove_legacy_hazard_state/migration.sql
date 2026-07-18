-- HazardPoint is the single source of truth for Round 2 selection and risk.
-- The old demo kept duplicate state on Hazard; all selected rows were copied
-- into HazardPoint by 20260718160000_production_workflow.
ALTER TABLE "Hazard" DROP CONSTRAINT IF EXISTS "Hazard_severity_check";
ALTER TABLE "Hazard" DROP CONSTRAINT IF EXISTS "Hazard_likelihood_check";
ALTER TABLE "Hazard" DROP COLUMN "isKey";
ALTER TABLE "Hazard" DROP COLUMN "severity";
ALTER TABLE "Hazard" DROP COLUMN "likelihood";
