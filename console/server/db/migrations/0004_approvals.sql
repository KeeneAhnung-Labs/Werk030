-- Phase 2 W4: approval requests and notification log
CREATE TABLE approval_requests (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id      uuid NOT NULL REFERENCES orgs(id),
  kind        text NOT NULL CHECK (kind IN ('spec-approval','business-acceptance','launch-review','merge-human-gate')),
  task_id     uuid REFERENCES tasks(id),
  run_id      uuid REFERENCES runs(id),
  requested_by uuid NOT NULL REFERENCES principals(id),
  assignee_id  uuid NOT NULL REFERENCES principals(id),
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','accepted','sent-back')),
  payload     jsonb NOT NULL DEFAULT '{}',
  decision_reason text,
  decided_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

-- Append-only: no UPDATE/DELETE (approval history is evidence)
REVOKE UPDATE, DELETE ON approval_requests FROM PUBLIC;

CREATE TABLE notifications (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id       uuid NOT NULL REFERENCES orgs(id),
  recipient_id uuid NOT NULL REFERENCES principals(id),
  kind         text NOT NULL,
  ref_id       uuid NOT NULL,
  sent_at      timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
