<script setup lang="ts">
import { CircleDot, GitPullRequest, RefreshCw, Square } from 'lucide-vue-next'

const slug = useRoute().params.slug as string
useHead({ title: 'Runs' })

interface Run {
  id: string; status: string; agentName: string | null; cardTitle: string | null; cardNumber: number | null
  costUsd: string | null; startedAt: string | null; finishedAt: string | null; createdAt: string; exitState: string | null
  personName: string | null; personNickname: string | null
}
const { data, failed, pending, refresh } = await useApi<Run[]>(`/api/orgs/${slug}/runs`)
const runs = computed(() => data.value ?? [])

// a running row's duration moves between the server's updates
const now = ref(Date.now())
let tick: ReturnType<typeof setInterval> | undefined
onMounted(() => { tick = setInterval(() => { if (runs.value.some(r => r.status === 'running')) now.value = Date.now() }, 1000) })
onUnmounted(() => clearInterval(tick))

function duration(start: string | null, end: string | null, at: number): string {
  if (!start) return NONE
  const s = Math.floor(((end ? new Date(end).getTime() : at) - new Date(start).getTime()) / 1000)
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`
}

const { busy, run: act } = useAction()
const stopping = ref<Run | null>(null)
const confirmOpen = computed({ get: () => !!stopping.value, set: (open) => { if (!open) stopping.value = null } })
async function stop() {
  const target = stopping.value
  if (!target) return
  if (await act(() => $fetch(`/api/orgs/${slug}/runs/${target.id}/stop`, { method: 'POST' }), 'Could not stop the run', 'Run stopped')) {
    stopping.value = null
    await refresh()
  }
}

// Live updates over WebSocket
let ws: WebSocket | null = null
onMounted(() => {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
  ws = new WebSocket(`${proto}//${location.host}/_ws/runs?orgSlug=${slug}`)
  // useFetch data is shallow, so reload the list instead of mutating a row in place
  ws.onmessage = () => { refresh() }
})
onUnmounted(() => { ws?.close(); ws = null })
</script>

<template>
  <div class="px-4 py-6 md:px-6 space-y-6">
    <div class="flex items-center justify-between gap-3">
      <div>
        <h1 class="text-xl font-semibold tracking-tight">Runs</h1>
        <p class="mt-0.5 text-xs text-muted-foreground">The 50 most recent runs.</p>
      </div>
      <UButton variant="outline" size="sm" :loading="pending" @click="refresh"><RefreshCw v-if="!pending" class="size-3.5" aria-hidden="true" /> Reload list</UButton>
    </div>

    <USkeleton v-if="pending && !runs.length" class="h-40 w-full rounded-xl" aria-label="Loading runs" />
    <FactoryLoadError v-else-if="failed" what="runs" @retry="refresh" />
    <FactoryState v-else-if="!runs.length" :icon="CircleDot" title="No runs yet" hint="Runs appear when an agent starts a task." />

    <div v-else class="relative overflow-x-auto rounded-xl border border-border bg-card">
      <table class="pin-actions w-full text-left text-sm" aria-label="Runs">
        <thead class="text-xs text-muted-foreground">
          <tr class="[&_th]:px-3 [&_th]:py-3 [&_th]:font-normal">
            <th scope="col">Status</th><th scope="col">Task</th><th scope="col">Agent</th><th scope="col">Accountable</th><th scope="col">Started</th>
            <th scope="col">Duration</th><th scope="col">Cost</th><th scope="col"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in runs" :key="r.id" class="border-t border-border hover:bg-accent/40 [&_td]:px-3 [&_td]:py-2.5 [&_td]:align-middle">
            <td><FactoryStatus :status="r.status" /></td>
            <td class="min-w-[14rem] max-w-[16rem]">
              <span v-if="r.cardTitle" class="block truncate" :title="r.cardTitle"><span class="font-mono text-muted-foreground">#{{ r.cardNumber }}</span> {{ r.cardTitle }}</span>
              <span v-else class="text-muted-foreground">No linked card</span>
              <p v-if="r.exitState" class="mt-0.5 max-h-24 overflow-y-auto whitespace-normal break-words text-xs"
                :class="r.status === 'failed' ? 'text-error' : 'text-muted-foreground'">{{ r.exitState }}</p>
              <a v-if="pullRequestLink(r.exitState)" :href="pullRequestLink(r.exitState)" target="_blank" rel="noopener noreferrer"
                class="inline-flex items-center gap-1 text-xs font-medium text-primary underline"><GitPullRequest class="size-3.5" aria-hidden="true" />Open pull request</a>
            </td>
            <td class="text-xs text-muted-foreground">{{ r.agentName ?? NONE }}</td>
            <td class="text-xs text-muted-foreground whitespace-nowrap">
              {{ r.personName ?? NONE }}
              <span v-if="r.personNickname" class="block" title="The name on the public pull request">{{ r.personNickname }}</span>
            </td>
            <td class="text-xs text-muted-foreground" data-allow-mismatch="text">{{ timeAgo(r.startedAt, now) }}</td>
            <td class="font-mono text-xs text-muted-foreground" data-allow-mismatch="text">{{ duration(r.startedAt, r.finishedAt, now) }}</td>
            <td class="font-mono text-xs text-muted-foreground">{{ r.costUsd ? `$${parseFloat(r.costUsd).toFixed(4)}` : NONE }}</td>
            <td>
              <UButton v-if="r.status === 'running' || r.status === 'queued'" size="xs" color="error" variant="ghost" @click="stopping = r"><Square class="size-3" aria-hidden="true" /> Stop</UButton>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <FactoryConfirm v-model="confirmOpen" title="Stop this run?" message="The run is cancelled. Its worktree and branch are kept."
      confirm-label="Stop run" :loading="busy" @confirm="stop" />
  </div>
</template>
