// The agent's own unread messages, oldest first, at most 20 (FADR-09 §3). Pulled by `factory messages pull`.
import { useDb } from '../../../../db'
import { failClosed, listUnread } from '../../../../utils/agent-messages'

export default defineEventHandler(async (event) => {
  const me = event.context.agentMember
  if (!me) throw createError({ statusCode: 401 })
  try {
    return await listUnread(useDb(), me)
  } catch (err) {
    failClosed(err)
  }
})
