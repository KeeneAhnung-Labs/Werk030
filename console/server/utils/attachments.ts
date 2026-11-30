import { z } from 'zod'
import { attachmentError } from '../../shared/attachments'

export const attachmentsSchema = z.array(z.object({ name: z.string(), content: z.string() }))
  .default([])
  .superRefine((files, ctx) => {
    const message = attachmentError(files)
    if (message) ctx.addIssue({ code: z.ZodIssueCode.custom, message })
  })
