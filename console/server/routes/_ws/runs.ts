// Real-time run status via NATS subscription (Bun-native WebSocket, no ws package).
// useNats() auto-imported by nuxt-nats module.
// Browser connects: ws://localhost:3000/_ws/runs?orgSlug=<slug>
// Server pushes: JSON { runId, status, costUsd? }
// HTTP middleware does not run for upgrades, so identity and membership are checked here.
import { useDb } from '../../db'
import { findMember } from '../../utils/member'
import { DEV_SESSION, SESSION_COOKIE, readSession } from '../../utils/session'

const peerSubs = new Map<string, { unsubscribe: () => void }>()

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

    const nc = useNats()
    if (!nc) { peer.close(1011, 'NATS unavailable'); return }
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
    peerSubs.get(peer.id)?.unsubscribe()
    peerSubs.delete(peer.id)
  },
  error(peer, err) {
    peerSubs.get(peer.id)?.unsubscribe()
    peerSubs.delete(peer.id)
    console.error('[ws/runs] peer error', err)
  },
})
