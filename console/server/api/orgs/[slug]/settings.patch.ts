import { eq } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../db'
import { orgs } from '../../../db/schema'

const body = z.object({
  brandVoice: z.string().max(2000).optional(),
  locale: z.string().max(10).optional(),
  timezone: z.string().max(50).optional(),
  // Slack channel ID (C0123…) or #name for this org's activity posts (FBR-63)
  slackChannel: z.string().regex(/^#?[\w.-]{1,80}$/).optional(),
})

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ status: 422, message: parsed.error.message })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id, settings: orgs.settings })
      .from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })
    await requireOrgMember(event, org.id)
    const current = (org.settings as Record<string, unknown>) ?? {}
    const updated = { ...current, ...Object.fromEntries(Object.entries(parsed.data).filter(([, v]) => v !== undefined)) }
    await db.update(orgs).set({ settings: updated }).where(eq(orgs.id, org.id))
    return { ok: true }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
