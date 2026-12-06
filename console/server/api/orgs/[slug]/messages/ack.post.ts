// The agent acknowledges messages it has printed; only its own receipts change (FADR-09 §3.5).
import { z } from 'zod'
import { useDb } from '../../../../db'
import { ackMessages, failClosed } from '../../../../utils/agent-messages'

const body = z.object({ ids: z.array(z.string().uuid()).min(1).max(50) })

export default defineEventHandler(async (event) => {
  const me = event.context.agentMember
  if (!me) throw createError({ statusCode: 401 })
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 422, message: parsed.error.message })
  try {
    return await ackMessages(useDb(), me, parsed.data.ids)
  } catch (err) {
    failClosed(err)
  }
})
