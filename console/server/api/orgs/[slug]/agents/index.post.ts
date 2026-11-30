import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../../db'
import { agents, activity, orgs } from '../../../../db/schema'
import { requireOrgMember } from '../../../../utils/rbac'

const body = z.object({
  name: z.string().min(1).max(120),
  agentRole: z.enum(['spec-agent', 'build-agent', 'qa-agent', 'review-agent', 'launch-agent', 'marketing-agent']),
  model: z.string().default('claude-sonnet-4-6'),
  skills: z.array(z.string()).default([]),
  budgetDailyUsd: z.number().positive().optional(),
  accountableHumanId: z.string().uuid().optional(),
})

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const data = await readBody(event)
  const parsed = body.safeParse(data)
  if (!parsed.success) throw createError({ status: 422, message: parsed.error.message })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    await requireOrgMember(event, org.id)
    const [agent] = await db.insert(agents).values({
      orgId: org.id,
      name: parsed.data.name,
      agentRole: parsed.data.agentRole,
      model: parsed.data.model,
      skills: parsed.data.skills,
      budgetDailyUsd: parsed.data.budgetDailyUsd ? String(parsed.data.budgetDailyUsd) : null,
      accountableHumanId: parsed.data.accountableHumanId ?? null,
    }).returning()
    if (!agent) throw createError({ status: 500, message: 'Insert failed' })
    await db.insert(activity).values({
      orgId: org.id, actorId: session.principalId,
      action: 'agent.hired', targetType: 'agent', targetId: agent.id,
      detail: { name: agent.name, role: agent.agentRole, model: agent.model },
    })
    return agent
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
