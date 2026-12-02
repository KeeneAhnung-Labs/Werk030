-- Slack: one thread per activity target (task, approval, …) in the org's channel
CREATE TABLE IF NOT EXISTS slack_threads (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES orgs(id),
  target_id   uuid NOT NULL,
  channel     text NOT NULL,
  ts          text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, target_id)
);
