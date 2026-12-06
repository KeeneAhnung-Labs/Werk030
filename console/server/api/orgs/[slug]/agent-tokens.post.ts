// A person mints a short-lived token for an agent they are accountable for (FADR-09 §5, D7 recommended option).
// The token names the agent, never the person, so it carries none of the person's rights (FNFR-39).
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../db'
import { activity, principals } from '../../../db/schema'
import { failClosed } from '../../../utils/agent-messages'
import { issueAgentToken } from '../../../utils/agent-token'

const body = z.object({ agentPrincipalId: z.string().uuid() })

export default defineEventHandler(async (event) => {
  const member = event.context.member // set by the org guard for a signed-in person; agents never have one
  if (!member) throw createError({ statusCode: 401 })
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 422, message: parsed.error.message })
  try {
    const db = useDb()
    const [p] = await db.select({ id: principals.id, kind: principals.kind, accountable: principals.accountableHumanId }).from(principals)
      .where(and(eq(principals.id, parsed.data.agentPrincipalId), eq(principals.orgId, member.orgId)))
    if (!p) throw createError({ statusCode: 404 })
    if (p.kind !== 'agent') throw createError({ statusCode: 422, message: 'Not an agent' })
    if (p.accountable !== member.principalId) throw createError({ statusCode: 403, message: 'You are not accountable for this agent' })
    const issued = issueAgentToken(member.orgId, p.id)
    await db.insert(activity).values({
      orgId: member.orgId, actorId: member.principalId, action: 'agent.token.issued', targetType: 'principal', targetId: p.id,
      detail: { sessionId: issued.sessionId, exp: issued.exp },
    })
    return issued
  } catch (err) {
    failClosed(err)
  }
})
