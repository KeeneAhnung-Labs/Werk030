<script setup lang="ts">
import { CheckCircle2 } from 'lucide-vue-next'

const slug = useRoute().params.slug as string
useHead({ title: 'Approvals' })

interface Approval { id: string; kind: string; status: string; taskId: string | null; taskTitle: string | null; createdAt: string }
const { data, failed, pending, refresh } = await useApi<Approval[]>(`/api/orgs/${slug}/approvals`)
const approvals = computed(() => data.value ?? [])

const tabs = [{ key: 'pending', label: 'Pending' }, { key: 'decided', label: 'Decided' }] as const
const filter = ref<'pending' | 'decided'>('pending')
const visible = computed(() => approvals.value.filter(a => (a.status === 'pending') === (filter.value === 'pending')))
const STATUS_COLOR: Record<string, BadgeColor> = {
  pending: 'warning', approved: 'success', accepted: 'success', rejected: 'error', 'sent-back': 'warning',
}
</script>

<template>
  <div class="px-4 py-6 md:px-6 space-y-6">
    <h1 class="text-xl font-semibold tracking-tight">Approvals</h1>

    <div class="flex gap-1 border-b border-border" role="group" aria-label="Filter approvals">
      <button v-for="tab in tabs" :key="tab.key" type="button" :aria-pressed="filter === tab.key" @click="filter = tab.key"
        :class="['px-3 py-2 text-sm font-medium border-b-2 -mb-px rounded-t-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          filter === tab.key ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground']">
        {{ tab.label }}
      </button>
    </div>

    <USkeleton v-if="pending" class="h-40 w-full rounded-xl" aria-label="Loading approvals" />
    <FactoryLoadError v-else-if="failed" what="approvals" @retry="refresh" />
    <FactoryState v-else-if="!visible.length" :icon="CheckCircle2"
      :title="filter === 'pending' ? 'Nothing is waiting for a decision' : 'No decisions yet'"
      hint="Agents ask for approval when they need a person to decide." />

    <ul v-else class="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
      <li v-for="a in visible" :key="a.id" :class="a.status === 'pending' ? 'border-l-4 !border-l-primary' : ''">
        <NuxtLink :to="approvalPath(slug, a)" class="flex items-center gap-3 px-4 py-3 text-sm no-underline text-inherit hover:bg-accent/40">
          <span class="min-w-0 flex-1">
            <span class="block truncate font-medium">{{ a.taskTitle ?? APPROVAL_KINDS[a.kind] ?? a.kind }}</span>
            <span class="block text-xs text-muted-foreground">{{ APPROVAL_KINDS[a.kind] ?? a.kind }}, requested {{ timeAgo(a.createdAt) }}</span>
          </span>
          <UBadge :color="STATUS_COLOR[a.status] ?? 'gray'" size="xs" variant="soft">{{ a.status }}</UBadge>
          <span v-if="a.status === 'pending'" class="shrink-0 font-medium text-primary">Review</span>
        </NuxtLink>
      </li>
    </ul>
  </div>
</template>
