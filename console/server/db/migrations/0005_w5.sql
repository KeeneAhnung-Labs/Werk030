-- W5: budgets, routines, pause/stop

-- tasks.card_id: make nullable for routine-triggered tasks (no card)
ALTER TABLE tasks ALTER COLUMN card_id DROP NOT NULL;

-- budgets: per-org or per-agent spend policy (FBR-51, FNFR-51)
CREATE TABLE budgets (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid        NOT NULL REFERENCES orgs(id),
  scope         text        NOT NULL CHECK (scope IN ('org', 'agent')),
  agent_id      uuid        REFERENCES agents(id),
  limit_usd     numeric(10,4) NOT NULL,
  warning_threshold_pct integer NOT NULL DEFAULT 80,
  period        text        NOT NULL DEFAULT 'monthly' CHECK (period IN ('daily', 'monthly')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- budget_spend: running totals per budget per period (FNFR-51)
CREATE TABLE budget_spend (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  budget_id    uuid        NOT NULL REFERENCES budgets(id),
  period_start date        NOT NULL,
  period_end   date        NOT NULL,
  spend_usd    numeric(10,6) NOT NULL DEFAULT 0,
  UNIQUE (budget_id, period_start)
);

-- routines: scheduled or webhook-triggered tasks (FBR-41, FBR-42, FNFR-22)
CREATE TABLE routines (
  id                       uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id                   uuid        NOT NULL REFERENCES orgs(id),
  name                     text        NOT NULL,
  kind                     text        NOT NULL CHECK (kind IN ('cron', 'webhook', 'friday-summary')),
  cron_expr                text,
  agent_id                 uuid        REFERENCES agents(id),
  task_template            jsonb       NOT NULL DEFAULT '{}',
  idempotency_window_seconds integer   NOT NULL DEFAULT 300,
  last_fired_at            timestamptz,
  next_fire_at             timestamptz,
  enabled                  boolean     NOT NULL DEFAULT true,
  created_at               timestamptz NOT NULL DEFAULT now()
);
