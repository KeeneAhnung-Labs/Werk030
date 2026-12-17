-- The summary agent (docs/01-BRD.md §4.2). The role lists are CHECK rules, which the schema file does not hold.
ALTER TABLE agents DROP CONSTRAINT IF EXISTS agents_agent_role_check;--> statement-breakpoint
ALTER TABLE agents ADD CONSTRAINT agents_agent_role_check
  CHECK (agent_role IN ('spec-agent','build-agent','qa-agent','review-agent','launch-agent','marketing-agent','summary-agent'));--> statement-breakpoint
ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_role_check;--> statement-breakpoint
ALTER TABLE memberships ADD CONSTRAINT memberships_role_check
  CHECK (role IN ('owner','engineer','approver','marketing','viewer',
                  'spec-agent','build-agent','qa-agent','review-agent','launch-agent','marketing-agent','summary-agent'));--> statement-breakpoint
ALTER TABLE principals DROP CONSTRAINT IF EXISTS principals_agent_role_check;--> statement-breakpoint
ALTER TABLE principals ADD CONSTRAINT principals_agent_role_check
  CHECK (agent_role IS NULL OR agent_role IN (
    'spec-agent','build-agent','qa-agent','review-agent','launch-agent','marketing-agent','summary-agent'));
