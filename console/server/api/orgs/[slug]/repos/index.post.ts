import { z } from 'zod'
import { useDb } from '../../../../db'
import { activity, orgs, repoLinks } from '../../../../db/schema'
import { eq } from 'drizzle-orm'
import { requireOrgMember } from '../../../../utils/rbac'
import { isUniqueViolation } from '../../../../utils/db-errors'

const body = z.object({
  repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/),
  defaultBranch: z.string().default('main'),
  verifyCommands: z.array(z.string()).default([]),
  rulesSkill: z.string().optional(),
  protectedPaths: z.array(z.string()).default([]),
  githubInstallationId: z.number().int().positive(),
})

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const { slug } = event.context.params!
  const data = body.safeParse(await readBody(event))
  if (!data.success) throw createError({ status: 422, message: data.error.message })
  try {
    const db = useDb()
    const [org] = await db.select().from(orgs).where(eq(orgs.slug, slug as string))
    if (!org) throw createError({ status: 404 })
    await requireOrgMember(event, org.id, 'owner')
    const [link] = await db.insert(repoLinks).values({ orgId: org.id, ...data.data }).returning()
    if (!link) throw createError({ status: 500, message: 'Insert failed' })
    await db.insert(activity).values({
      orgId: org.id, actorId: session.principalId,
      action: 'repo_link.created', targetType: 'repo_link', targetId: link.id,
      detail: { repo: link.repo },
    })
    return link
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    if (isUniqueViolation(err)) throw createError({ status: 409, message: 'Repo already linked' })
    return { _degraded: true }
  }
})
