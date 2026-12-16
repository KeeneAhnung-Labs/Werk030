-- FNFR-38: the audit log is append-only; 0001 left this to convention. A trigger, not a REVOKE, so it holds
-- for whichever role connects, the table's owner included. An owner can still drop the trigger.
CREATE FUNCTION activity_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'activity is append-only: write a new row instead of % (FNFR-38)', TG_OP;
END $$;
--> statement-breakpoint
CREATE TRIGGER activity_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON activity
  FOR EACH STATEMENT EXECUTE FUNCTION activity_append_only();
