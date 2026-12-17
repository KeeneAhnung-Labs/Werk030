// Workers process entry point: NATS nudge + 30 s poll (FNFR-11), graceful shutdown (FNFR-06)
import { connect } from '@nats-io/transport-node'
import { useDb } from '../server/db/index'
import { claimNextRun, executeRun } from './queue'
import { fireRoutines } from './routines'
import { pollGitHub } from './github-sync'
import { computeWeeklyMetrics } from './metrics'
import { postActivityToSlack } from './slack'

let shutdownRequested = false

async function processQueue(): Promise<void> {
  if (shutdownRequested) return  // a wake during shutdown would start a run only to lose it
  const db = useDb()
  const run = await claimNextRun(db)
  if (!run) return
  // Don't await — allows multiple concurrent runs up to the cap
  executeRun(db, run).catch((err: unknown) => {
    console.error(`[workers] run ${run.id} error:`, err instanceof Error ? err.message : err)
  })
}

async function main() {
  console.log('[workers] starting')
  const db = useDb()

  // Try NATS for fast wake; fall back to pure polling if unavailable
  let natsConnected = false
  try {
    const nc = await connect({ servers: process.env.NATS_URL ?? 'nats://localhost:4222' })
    natsConnected = true
    console.log('[workers] NATS connected')
    nc.subscribe('factory.wake', {
      callback: () => { processQueue().catch(console.error) },
    })
    // Keep poll fallback even with NATS (belt + suspenders for FNFR-21)
  } catch {
    console.warn('[workers] NATS unavailable, polling only')
  }

  // 30 s poll — covers lost NATS messages (FNFR-11)
  const pollInterval = setInterval(() => {
    processQueue().catch(console.error)
  }, 30_000)

  // Routine scheduler: check every 60 s (FBR-41, FBR-42)
  const routineInterval = setInterval(() => {
    if (!shutdownRequested) fireRoutines(db).catch(console.error)
  }, 60_000)

  // GitHub: catch what the webhook missed (FNFR-12); nothing to ask without the GitHub App
  const githubInterval = setInterval(() => {
    if (!shutdownRequested && process.env.GITHUB_APP_ID) pollGitHub(db).catch(console.error)
  }, 60_000)

  // Slack: post new activity to the org channel every 15 s (no-op without SLACK_BOT_TOKEN)
  const slackInterval = setInterval(() => {
    if (!shutdownRequested) postActivityToSlack(db).catch(console.error)
  }, 15_000)

  // Weekly metrics: check every 24 h; run on Sundays (FBR-49, FNFR-98)
  if (new Date().getDay() === 0) computeWeeklyMetrics(db).catch(console.error)
  const metricsInterval = setInterval(() => {
    if (!shutdownRequested && new Date().getDay() === 0)
      computeWeeklyMetrics(db).catch(console.error)
  }, 86_400_000)

  // Graceful shutdown: drain in-flight runs, exit within 30 s (FNFR-06)
  const shutdown = () => {
    if (shutdownRequested) return
    shutdownRequested = true
    console.log('[workers] shutting down')
    clearInterval(pollInterval)
    clearInterval(routineInterval)
    clearInterval(githubInterval)
    clearInterval(slackInterval)
    clearInterval(metricsInterval)
    // Give running work up to 28 s to finish before hard exit
    setTimeout(() => process.exit(0), 28_000)
  }
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)

  if (natsConnected) {
    // Initial drain of anything queued before this process started
    await processQueue().catch(console.error)
  }
}

main().catch((err) => { console.error('[workers] fatal:', err); process.exit(1) })
