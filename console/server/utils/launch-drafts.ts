// The launch agent's answer: four drafts, or the one thing it needs to know. Same shape as crews/crews/launch.py, checked again here (FNFR-91).
import { z } from 'zod'
import { outsideRequest } from '../../shared/outside-request'

const text = z.string().trim().min(1).max(8000)
export const launchDrafts = z.object({ release_note: text, changelog: text, social_post: text, customer_message: text })
export type LaunchDrafts = z.infer<typeof launchDrafts>

const answer = z.object({ drafts: launchDrafts.nullish(), needs_info: text.nullish(), outside_request: outsideRequest })
  .refine((a) => !a.drafts !== !a.needs_info, 'drafts or needs_info: exactly one')

export function readLaunchAnswer(raw: string): z.infer<typeof answer> {
  let json: unknown
  try { json = JSON.parse(raw) } catch { /* refused below */ }
  const parsed = answer.safeParse(json)
  if (!parsed.success) throw new Error('the launch agent\'s answer is not in the draft format')
  return parsed.data
}
