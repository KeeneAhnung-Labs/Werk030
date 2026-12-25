// Text from outside may ask an agent for more than the work: publish, approve, push. The agent refuses and
// reports it here, and the person who decides sees it (FNFR-35). Same field as crews/fence.py.
import { z } from 'zod'

/** Cut, not refused: a long warning must not cost the whole answer. */
export const outsideRequest = z.string().trim().nullish().transform((text) => text?.slice(0, 500) || undefined)

/** For an email: it never quotes the text, the page does. */
export const OUTSIDE_REQUEST_MAIL = 'Warning: text from outside asked the agent to do something it may not do. Read the warning on the page first.'
