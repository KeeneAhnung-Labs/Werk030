<script setup lang="ts">
import { Kanban, ExternalLink, RefreshCw } from 'lucide-vue-next'

const slug = useRoute().params.slug as string
useHead({ title: 'Cards' })

interface CardRow { id: string; title: string; url: string; kind: 'issue' | 'pr'; githubNumber: number; status: string | null; githubUpdatedAt: string | null }
const { data, failed, pending, refresh } = await useApi<CardRow[]>(`/api/orgs/${slug}/cards`)
const cards = computed(() => data.value ?? [])

const tabs = [{ key: 'all', label: 'All' }, { key: 'issue', label: 'Issues' }, { key: 'pr', label: 'Pull requests' }] as const
const filter = ref<'all' | 'issue' | 'pr'>('all')
const inTab = (key: 'all' | 'issue' | 'pr') => cards.value.filter(c => key === 'all' || c.kind === key)
const visible = computed(() => inTab(filter.value))
const STATUS_TEXT: Record<string, string> = { open: 'text-success', closed: 'text-muted-foreground', merged: 'text-primary' }
</script>

<template>
  <div class="px-4 py-6 md:px-6 space-y-6">
    <div class="flex items-center justify-between gap-3">
      <div>
        <h1 class="text-xl font-semibold tracking-tight">Cards</h1>
        <p class="mt-0.5 text-xs text-muted-foreground">Mirrored from GitHub. Edit cards on the GitHub board.</p>
      </div>
      <UButton variant="outline" size="sm" :loading="pending" @click="refresh"><RefreshCw class="size-3.5" aria-hidden="true" /> Reload list</UButton>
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
      <li v-for="c in visible" :key="c.id">
        <a :href="c.url" target="_blank" rel="noopener noreferrer" class="flex items-center gap-3 px-4 py-3 text-sm no-underline text-inherit hover:bg-accent/40">
          <span class="w-14 shrink-0 font-mono text-xs text-muted-foreground">{{ c.kind === 'pr' ? 'PR ' : '#' }}{{ c.githubNumber }}</span>
          <span class="min-w-0 flex-1 truncate font-medium">{{ c.title }}</span>
          <span class="shrink-0 text-xs capitalize" :class="STATUS_TEXT[c.status ?? ''] ?? 'text-muted-foreground'">{{ c.status ?? NONE }}</span>
          <span class="hidden shrink-0 text-xs text-muted-foreground sm:inline">{{ timeAgo(c.githubUpdatedAt) }}</span>
          <ExternalLink class="size-3.5 shrink-0 text-muted-foreground" aria-label="Opens on GitHub" />
        </a>
      </li>
    </ul>
  </div>
</template>
