-- Scoring pipeline (Phase 4.3) — samples 25% of completed runs for quality assessment
CREATE TABLE IF NOT EXISTS run_scores (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES orgs(id),
  run_id      uuid NOT NULL REFERENCES runs(id),
  scored_by   uuid REFERENCES principals(id),
  label       text NOT NULL CHECK (label IN ('excellent', 'good', 'acceptable', 'poor', 'failed')),
  dimensions  jsonb NOT NULL DEFAULT '{}',
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_run_scores_org_id ON run_scores(org_id);
CREATE INDEX idx_run_scores_run_id ON run_scores(run_id);
