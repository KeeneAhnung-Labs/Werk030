// What the spec agent proposes (FBR-12). Same shape as crews/crews/spec.py; checked again here, because a model wrote it.
import { z } from 'zod'
import { outsideRequest } from '../../shared/outside-request'
import { neutraliseMentions } from './mentions'

const line = z.string().trim().min(1)

export const proposedCard = z.object({
  title: line.max(200), problem: line, context: line, fix: line,
  acceptance_criteria: z.array(line).min(1), risk: line, cites: z.array(line).min(1),
})
export type ProposedCard = z.infer<typeof proposedCard>

export const proposal = z.object({
  cards: z.array(proposedCard).max(10), needs_info: z.string().nullish(), pending_decision: z.string().nullish(), outside_request: outsideRequest,
}).refine((p) => [p.cards.length, p.needs_info, p.pending_decision].filter(Boolean).length === 1, 'cards or one question')

/** The card as a GitHub issue: the sections the build lane reads (skills/factory-spec). A model wrote it, so it pings nobody. */
export function cardIssue(card: ProposedCard, request: number): { title: string; body: string } {
  const body = [
    `## Problem\n${card.problem}\nCites: ${card.cites.join(', ')}`,
    `## Context\n${card.context}`,
    `## Fix\n${card.fix}`,
    `## Acceptance Criteria\n${card.acceptance_criteria.map((c) => `- [ ] ${c}`).join('\n')}`,
    `## Risk\n${card.risk}`,
    `---\nSpec: #${request}, proposed by the spec agent. Needs a person's approval before Ready.`,
  ].join('\n\n')
  return { title: neutraliseMentions(card.title), body: neutraliseMentions(body) }
}
