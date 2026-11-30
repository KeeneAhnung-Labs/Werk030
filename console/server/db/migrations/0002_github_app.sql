-- Migration 0002: GitHub App integration (FBR-02, FBR-24)
CREATE TABLE repo_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id),
  repo text NOT NULL,
  default_branch text NOT NULL DEFAULT 'main',
  verify_commands text[] NOT NULL DEFAULT '{}',
  rules_skill text,
  protected_paths text[] NOT NULL DEFAULT '{}',
  github_installation_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(org_id, repo)
);

-- Mirror of GitHub issues/PRs; no mutations allowed from the console (FBR-24)
CREATE TABLE cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES orgs(id),
  repo_link_id uuid NOT NULL REFERENCES repo_links(id),
  github_number integer NOT NULL,
  kind text NOT NULL CHECK (kind IN ('issue','pr')),
  status text,
  title text NOT NULL,
  url text NOT NULL,
  github_updated_at timestamptz,
  synced_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(repo_link_id, github_number, kind)
);
