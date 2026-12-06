// An agent sends a typed message (FBR-64, FADR-09 §1). Agent token only: people cannot send as an agent.
import { useDb } from '../../../../db'
import { sendBody } from '../../../../utils/agent-message-rules'
import { failClosed, sendAgentMessage } from '../../../../utils/agent-messages'

export default defineEventHandler(async (event) => {
  const me = event.context.agentMember
  if (!me) throw createError({ statusCode: 401 })
  const parsed = sendBody.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 422, message: parsed.error.message })
  try {
    return await sendAgentMessage(useDb(), me, parsed.data)
  } catch (err) {
    failClosed(err)
  }
})
