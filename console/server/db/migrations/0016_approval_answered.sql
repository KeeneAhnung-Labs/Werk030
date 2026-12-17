-- An agent's question is answered, not approved (FBR-60). Written by hand: the schema file does not hold CHECK rules.
ALTER TABLE approval_requests DROP CONSTRAINT IF EXISTS approval_requests_status_check;
--> statement-breakpoint
ALTER TABLE approval_requests ADD CONSTRAINT approval_requests_status_check
  CHECK (status IN ('pending','approved','rejected','accepted','sent-back','answered'));
