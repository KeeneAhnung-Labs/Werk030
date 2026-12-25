// The Friday summary as it is stored with its task and shown on the page (FBR-42). The figures come from the database, the text from an agent.
export interface SummaryFacts {
  from: string
  to: string
  shipped: Array<{ cardId: string; title: string; url: string; screenshots: number }>
  blocked: Array<{ title: string; url?: string; why: string; days: number }>
  spentUsd: number
  budgets: Array<{ period: string; spentUsd: number; limitUsd: number }>
}
export interface Summary { facts: SummaryFacts; headline?: string; text?: string; outside_request?: string }
