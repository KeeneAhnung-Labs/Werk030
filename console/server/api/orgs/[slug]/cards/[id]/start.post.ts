import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../../../db'
import { orgs } from '../../../../../db/schema'
import { requireOrgMember } from '../../../../../utils/rbac'
import { wakeWorkers } from '../../../../../utils/run-queue'
import { startCard } from '../../../../../utils/start-card'

const body = z.object({ agentId: z.string().uuid() })

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ status: 422, message: parsed.error.message })
  const cardId = z.string().uuid().safeParse(event.context.params!.id)
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org || !cardId.success) throw createError({ status: 404 })
    await requireOrgMember(event, org.id)
    const taskId = await startCard(db, { orgId: org.id, cardId: cardId.data, agentId: parsed.data.agentId, actorId: session.principalId })
    await wakeWorkers(taskId)
    return { taskId }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
