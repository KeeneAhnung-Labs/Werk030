// Every /api/orgs/:slug route is members-only. Enforced here so a new route cannot forget it.
import { useDb } from '../db'
import { canAccess, orgSlugFromPath } from '../utils/access'
import { findAgentMember, findMember, type AgentMember, type Member } from '../utils/member'

declare module 'h3' {
  interface H3EventContext { member?: Member; agentMember?: AgentMember }
}

export default defineEventHandler(async (event) => {
  const slug = orgSlugFromPath(event.path ?? '')
  if (!slug) return
  const agent = event.context.agent
  if (agent) {
    // Agent path fails closed: a lookup error is a 503, never `200 {_degraded:true}` (RENAME-PLAN §8.2.2).
    // Role checks for what an agent may do belong to the route (FNFR-95), not to canAccess, which is for people.
    let agentMember: AgentMember | null
    try {
      agentMember = await findAgentMember(useDb(), agent, slug)
    } catch (err) {
      console.error('[org guard, agent]', err)
      throw createError({ statusCode: 503 })
    }
    if (!agentMember) throw createError({ statusCode: 404 })
    event.context.agentMember = agentMember
    return
  }
  const session = event.context.session
  if (!session) throw createError({ statusCode: 401 })
  let member: Member | null
  try {
    member = await findMember(useDb(), session.zitadelId, { slug })
  } catch (err) {
    // Who may enter is unknown, so nobody does. `_degraded` is for data, never for an access check (FNFR-31).
    console.error('[org guard]', err)
    throw createError({ statusCode: 503 })
  }
  // 404, not 403: outsiders must not learn which orgs exist (FNFR-31)
  if (!member) throw createError({ statusCode: 404 })
  if (!canAccess(member.role, event.method, event.path)) {
    throw createError({ statusCode: 403, message: `Your role here (${member.role}) can't do this. Ask the owner.` })
  }
  session.principalId = member.principalId
  event.context.member = member
})
