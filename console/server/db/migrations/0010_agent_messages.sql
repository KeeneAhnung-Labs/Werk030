-- FADR-09 spike: typed messages between agents, recorded by the console (FBR-64)
-- Threads count agent-only exchanges for the loop cap; messages are insert-only; receipts hold read state
-- because `activity` is append-only (FNFR-38) and cannot carry an "acked" flag.
CREATE TABLE IF NOT EXISTS agent_threads (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES orgs(id),
  task_id         uuid NOT NULL REFERENCES tasks(id),
  agent_exchanges integer NOT NULL DEFAULT 0,
  stopped_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS agent_messages (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id             uuid NOT NULL REFERENCES orgs(id),
  thread_id          uuid NOT NULL REFERENCES agent_threads(id),
  task_id            uuid NOT NULL REFERENCES tasks(id),
  kind               text NOT NULL CHECK (kind IN ('ask','answer','blocked')),
  from_principal_id  uuid NOT NULL REFERENCES principals(id),
  to_principal_id    uuid NOT NULL REFERENCES principals(id),
  text               text NOT NULL,
  links              jsonb NOT NULL DEFAULT '[]',
  client_message_id  text,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS agent_messages_client_id_idx
  ON agent_messages (org_id, from_principal_id, client_message_id) WHERE client_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS agent_messages_thread_idx ON agent_messages (thread_id, created_at);
REVOKE UPDATE, DELETE ON agent_messages FROM PUBLIC;

CREATE TABLE IF NOT EXISTS agent_message_receipts (
  message_id    uuid NOT NULL REFERENCES agent_messages(id),
  principal_id  uuid NOT NULL REFERENCES principals(id),
  org_id        uuid NOT NULL REFERENCES orgs(id),
  acked_at      timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, principal_id)
);
CREATE INDEX IF NOT EXISTS agent_message_receipts_unread_idx ON agent_message_receipts (principal_id) WHERE acked_at IS NULL;

-- An ask that needs a decision becomes a "needs you" item for a person (FBR-60)
ALTER TABLE approval_requests DROP CONSTRAINT IF EXISTS approval_requests_kind_check;
ALTER TABLE approval_requests ADD CONSTRAINT approval_requests_kind_check
  CHECK (kind IN ('spec-approval','business-acceptance','launch-review','merge-human-gate','agent-ask'));
