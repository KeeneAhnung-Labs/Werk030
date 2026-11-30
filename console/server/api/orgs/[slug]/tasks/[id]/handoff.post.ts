// Typed handoff: all 4 fields required (FNFR-96 ≥95% completeness)
import { eq, and, sql } from 'drizzle-orm'
import { z } from 'zod'
import { useDb } from '../../../../../db'
import { tasks, orgs, activity, cards, repoLinks, principals } from '../../../../../db/schema'
import { getInstallationToken } from '../../../../../utils/github-token'

const body = z.object({
  done: z.string().min(1),
  evidence: z.string().min(1),
  left: z.string().min(1),
  nextActorRole: z.string().min(1),
})

export default defineEventHandler(async (event) => {
  const session = event.context.session
  if (!session) throw createError({ status: 401 })
  const data = await readBody(event)
  const parsed = body.safeParse(data)
  if (!parsed.success) throw createError({ status: 422, message: parsed.error.message })
  try {
    const db = useDb()
    const [org] = await db.select({ id: orgs.id }).from(orgs).where(eq(orgs.slug, event.context.params!.slug as string))
    if (!org) throw createError({ status: 404 })

    const taskId = event.context.params!.id as string
    const [task] = await db.select().from(tasks).where(and(eq(tasks.id, taskId), eq(tasks.orgId, org.id)))
    if (!task) throw createError({ status: 404 })

    // Determine actor role for the handoff comment
    const [actor] = await db.select({ agentRole: principals.agentRole, name: principals.name })
      .from(principals).where(eq(principals.id, session.principalId))
    const actorLabel = actor?.agentRole ?? 'agent'

    await db.update(tasks)
      .set({ handoff: parsed.data, status: 'done', updatedAt: sql`now()` })
      .where(eq(tasks.id, taskId))

    await db.insert(activity).values({
      orgId: org.id, actorId: session.principalId,
      action: 'task.handoff', targetType: 'task', targetId: taskId,
      detail: parsed.data,
    })

    // Post GitHub comment on linked issue (FNFR-96, FBR-48)
    const [card] = task.cardId ? await db.select({ githubNumber: cards.githubNumber, repoLinkId: cards.repoLinkId })
      .from(cards).where(eq(cards.id, task.cardId)) : []
    if (card) {
      const [repoLink] = await db.select({ repo: repoLinks.repo, githubInstallationId: repoLinks.githubInstallationId })
        .from(repoLinks).where(eq(repoLinks.id, card.repoLinkId))
      if (repoLink) {
        const comment = `[${actorLabel}] [handoff]\n**Done:** ${parsed.data.done}\n**Evidence:** ${parsed.data.evidence}\n**Left:** ${parsed.data.left}\n**Next:** @${parsed.data.nextActorRole}`
        try {
          const token = await getInstallationToken(repoLink.githubInstallationId)
          await $fetch(`https://api.github.com/repos/${repoLink.repo}/issues/${card.githubNumber}/comments`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: { body: comment },
          })
        } catch { /* non-fatal: handoff is recorded in DB */ }
      }
    }

    return { handoff: parsed.data }
  } catch (err: unknown) {
    if ((err as { statusCode?: number }).statusCode) throw err
    return { _degraded: true }
  }
})
