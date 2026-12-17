import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../../db'
import { orgs, routines, activity, agents } from '../../../../db/schema'
import { nextRun } from '../../../../../shared/cron'

const body = z.object({
  name: z.string().min(1).max(120),
  kind: z.enum(['cron', 'webhook', 'friday-summary', 'marketing-content', 'marketing-seo']),
  cronExpr: z.string().optional(),
  agentId: z.string().uuid().optional(),
  taskTemplate: z.record(z.string(), z.unknown()).default({}),
  idempotencyWindowSeconds: z.number().int().positive().default(300),
})

/** These kinds are one agent's job; any agent can do the others. */
const KIND_ROLE: Record<string, string> = { 'friday-summary': 'summary-agent', 'marketing-content': 'marketing-agent', 'marketing-seo': 'marketing-agent' }

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const data = await readBody(event)
  const parsed = body.safeParse(data)
  if (!parsed.success) throw createError({ status: 422, message: parsed.error.message })
  if (parsed.data.kind === 'cron' && !nextRun(parsed.data.cronExpr)) {
    throw createError({ status: 422, message: 'cronExpr must be a cron schedule, for example 0 9 * * 1' })
  }
  if (parsed.data.kind === 'marketing-seo' && !String(parsed.data.taskTemplate.site_url ?? '').startsWith('https://')) {
    throw createError({ status: 422, message: 'Give the https address of the page to check' })
  }
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    if (parsed.data.agentId) {
      const [a] = await db.select({ role: agents.agentRole }).from(agents)
        .where(and(eq(agents.id, parsed.data.agentId), eq(agents.orgId, org.id)))
      if (!a) throw createError({ statusCode: 422, message: 'Agent not found in this org' })
      const role = KIND_ROLE[parsed.data.kind]
      if (role && a.role !== role) throw createError({ statusCode: 422, message: `This routine needs a ${role.replace('-', ' ')}` })
    }
    const DEFAULT_CRON: Record<string, string> = {
      'friday-summary': '0 7 * * 5',
      'marketing-content': '0 8 * * 1',  // Monday 08:00
      'marketing-seo': '0 8 1 * *',      // 1st of month 08:00
    }
    const cronExpr = DEFAULT_CRON[parsed.data.kind] ?? (parsed.data.cronExpr ?? null)
    const [routine] = await db.insert(routines).values({
      orgId: org.id,
      name: parsed.data.name,
      kind: parsed.data.kind,
      cronExpr,
      agentId: parsed.data.agentId ?? null,
      taskTemplate: parsed.data.taskTemplate,
      idempotencyWindowSeconds: parsed.data.idempotencyWindowSeconds,
    }).returning()
    if (!routine) throw createError({ status: 500, message: 'Insert failed' })
    await db.insert(activity).values({
      orgId: org.id, actorId: session.principalId,
      action: 'routine.created', targetType: 'routine', targetId: routine.id,
      detail: { name: routine.name, kind: routine.kind },
    })
    return routine
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
