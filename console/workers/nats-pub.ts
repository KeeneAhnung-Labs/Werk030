import { connect } from '@nats-io/transport-node'

let _nc: Awaited<ReturnType<typeof connect>> | undefined

export async function publishRunStatus(orgId: string, runId: string, status: string, costUsd?: string): Promise<void> {
  try {
    if (!_nc) _nc = await connect({ servers: process.env.NATS_URL ?? 'nats://localhost:4222' })
    _nc.publish(`factory.run.status.${orgId}.${runId}`, JSON.stringify({ runId, status, costUsd }))
  } catch {
    // shortcut: silent degradation — run data is in DB; wire a shared nc in Phase 3.2
  }
}
