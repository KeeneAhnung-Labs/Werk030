// A person answers an agent's question (FBR-60, FBR-64): the agent gets the text, and a hired agent goes on working with it.
import type { ApprovalRequest } from '../db/schema'
import type { Db } from '../db'
import { nudge, postComment, recordAnswer } from './agent-messages'
import { closeRequest } from './decide-approval'
import { resumeWithAnswer } from './start-card'

interface Asked { threadId?: string; text?: string; reason?: string }

/** `resumed`: the agent has a new run. Otherwise it reads the answer on its next pull, or in its next run on this task. */
export async function answerAsk(db: Db, req: ApprovalRequest, by: { id: string; role: string }, text: string): Promise<{ resumed: boolean }> {
  const { threadId, text: question = 'The agents did not settle this thread' } = req.payload as Asked
  const done = await db.transaction(async (tx) => {
    await closeRequest(tx, req, by.id, { status: 'answered', decisionReason: text })
    const message = threadId
      ? await recordAnswer(tx, { orgId: req.orgId, threadId, from: by.id, to: req.requestedBy, text })
      : null
    const resumed = !!req.taskId && await resumeWithAnswer(tx, {
      orgId: req.orgId, taskId: req.taskId, agentId: req.requestedBy, actorId: by.id, question, answer: text,
    })
    return { message, resumed }
  })
  // The answer is saved, so neither failure loses it
  await Promise.all([
    req.taskId && postComment(db, by.role, req.taskId, { kind: 'answer', text, links: [] }),
    done.message && nudge(req.orgId, req.requestedBy, { messageId: done.message.id, threadId: done.message.threadId, taskId: done.message.taskId }),
  ])
  return { resumed: done.resumed }
}
