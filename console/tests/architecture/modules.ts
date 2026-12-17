// FNFR-71: which console module owns which table, and which module each source file belongs to.
// The table map mirrors "Tables each module owns" in docs/03-DELIVERY-PLAN.md; architecture.test.ts fails if they drift.

/** Drizzle export name (console/server/db/schema.ts) -> owning module. */
export const TABLE_OWNER: Record<string, string> = {
  principals: 'identity',
  memberships: 'identity',
  orgs: 'orgs',
  repoLinks: 'orgs',
  cards: 'work',
  tasks: 'work',
  agentThreads: 'work',
  agentMessages: 'work',
  agentMessageReceipts: 'work',
  approvalRequests: 'approvals',
  agents: 'agents',
  agentMetrics: 'agents',
  lessons: 'agents',
  runs: 'runs',
  runScores: 'runs',
  routines: 'routines',
  budgets: 'budgets',
  budgetSpend: 'budgets',
  dailySpend: 'budgets',
  activity: 'activity',
  notifications: 'notify',
  slackThreads: 'notify',
}

/**
 * Path prefix (relative to console/, posix) -> module. First match wins, so list the specific prefix
 * before the general one. `shared` owns no table: a file there may not write any.
 */
export const PATH_MODULE: Array<[string, string]> = [
  // routes under /api/orgs/[slug]
  ['server/api/orgs/[slug]/agent-tokens', 'identity'],
  ['server/api/orgs/[slug]/agents/', 'agents'],
  ['server/api/orgs/[slug]/lessons/', 'agents'],
  ['server/api/orgs/[slug]/pause.', 'agents'],
  ['server/api/orgs/[slug]/resume.', 'agents'],
  ['server/api/orgs/[slug]/approvals/', 'approvals'],
  ['server/api/orgs/[slug]/budgets/', 'budgets'],
  ['server/api/orgs/[slug]/spend/', 'budgets'],
  ['server/api/orgs/[slug]/cards/', 'work'],
  ['server/api/orgs/[slug]/messages/', 'work'],
  ['server/api/orgs/[slug]/requests/', 'work'],
  ['server/api/orgs/[slug]/tasks/', 'work'],
  ['server/api/orgs/[slug]/routines/', 'routines'],
  ['server/api/orgs/[slug]/runs/', 'runs'],
  ['server/api/orgs/[slug]/repos/', 'orgs'],
  ['server/api/orgs/[slug]/settings.', 'orgs'],
  ['server/api/orgs/index.', 'orgs'],
  // other routes
  ['server/api/me/approvals/', 'approvals'],
  ['server/api/me/', 'shared'],
  ['server/api/auth/', 'identity'],
  ['server/api/github/', 'github'],
  ['server/api/health.', 'shared'],
  ['server/routes/_ws/', 'runs'],
  ['server/middleware/', 'identity'],
  ['server/db/', 'shared'],
  // server utilities
  ['server/utils/access.', 'identity'],
  ['server/utils/activity.', 'activity'],
  ['server/utils/run-queue.', 'runs'],
  ['server/utils/start-card.', 'work'],
  ['server/utils/mirror.', 'work'],
  ['server/utils/launch-review.', 'approvals'],
  ['server/utils/repo-links.', 'orgs'],
  ['server/utils/agent-token.', 'identity'],
  ['server/utils/member.', 'identity'],
  ['server/utils/rbac.', 'identity'],
  ['server/utils/session.', 'identity'],
  ['server/utils/agent-message', 'work'], // agent-messages.ts, agent-message-rules.ts
  ['server/utils/mentions.', 'work'],
  ['server/utils/rate-limit.', 'work'],
  ['server/utils/attachments.', 'shared'],
  ['server/utils/db-errors.', 'shared'],
  ['server/utils/email.', 'notify'],
  ['server/utils/github-', 'github'], // github-token.ts, github-ingest.ts
  // workers
  ['workers/adapter.', 'runs'],
  ['workers/queue.', 'runs'],
  ['workers/workspace.', 'runs'],
  ['workers/sandbox.', 'runs'],
  ['workers/egress.', 'runs'],
  ['workers/publish.', 'runs'],
  ['workers/crew.', 'runs'],
  ['workers/fence.', 'runs'],
  ['workers/scoring.', 'runs'],
  ['workers/budget.', 'budgets'],
  ['workers/metrics.', 'agents'],
  ['workers/routines.', 'routines'],
  ['workers/github-sync.', 'github'],
  ['workers/slack.', 'notify'],
  ['workers/run-token.', 'identity'],
  ['workers/nats-pub.', 'shared'],
  ['workers/index.', 'shared'],
]
