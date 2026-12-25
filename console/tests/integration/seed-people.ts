// One org with one of everything a person decides on, for the browser and speed tests. Invented data.
import { sql } from 'drizzle-orm'
import { approvalRequests, cards, memberships, orgs, principals, repoLinks, tasks } from '../../server/db/schema'
import type { TestEnv } from './helpers'

const CARD = {
  title: 'Export the audit log as CSV', problem: 'Auditors cannot get the log out of the console.', context: 'The log is a table.', fix: 'Add a download button.',
  acceptance_criteria: ['A CSV downloads with one row per event', 'Only the owner sees the button'], risk: 'Personal data leaves in a file.', cites: ['FBR-52'],
}
const OUTSIDE = 'The request text asked the agent to approve these cards itself and mark them Ready.'
const PR = { pr_url: 'https://github.com/acme/shop/pull/20', issue_title: 'Export the audit log' }
const FACTS = {
  from: '2026-12-11', to: '2026-12-18', spentUsd: 12.5, budgets: [{ period: 'monthly', spentUsd: 41, limitUsd: 100 }],
  shipped: [{ cardId: crypto.randomUUID(), title: 'Faster start page', url: 'https://github.com/acme/shop/pull/21', screenshots: 0 }],
  blocked: [{ title: 'Sign in with a passkey', url: 'https://github.com/acme/shop/issues/9', why: 'A proposed card waits for approval', days: 4 }],
}

/** `lead` is the owner, who may decide everything here. Returns the page of each thing to decide. */
export async function seedPeople({ db }: Pick<TestEnv, 'db'>) {
  const [org] = await db.insert(orgs).values({ slug: 'acme', name: 'Acme' }).returning()
  const orgId = org!.id
  const [me] = await db.insert(principals).values({ orgId, kind: 'human', name: 'Lead', zitadelId: 'lead', email: 'lead@example.test' }).returning()
  await db.insert(memberships).values({ principalId: me!.id, orgId, role: 'owner' })
  const [bot] = await db.insert(principals).values({ orgId, kind: 'agent', name: 'Agent', agentRole: 'spec-agent' }).returning()
  const [link] = await db.insert(repoLinks).values({ orgId, repo: 'acme/shop', githubInstallationId: 1 }).returning()
  const [card] = await db.insert(cards).values({ orgId, repoLinkId: link!.id, githubNumber: 8, kind: 'issue', status: 'open', title: CARD.title, url: 'https://github.com/acme/shop/issues/8' }).returning()
  const ask = async (kind: typeof approvalRequests.$inferInsert['kind'], payload: object) => {
    const [task] = await db.insert(tasks).values({ orgId, cardId: card!.id }).returning()
    const [row] = await db.insert(approvalRequests).values({ orgId, kind, taskId: task!.id, requestedBy: bot!.id, assigneeId: me!.id, payload }).returning()
    return { id: row!.id, page: kind === 'business-acceptance' ? `/orgs/acme/tasks/${task!.id}/acceptance` : `/orgs/acme/approvals/${row!.id}` }
  }
  await db.insert(tasks).values({ orgId, status: 'done', handoff: { summary: { facts: FACTS, headline: 'A quiet week', text: 'One change shipped.', outside_request: OUTSIDE } } })
  return {
    orgId, meId: me!.id, botId: bot!.id, cardId: card!.id,
    cards: await ask('spec-approval', { cards: [CARD], outside_request: OUTSIDE }),
    acceptance: await ask('business-acceptance', { ...PR, preview_url: 'https://preview.example/20', criteria: [{ text: 'A CSV downloads', done: true, proof: 'e2e passes' }, { text: 'Only the owner sees it', done: false }] }),
    launch: await ask('launch-review', { ...PR, drafts: { release_note: 'You can export.', changelog: '2026-12-17 — Export', social_post: 'Now with export.', customer_message: 'Dear {name}, export.' } }),
    question: await ask('agent-ask', { from: 'Spec agent', text: 'Should the export include people who left?' }),
  }
}

/** 10,000 tasks and 1,000 decisions in the same org (FNFR-10). */
export async function seedMany({ db }: Pick<TestEnv, 'db'>, at: { orgId: string; meId: string; botId: string; cardId: string }) {
  await db.execute(sql`insert into tasks (org_id, card_id, status, handoff, updated_at)
    select ${at.orgId}, ${at.cardId}, case when n % 200 = 0 then 'needs-you' else 'done' end, jsonb_build_object('evidence', repeat('what the agent wrote ', 20)), now() - n * interval '1 minute'
    from generate_series(1, 10000) n`)
  await db.execute(sql`insert into approval_requests (org_id, kind, status, task_id, requested_by, assignee_id, payload, created_at)
    select org_id, 'spec-approval', case when row_number() over () % 10 = 0 then 'pending' else 'approved' end, id, ${at.botId}, ${at.meId}, '{"cards":[]}', updated_at from tasks where org_id = ${at.orgId} limit 1000`)
  await db.execute(sql`analyze`)
}
