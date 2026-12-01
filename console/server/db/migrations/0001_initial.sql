-- Phase 2 W1 initial schema
-- FBR-01 (orgs), FBR-05/FBR-45 (principals/memberships), FBR-52 (activity)

CREATE TABLE IF NOT EXISTS orgs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  settings jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS principals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id),
  kind text NOT NULL CHECK (kind IN ('human', 'agent')),
  name text NOT NULL,
  email text,
  zitadel_id text,
  agent_role text CHECK (agent_role IN ('spec-agent','build-agent','qa-agent','review-agent','launch-agent')),
  accountable_human_id uuid REFERENCES principals(id),
  runtime text,
  model text,
  skills text[],
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  principal_id uuid NOT NULL REFERENCES principals(id),
  org_id uuid NOT NULL REFERENCES orgs(id),
  role text NOT NULL CHECK (role IN ('owner','engineer','approver','marketing','viewer','spec-agent','build-agent','qa-agent','review-agent','launch-agent')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (principal_id, org_id)
);

-- Append-only: no UPDATE or DELETE granted on this table (FNFR-38)
CREATE TABLE IF NOT EXISTS activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id),
  actor_id uuid NOT NULL REFERENCES principals(id),
  action text NOT NULL,
  target_type text,
  target_id uuid,
  detail jsonb NOT NULL DEFAULT '{}',
  evidence_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Revoke mutating privileges on activity from app role (run as superuser during setup)
-- REVOKE UPDATE, DELETE ON activity FROM factory_app;
