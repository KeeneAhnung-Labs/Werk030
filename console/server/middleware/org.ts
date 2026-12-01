// Every /api/orgs/:slug route is members-only. Enforced here so a new route cannot forget it.
import { useDb } from '../db'
import { canAccess, orgSlugFromPath } from '../utils/access'
import { findMember, type Member } from '../utils/member'

declare module 'h3' {
  interface H3EventContext { member?: Member }
}

export default defineEventHandler(async (event) => {
  const slug = orgSlugFromPath(event.path ?? '')
  if (!slug) return
  const session = event.context.session
  if (!session) throw createError({ statusCode: 401 })
  let member: Member | null
  try {
    member = await findMember(useDb(), session.zitadelId, { slug })
  } catch (err) {
    console.error('[org guard]', err)
    return { _degraded: true }
  }
  // 404, not 403: outsiders must not learn which orgs exist (FNFR-31)
  if (!member) throw createError({ statusCode: 404 })
  if (!canAccess(member.role, event.method)) throw createError({ statusCode: 403 })
  session.principalId = member.principalId
  event.context.member = member
})
