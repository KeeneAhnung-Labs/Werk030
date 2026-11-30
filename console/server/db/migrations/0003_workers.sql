-- Migration 0003: workers, runs, tasks, agent roster, daily spend (Phase 2 W3)
-- FBR-40 (roster), FBR-43 (runs), FBR-45-48 (tasks/handoffs), FBR-50 (cost)

CREATE TABLE agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id),
  name text NOT NULL,
  agent_role text NOT NULL CHECK (agent_role IN ('spec-agent','build-agent','qa-agent','review-agent','launch-agent')),
  runtime text NOT NULL DEFAULT 'claude-local',
  model text NOT NULL DEFAULT 'claude-sonnet-4-6',
  skills text[] NOT NULL DEFAULT '{}',
  budget_daily_usd numeric(10,4),
  accountable_human_id uuid REFERENCES principals(id),
  paused_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Tasks enrich cards with assignment + handoff state (FBR-46, FBR-48)
CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id),
  card_id uuid NOT NULL REFERENCES cards(id),
  assignee_id uuid REFERENCES principals(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','done','blocked','needs-you')),
  handoff jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Runs: one per adapter execution; atomic checkout via FOR UPDATE SKIP LOCKED (FNFR-21)
CREATE TABLE runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id),
  task_id uuid NOT NULL REFERENCES tasks(id),
  agent_id uuid NOT NULL REFERENCES agents(id),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed','cancelled')),
  model text NOT NULL,
  input_tokens integer NOT NULL DEFAULT 0,
  output_tokens integer NOT NULL DEFAULT 0,
  cost_usd numeric(10,6) NOT NULL DEFAULT 0,
  started_at timestamptz,
  finished_at timestamptz,
  transcript_url text,
  exit_state text,
  run_token text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX runs_status_idx ON runs(status) WHERE status IN ('queued','running');

-- Global daily spend cap (W5 replaces with per-org budgets)
CREATE TABLE daily_spend (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id),
  date date NOT NULL,
  spend_usd numeric(10,6) NOT NULL DEFAULT 0,
  UNIQUE(org_id, date)
);
