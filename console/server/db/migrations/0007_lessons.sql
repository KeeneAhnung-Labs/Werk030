-- Lessons register (Phase 4.3) — captures learnings from agent runs
CREATE TABLE IF NOT EXISTS lessons (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES orgs(id),
  run_id      uuid REFERENCES runs(id),
  author_id   uuid NOT NULL REFERENCES principals(id),
  kind        text NOT NULL CHECK (kind IN ('success', 'failure', 'insight', 'warning')),
  title       text NOT NULL,
  body        text NOT NULL,
  tags        text[] NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_lessons_org_id ON lessons(org_id);
