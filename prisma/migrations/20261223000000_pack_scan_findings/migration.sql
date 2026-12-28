-- Finished scans keep their findings in one packed column instead of one row each.
ALTER TABLE "Scan" ADD COLUMN "archivedFindings" JSONB;
