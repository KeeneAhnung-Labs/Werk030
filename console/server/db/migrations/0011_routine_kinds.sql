-- 0005 allowed only the first three routine kinds; schema.ts and the API also offer the marketing ones.
ALTER TABLE routines DROP CONSTRAINT IF EXISTS routines_kind_check;
ALTER TABLE routines ADD CONSTRAINT routines_kind_check
  CHECK (kind IN ('cron', 'webhook', 'friday-summary', 'marketing-content', 'marketing-seo'));
