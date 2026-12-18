// Real-time run status via NATS subscription.
// Browser connects: ws://localhost:3000/_ws/runs?orgSlug=<slug>
// Server pushes: JSON { runId, status, costUsd? }
// HTTP middleware does not run for upgrades, so identity and membership are checked here.
import { connect, type NatsConnection } from '@nats-io/transport-node'
import { useDb } from '../../db'
import { findMember } from '../../utils/member'
import { DEV_SESSION, SESSION_COOKIE, readSession } from '../../utils/session'

const peerSubs = new Map<string, { unsubscribe: () => void }>()
const left = new WeakSet<object>() // peers that closed while open() was still working

// NATS_URL is read at run time: the address in the nuxt-nats config is fixed when the app is built
let nats: Promise<NatsConnection> | null = null
function natsConnection(): Promise<NatsConnection> {
  nats ??= connect({ servers: process.env.NATS_URL ?? 'nats://localhost:4222', maxReconnectAttempts: -1, timeout: 2000 })
    .catch((err: unknown) => { nats = null; throw err })
  return nats
}

export default defineWebSocketHandler({
  async open(peer) {
    const url = peer.request?.url ?? (peer as unknown as { url: string }).url ?? ''
    const slug = new URL(url, 'http://localhost').searchParams.get('orgSlug')
    if (!slug) { peer.close(1008, 'orgSlug required'); return }

    const header = (peer.request?.headers as Headers | undefined)?.get('cookie') ?? ''
    const value = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`).exec(header)?.[1]
    const raw = value ? decodeURIComponent(value) : null
    const secret = process.env.SESSION_SECRET || useRuntimeConfig().sessionSecret
    const session = (raw ? await readSession(raw, secret) : null) ?? (import.meta.dev ? DEV_SESSION : null)
    const member = session ? await findMember(useDb(), session.zitadelId, { slug }) : null
    if (!member) { peer.close(1008, 'not allowed'); return }

    const nc = await natsConnection().catch(() => null)
    if (!nc) { peer.close(1011, 'NATS unavailable'); return }
    if (left.has(peer)) return
    // org id comes from the database, so a client cannot subscribe with wildcards
    const sub = nc.subscribe(`factory.run.status.${member.orgId}.>`)
    peerSubs.set(peer.id, { unsubscribe: () => sub.unsubscribe() })
    ;(async () => {
      for await (const msg of sub) {
        try { peer.send(msg.string()) } catch { sub.unsubscribe(); break }
      }
    })()
  },
  close(peer) {
    left.add(peer)
    peerSubs.get(peer.id)?.unsubscribe()
    peerSubs.delete(peer.id)
  },
  error(peer, err) {
    peerSubs.get(peer.id)?.unsubscribe()
    peerSubs.delete(peer.id)
    console.error('[ws/runs] peer error', err)
  },
})
