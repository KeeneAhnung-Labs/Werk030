<script setup lang="ts">
import { Bot, CircleDot, ExternalLink, GitPullRequest, Kanban, Play, RefreshCw } from 'lucide-vue-next'

const slug = useRoute().params.slug as string
useHead({ title: 'Cards' })

interface CardRow { id: string; title: string; url: string; kind: 'issue' | 'pr'; githubNumber: number; status: string | null; githubUpdatedAt: string | null }
const { data, failed, pending, refresh } = await useApi<CardRow[]>(`/api/orgs/${slug}/cards`)
const cards = computed(() => data.value ?? [])

const tabs = [{ key: 'all', label: 'All' }, { key: 'issue', label: 'Issues' }, { key: 'pr', label: 'Pull requests' }] as const
const filter = ref<'all' | 'issue' | 'pr'>('all')
const inTab = (key: 'all' | 'issue' | 'pr') => cards.value.filter(c => key === 'all' || c.kind === key)
const visible = computed(() => inTab(filter.value))

interface Agent { id: string; name: string; pausedAt: string | null }
const roster = await useApi<Agent[]>(`/api/orgs/${slug}/agents`)
const agentOptions = computed(() => (roster.data.value ?? []).filter(a => !a.pausedAt).map(a => ({ value: a.id, label: a.name })))
const { busy, run } = useAction()
const starting = ref<CardRow | null>(null)
const startOpen = computed({ get: () => !!starting.value, set: (open) => { if (!open) starting.value = null } })
const agentId = ref('')
async function start() {
  const card = starting.value
  if (!card || !agentId.value) return
  const ok = await run(() => $fetch(`/api/orgs/${slug}/cards/${card.id}/start`, { method: 'POST', body: { agentId: agentId.value } }),
    `Could not start #${card.githubNumber}`, `#${card.githubNumber} is queued. Follow it under Runs.`)
  if (ok) starting.value = null
}
</script>

<template>
  <div class="px-4 py-6 md:px-6 space-y-6">
    <div class="flex items-center justify-between gap-3">
      <div>
        <h1 class="text-xl font-semibold tracking-tight">Cards</h1>
        <p class="mt-0.5 text-xs text-muted-foreground">Mirrored from GitHub. Edit cards on the GitHub board.</p>
      </div>
      <UButton variant="outline" size="sm" :loading="pending" @click="refresh"><RefreshCw v-if="!pending" class="size-3.5" aria-hidden="true" /> Reload list</UButton>
    </div>

    <div class="flex gap-1 border-b border-border" role="group" aria-label="Filter cards">
      <button v-for="tab in tabs" :key="tab.key" type="button" :aria-pressed="filter === tab.key" @click="filter = tab.key"
        :class="['px-3 py-2 text-sm font-medium border-b-2 -mb-px rounded-t-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          filter === tab.key ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground']">
        {{ tab.label }} <span class="ml-1 text-xs text-muted-foreground tabular-nums">{{ failed ? NONE : inTab(tab.key).length }}</span>
      </button>
    </div>

    <USkeleton v-if="pending && !cards.length" class="h-40 w-full rounded-xl" aria-label="Loading cards" />
    <FactoryLoadError v-else-if="failed" what="cards" @retry="refresh" />
    <FactoryState v-else-if="!visible.length" :icon="Kanban" :title="cards.length ? 'No cards match this filter' : 'No cards yet'"
      :hint="cards.length ? 'Choose another filter.' : 'Cards appear after a linked repository sends its first GitHub event.'">
      <UButton v-if="!cards.length" size="sm" variant="outline" :to="`/orgs/${slug}/repos`">Check linked repositories</UButton>
    </FactoryState>

    <ul v-else class="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
      <li v-for="c in visible" :key="c.id" class="flex items-center hover:bg-accent/40">
        <a :href="c.url" target="_blank" rel="noopener noreferrer" class="flex min-w-0 flex-1 items-center gap-2 px-3 py-3 text-sm no-underline text-inherit sm:gap-3 sm:px-4">
          <span class="flex shrink-0 items-center gap-1 font-mono text-xs text-muted-foreground sm:w-16">
            <component :is="c.kind === 'pr' ? GitPullRequest : CircleDot" class="size-3.5 shrink-0" aria-hidden="true" />
            <span class="sr-only">{{ c.kind === 'pr' ? 'Pull request' : 'Issue' }}</span>#{{ c.githubNumber }}
          </span>
          <span class="line-clamp-2 min-w-0 flex-1 break-words font-medium sm:line-clamp-1">{{ c.title }}</span>
          <FactoryStatus v-if="c.status" :status="c.status" class="shrink-0" />
          <span v-else class="shrink-0 text-xs text-muted-foreground">{{ NONE }}</span>
          <span class="hidden shrink-0 text-xs text-muted-foreground sm:inline">{{ timeAgo(c.githubUpdatedAt) }}</span>
          <ExternalLink class="hidden size-3.5 shrink-0 text-muted-foreground sm:block" aria-hidden="true" />
          <span class="sr-only">Opens on GitHub</span>
        </a>
        <UButton v-if="c.kind === 'issue' && c.status === 'open'" size="sm" variant="outline" class="mr-3 shrink-0" @click="starting = c">
          <Play class="size-3.5" aria-hidden="true" /> Start<span class="sr-only"> #{{ c.githubNumber }}</span>
        </UButton>
      </li>
    </ul>

    <UModal v-model="startOpen">
      <UCard>
        <template #header><h2 class="break-words font-semibold">Start #{{ starting?.githubNumber }} {{ starting?.title }}</h2></template>
        <FactoryLoadError v-if="roster.failed.value" what="agents" @retry="roster.refresh" />
        <FactoryState v-else-if="!agentOptions.length" :icon="Bot" title="No active agent" hint="Hire or resume an agent first.">
          <UButton size="sm" :to="`/orgs/${slug}/agents`">Go to agents</UButton>
        </FactoryState>
        <form v-else class="space-y-4" @submit.prevent="start">
          <UFormGroup label="Agent" required help="The run is queued now and can be stopped under Runs.">
            <USelect v-model="agentId" :options="agentOptions" placeholder="Choose an agent" required />
          </UFormGroup>
          <div class="flex justify-end gap-2">
            <UButton color="gray" variant="ghost" @click="startOpen = false">Cancel</UButton>
            <UButton type="submit" :loading="busy" :disabled="!agentId">Start run</UButton>
          </div>
        </form>
      </UCard>
    </UModal>
  </div>
</template>
