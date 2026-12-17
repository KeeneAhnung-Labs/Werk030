import { eq, and } from 'drizzle-orm'
import { useDb } from '../../../../db'
import { orgs, approvalRequests, principals } from '../../../../db/schema'
import { threadTail } from '../../../../utils/agent-messages'

const requester = { id: principals.id, name: principals.name, kind: principals.kind }

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    const [row] = await db
      .select({
        id: approvalRequests.id, kind: approvalRequests.kind, status: approvalRequests.status,
        payload: approvalRequests.payload, decidedAt: approvalRequests.decidedAt,
        decisionReason: approvalRequests.decisionReason, createdAt: approvalRequests.createdAt,
        requestedBy: { id: requester.id, name: requester.name, kind: requester.kind },
      })
      .from(approvalRequests)
      .leftJoin(principals, eq(principals.id, approvalRequests.requestedBy))
      .where(and(eq(approvalRequests.id, event.context.params!.id as string), eq(approvalRequests.orgId, org.id)))
    if (!row) throw createError({ status: 404 })
    const threadId = (row.payload as { threadId?: string }).threadId
    return { ...row, thread: threadId ? await threadTail(db, org.id, threadId) : [] }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
