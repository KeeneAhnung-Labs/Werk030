-- Phase 3.3–3.4: add marketing-agent role + agent_metrics table

ALTER TABLE agents DROP CONSTRAINT IF EXISTS agents_agent_role_check;
ALTER TABLE agents ADD CONSTRAINT agents_agent_role_check
  CHECK (agent_role IN ('spec-agent','build-agent','qa-agent','review-agent','launch-agent','marketing-agent'));

ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_role_check;
ALTER TABLE memberships ADD CONSTRAINT memberships_role_check
  CHECK (role IN ('owner','engineer','approver','marketing','viewer',
                  'spec-agent','build-agent','qa-agent','review-agent','launch-agent','marketing-agent'));

ALTER TABLE principals DROP CONSTRAINT IF EXISTS principals_agent_role_check;
ALTER TABLE principals ADD CONSTRAINT principals_agent_role_check
  CHECK (agent_role IS NULL OR agent_role IN (
    'spec-agent','build-agent','qa-agent','review-agent','launch-agent','marketing-agent'
  ));

CREATE TABLE IF NOT EXISTS agent_metrics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  agent_id UUID NOT NULL REFERENCES agents(id),
  org_id UUID NOT NULL REFERENCES orgs(id),
  week_start DATE NOT NULL,
  tasks_completed INTEGER NOT NULL DEFAULT 0,
  tasks_bounced INTEGER NOT NULL DEFAULT 0,
  approvals_requested INTEGER NOT NULL DEFAULT 0,
  approvals_approved INTEGER NOT NULL DEFAULT 0,
  total_cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
  computed_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(agent_id, week_start)
);
