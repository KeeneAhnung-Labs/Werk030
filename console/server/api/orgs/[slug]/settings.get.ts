import { eq } from 'drizzle-orm'
import { useDb } from '../../../db'
import { orgs } from '../../../db/schema'

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id, name: orgs.name, slug: orgs.slug, settings: orgs.settings })
      .from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    await requireOrgMember(event, org.id)
    return org
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
