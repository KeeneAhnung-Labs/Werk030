// Pure rules for agent messages (FADR-09): limits, who may send, the loop cap. No database, so it is unit-testable.
import { z } from 'zod'

export const MESSAGE_KINDS = ['ask', 'answer', 'blocked'] as const
export const AGENT_ROLES = ['spec-agent', 'build-agent', 'qa-agent', 'review-agent', 'launch-agent', 'marketing-agent', 'summary-agent'] as const
export const MAX_TEXT = 4000
export const MAX_LINKS = 5
/** Agent-only exchanges one thread may hold before it stops and goes to a human (own setting, not FNFR-25's card-bounce cap of 3). */
export const THREAD_EXCHANGE_CAP = 6

// Seeds the FNFR-95 role-by-action matrix for "send message". Every agent role may send in the spike.
export const AGENT_MESSAGE_SEND_ROLES: readonly string[] = AGENT_ROLES
export const canSendAgentMessage = (role: string) => AGENT_MESSAGE_SEND_ROLES.includes(role)

const httpsLink = z.string().url().max(2000).refine(u => u.startsWith('https://'), 'links must be https')

export const sendBody = z.object({
  kind: z.enum(MESSAGE_KINDS),
  to: z.union([z.object({ principalId: z.string().uuid() }), z.object({ role: z.enum(AGENT_ROLES) })]),
  taskId: z.string().uuid().optional(),
  threadId: z.string().uuid().optional(),
  text: z.string().min(1).max(MAX_TEXT),
  links: z.array(httpsLink).max(MAX_LINKS).default([]),
  clientMessageId: z.string().min(1).max(100).optional(),
}).refine(b => b.taskId || b.threadId, { message: 'taskId or threadId is required' })

export type SendBody = z.infer<typeof sendBody>

/** True when one more message would pass the cap, i.e. the thread has held fewer than the cap. */
export const threadHasRoom = (exchanges: number) => exchanges < THREAD_EXCHANGE_CAP

// Agents never act on a message: the block states facts and marks the text as data (FRN-06, FNFR-35).
export function githubComment(role: string, kind: string, text: string, links: string[]): string {
  const extra = links.length ? `\n\n${links.map(l => `<${l}>`).join('\n')}` : ''
  return `[${role}] [${kind}]\n${text}${extra}`
}
