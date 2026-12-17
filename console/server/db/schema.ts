import { pgTable, uuid, text, jsonb, timestamp, integer, bigint, unique, uniqueIndex, primaryKey, numeric, date, boolean } from 'drizzle-orm/pg-core'
import { sql } from 'drizzle-orm'

export const orgs = pgTable('orgs', {
  id: uuid('id').primaryKey().defaultRandom(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  settings: jsonb('settings').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// One table for people and agents; `kind` discriminates (FBR-45: agents are org members)
export const principals = pgTable('principals', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  kind: text('kind', { enum: ['human', 'agent'] }).notNull(),
  name: text('name').notNull(),
  // humans only
  email: text('email'),
  zitadelId: text('zitadel_id'),
  // agents only
  agentRole: text('agent_role', { enum: ['spec-agent', 'build-agent', 'qa-agent', 'review-agent', 'launch-agent', 'marketing-agent', 'summary-agent'] }),
  accountableHumanId: uuid('accountable_human_id'),
  runtime: text('runtime'),
  model: text('model'),
  skills: text('skills').array(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const memberships = pgTable('memberships', {
  id: uuid('id').primaryKey().defaultRandom(),
  principalId: uuid('principal_id').notNull().references(() => principals.id),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  role: text('role', {
    enum: ['owner', 'engineer', 'approver', 'marketing', 'viewer',
           'spec-agent', 'build-agent', 'qa-agent', 'review-agent', 'launch-agent', 'marketing-agent', 'summary-agent'],
  }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [unique().on(t.principalId, t.orgId)])

// Append-only audit log — no UPDATE or DELETE permitted (FNFR-38)
export const activity = pgTable('activity', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  actorId: uuid('actor_id').notNull().references(() => principals.id),
  action: text('action').notNull(),
  targetType: text('target_type'),
  targetId: uuid('target_id'),
  detail: jsonb('detail').notNull().default({}),
  evidenceUrl: text('evidence_url'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// Org → GitHub repo mapping (FBR-02)
export const repoLinks = pgTable('repo_links', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  repo: text('repo').notNull(), // owner/name
  defaultBranch: text('default_branch').notNull().default('main'),
  verifyCommands: text('verify_commands').array().notNull().default([]),
  rulesSkill: text('rules_skill'),
  protectedPaths: text('protected_paths').array().notNull().default([]),
  githubInstallationId: bigint('github_installation_id', { mode: 'number' }).notNull(),
  // When the poll last read this repository from GitHub; null: never (FNFR-12)
  syncedAt: timestamp('synced_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [unique().on(t.orgId, t.repo)])

// Mirror of GitHub issues/PRs (FBR-24); GitHub is source of truth
export const cards = pgTable('cards', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  repoLinkId: uuid('repo_link_id').notNull().references(() => repoLinks.id),
  githubNumber: integer('github_number').notNull(),
  kind: text('kind', { enum: ['issue', 'pr'] }).notNull(),
  status: text('status'),
  title: text('title').notNull(),
  url: text('url').notNull(),
  labels: text('labels').array().notNull().default([]),
  mergedAt: timestamp('merged_at', { withTimezone: true }), // pull requests only
  githubUpdatedAt: timestamp('github_updated_at', { withTimezone: true }),
  syncedAt: timestamp('synced_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [unique().on(t.repoLinkId, t.githubNumber, t.kind)])

// Agent roster — richer profile than a bare principal (FBR-40, FBR-45)
export const agents = pgTable('agents', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  name: text('name').notNull(),
  agentRole: text('agent_role', {
    enum: ['spec-agent', 'build-agent', 'qa-agent', 'review-agent', 'launch-agent', 'marketing-agent', 'summary-agent'],
  }).notNull(),
  runtime: text('runtime').notNull().default('claude-local'),
  model: text('model').notNull().default('claude-sonnet-4-6'),
  skills: text('skills').array().notNull().default([]),
  budgetDailyUsd: numeric('budget_daily_usd', { precision: 10, scale: 4 }),
  accountableHumanId: uuid('accountable_human_id').references(() => principals.id),
  pausedAt: timestamp('paused_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// Tasks: enriches a card with assignment + handoff (FBR-46, FBR-48)
// cardId is nullable for routine-triggered tasks that have no GitHub card
export const tasks = pgTable('tasks', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  cardId: uuid('card_id').references(() => cards.id),
  assigneeId: uuid('assignee_id').references(() => principals.id),
  status: text('status', {
    enum: ['pending', 'running', 'done', 'blocked', 'needs-you'],
  }).notNull().default('pending'),
  handoff: jsonb('handoff'),  // {done, evidence, left, nextActorRole}
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// Runs: one per adapter/claude-p execution (FBR-43, FBR-50, FNFR-50)
export const runs = pgTable('runs', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  taskId: uuid('task_id').notNull().references(() => tasks.id),
  agentId: uuid('agent_id').notNull().references(() => agents.id),
  status: text('status', {
    enum: ['queued', 'running', 'done', 'failed', 'cancelled'],
  }).notNull().default('queued'),
  model: text('model').notNull(),
  inputTokens: integer('input_tokens').notNull().default(0),
  outputTokens: integer('output_tokens').notNull().default(0),
  costUsd: numeric('cost_usd', { precision: 10, scale: 6 }).notNull().default('0'),
  startedAt: timestamp('started_at', { withTimezone: true }),
  finishedAt: timestamp('finished_at', { withTimezone: true }),
  transcriptUrl: text('transcript_url'),
  exitState: text('exit_state'),
  runToken: text('run_token'),
  // Set every few seconds by the worker that holds the run; silence means that worker is gone (FNFR-21)
  heartbeatAt: timestamp('heartbeat_at', { withTimezone: true }),
  attempt: integer('attempt').notNull().default(1),
  // The person who set the agent on the task; null for older runs
  startedBy: uuid('started_by').references(() => principals.id),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// Global daily spend — one row per org per day (W5 replaces with per-org budgets)
export const dailySpend = pgTable('daily_spend', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  date: date('date').notNull(),
  spendUsd: numeric('spend_usd', { precision: 10, scale: 6 }).notNull().default('0'),
}, (t) => [unique().on(t.orgId, t.date)])

export type Org = typeof orgs.$inferSelect
export type Principal = typeof principals.$inferSelect
export type Membership = typeof memberships.$inferSelect
export type Activity = typeof activity.$inferSelect
export type RepoLink = typeof repoLinks.$inferSelect
export type Card = typeof cards.$inferSelect
export type Agent = typeof agents.$inferSelect
export type Task = typeof tasks.$inferSelect
export type Run = typeof runs.$inferSelect
export type DailySpend = typeof dailySpend.$inferSelect

// Approval requests — one row per pending human decision (FBR-13, FBR-22, FBR-30, FBR-60)
export const approvalRequests = pgTable('approval_requests', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  kind: text('kind', {
    enum: ['spec-approval', 'business-acceptance', 'launch-review', 'merge-human-gate', 'agent-ask'],
  }).notNull(),
  taskId: uuid('task_id').references(() => tasks.id),
  runId: uuid('run_id').references(() => runs.id),
  requestedBy: uuid('requested_by').notNull().references(() => principals.id),
  assigneeId: uuid('assignee_id').notNull().references(() => principals.id),
  status: text('status', {
    enum: ['pending', 'approved', 'rejected', 'accepted', 'sent-back', 'answered'],
  }).notNull().default('pending'),
  payload: jsonb('payload').notNull().default({}),
  decisionReason: text('decision_reason'),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

// Agent messages (FBR-64, FADR-09): threads count agent-only exchanges for the loop cap, messages are
// insert-only, receipts hold read state because `activity` is append-only (FNFR-38). Migration 0010.
export const agentThreads = pgTable('agent_threads', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  taskId: uuid('task_id').notNull().references(() => tasks.id),
  agentExchanges: integer('agent_exchanges').notNull().default(0),
  stoppedAt: timestamp('stopped_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export const agentMessages = pgTable('agent_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  threadId: uuid('thread_id').notNull().references(() => agentThreads.id),
  taskId: uuid('task_id').notNull().references(() => tasks.id),
  kind: text('kind', { enum: ['ask', 'answer', 'blocked'] }).notNull(),
  fromPrincipalId: uuid('from_principal_id').notNull().references(() => principals.id),
  toPrincipalId: uuid('to_principal_id').notNull().references(() => principals.id),
  text: text('text').notNull(),
  links: jsonb('links').$type<string[]>().notNull().default([]),
  clientMessageId: text('client_message_id'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('agent_messages_client_id_idx').on(t.orgId, t.fromPrincipalId, t.clientMessageId).where(sql`client_message_id is not null`),
])

export const agentMessageReceipts = pgTable('agent_message_receipts', {
  messageId: uuid('message_id').notNull().references(() => agentMessages.id),
  principalId: uuid('principal_id').notNull().references(() => principals.id),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  ackedAt: timestamp('acked_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.messageId, t.principalId] })])

// Notification log — deduplication guard for emails
export const notifications = pgTable('notifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  recipientId: uuid('recipient_id').notNull().references(() => principals.id),
  kind: text('kind').notNull(),
  refId: uuid('ref_id').notNull(),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export type ApprovalRequest = typeof approvalRequests.$inferSelect
export type Notification = typeof notifications.$inferSelect

// Lessons register (Phase 4.3) — captures learnings from agent runs
export const lessons = pgTable('lessons', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  runId: uuid('run_id').references(() => runs.id),
  authorId: uuid('author_id').notNull().references(() => principals.id),
  kind: text('kind', { enum: ['success', 'failure', 'insight', 'warning'] }).notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  tags: text('tags').array().notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})
export type Lesson = typeof lessons.$inferSelect

// Run scores — 25% sampling for quality assessment (Phase 4.3)
export const runScores = pgTable('run_scores', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  runId: uuid('run_id').notNull().references(() => runs.id),
  scoredBy: uuid('scored_by').references(() => principals.id),
  label: text('label', { enum: ['excellent', 'good', 'acceptable', 'poor', 'failed'] }).notNull(),
  dimensions: jsonb('dimensions').notNull().default({}),
  notes: text('notes'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})
export type RunScore = typeof runScores.$inferSelect

// Budgets: per-org or per-agent spend policy (FBR-51, FNFR-51)
export const budgets = pgTable('budgets', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  scope: text('scope', { enum: ['org', 'agent'] }).notNull(),
  agentId: uuid('agent_id').references(() => agents.id),
  limitUsd: numeric('limit_usd', { precision: 10, scale: 4 }).notNull(),
  warningThresholdPct: integer('warning_threshold_pct').notNull().default(80),
  period: text('period', { enum: ['daily', 'monthly'] }).notNull().default('monthly'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// Budget spend: running totals per budget per period (FNFR-51)
export const budgetSpend = pgTable('budget_spend', {
  id: uuid('id').primaryKey().defaultRandom(),
  budgetId: uuid('budget_id').notNull().references(() => budgets.id),
  periodStart: date('period_start').notNull(),
  periodEnd: date('period_end').notNull(),
  spendUsd: numeric('spend_usd', { precision: 10, scale: 6 }).notNull().default('0'),
}, (t) => [unique().on(t.budgetId, t.periodStart)])

// Routines: scheduled or webhook-triggered tasks (FBR-41, FBR-42, FNFR-22)
export const routines = pgTable('routines', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  name: text('name').notNull(),
  kind: text('kind', { enum: ['cron', 'webhook', 'friday-summary', 'marketing-content', 'marketing-seo'] }).notNull(),
  cronExpr: text('cron_expr'),
  agentId: uuid('agent_id').references(() => agents.id),
  taskTemplate: jsonb('task_template').notNull().default({}),
  idempotencyWindowSeconds: integer('idempotency_window_seconds').notNull().default(300),
  lastFiredAt: timestamp('last_fired_at', { withTimezone: true }),
  nextFireAt: timestamp('next_fire_at', { withTimezone: true }),
  enabled: boolean('enabled').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
})

export type Budget = typeof budgets.$inferSelect
export type BudgetSpend = typeof budgetSpend.$inferSelect
export type Routine = typeof routines.$inferSelect

// Agent performance metrics — computed weekly (FBR-49, FNFR-98)
export const agentMetrics = pgTable('agent_metrics', {
  id: uuid('id').primaryKey().defaultRandom(),
  agentId: uuid('agent_id').notNull().references(() => agents.id),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  weekStart: date('week_start').notNull(),
  tasksCompleted: integer('tasks_completed').notNull().default(0),
  tasksBounced: integer('tasks_bounced').notNull().default(0),
  approvalsRequested: integer('approvals_requested').notNull().default(0),
  approvalsApproved: integer('approvals_approved').notNull().default(0),
  totalCostUsd: numeric('total_cost_usd', { precision: 10, scale: 6 }).notNull().default('0'),
  computedAt: timestamp('computed_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [unique().on(t.agentId, t.weekStart)])

export type AgentMetrics = typeof agentMetrics.$inferSelect

// Slack thread per activity target (task, approval, …) in the org's channel
export const slackThreads = pgTable('slack_threads', {
  id: uuid('id').primaryKey().defaultRandom(),
  orgId: uuid('org_id').notNull().references(() => orgs.id),
  targetId: uuid('target_id').notNull(),
  channel: text('channel').notNull(),
  ts: text('ts').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [unique().on(t.orgId, t.targetId)])
