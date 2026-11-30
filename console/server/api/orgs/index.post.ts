import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../db'
import { activity, memberships, orgs, principals } from '../../db/schema'
import { isUniqueViolation } from '../../utils/db-errors'

const body = z.object({ slug: z.string().min(2).max(60).regex(/^[a-z0-9-]+$/), name: z.string().min(1).max(120) })

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })

  const data = await readBody(event)
  const parsed = body.safeParse(data)
  if (!parsed.success) throw createError({ status: 422, message: parsed.error.message })

  try {
    const db = useDb()

    const org = await db.transaction(async (tx) => {
      const [o] = await tx.insert(orgs).values(parsed.data).returning()
      if (!o) throw new Error('org insert returned no row')

      // One human principal per person; later orgs reuse it
      const [existing] = await tx.select({ id: principals.id }).from(principals)
        .where(and(eq(principals.zitadelId, session.zitadelId), eq(principals.kind, 'human'))).limit(1)
      let principalId = existing?.id
      if (!principalId) {
        const [p] = await tx.insert(principals).values({
          orgId: o.id, kind: 'human',
          name: session.name || session.email,
          email: session.email || null,
          zitadelId: session.zitadelId,
        }).returning()
        if (!p) throw new Error('principal insert returned no row')
        principalId = p.id
      }

      await tx.insert(memberships).values({ principalId, orgId: o.id, role: 'owner' })
      await tx.insert(activity).values({
        orgId: o.id, actorId: principalId,
        action: 'org.created', targetType: 'org', targetId: o.id,
        detail: { name: o.name, slug: o.slug },
      })

      return o
    })

    return org
  } catch (err: unknown) {
    if (isUniqueViolation(err)) throw createError({ status: 409, message: 'Slug already taken' })
    console.error('[orgs.create]', err)
    throw createError({ status: 500, message: 'Failed to create org' })
  }
})
