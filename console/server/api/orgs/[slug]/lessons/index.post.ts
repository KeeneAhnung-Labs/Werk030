import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../../db'
import { orgs, lessons } from '../../../../db/schema'

const body = z.object({
  kind: z.enum(['success', 'failure', 'insight', 'warning']),
  title: z.string().min(3).max(200),
  body: z.string().min(10).max(5000),
  tags: z.array(z.string().max(40)).max(10).default([]),
  runId: z.string().uuid().optional(),
})

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ status: 422, message: parsed.error.message })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs)
      .where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    await requireOrgMember(event, org.id)
    const [row] = await db.insert(lessons).values({
      orgId: org.id, authorId: session.principalId, ...parsed.data,
    }).returning()
    return row
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
