<script setup lang="ts">
import { ChevronLeft, TrendingUp } from 'lucide-vue-next'

const route = useRoute()
const slug = route.params.slug as string
const id = route.params.id as string
useHead({ title: 'Agent metrics' })

interface MetricRow { week_start: string; tasks_completed: number; tasks_bounced: number; approval_rate: number | null; cost_usd: string }
const { data, failed, pending, refresh } = await useApi<{ metrics: MetricRow[] }>(`/api/orgs/${slug}/agents/${id}/metrics`)
const rows = computed(() => data.value?.metrics ?? [])

const recent = computed(() => rows.value.slice(0, 4))
const percent = (r: number | null) => (r === null ? NONE : `${Math.round(r * 100)}%`)
const rateText = (r: number | null) => (r === null ? '' : r >= 0.8 ? 'text-success' : r >= 0.5 ? 'text-warning' : 'text-error')
const summary = computed(() => {
  const rated = recent.value.filter(r => r.approval_rate !== null)
  const rate = rated.length ? rated.reduce((s, r) => s + (r.approval_rate ?? 0), 0) / rated.length : null
  return [
    { label: 'Completed', value: recent.value.reduce((s, r) => s + r.tasks_completed, 0), hint: 'tasks done', tone: '' },
    { label: 'Bounced', value: recent.value.reduce((s, r) => s + r.tasks_bounced, 0), hint: 'needed a person', tone: '' },
    { label: 'Approval rate', value: percent(rate), hint: 'approved of requested', tone: rateText(rate) },
    { label: 'Cost', value: `$${recent.value.reduce((s, r) => s + parseFloat(r.cost_usd), 0).toFixed(2)}`, hint: 'USD total', tone: '' },
  ]
})
</script>

<template>
  <div class="px-4 py-6 md:px-6 space-y-6">
    <div>
      <NuxtLink :to="`/orgs/${slug}/agents`" class="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ChevronLeft class="size-4" aria-hidden="true" /> All agents
      </NuxtLink>
      <h1 class="mt-2 text-xl font-semibold tracking-tight">Agent metrics</h1>
    </div>

    <USkeleton v-if="pending" class="h-48 w-full rounded-xl" aria-label="Loading metrics" />
    <FactoryLoadError v-else-if="failed" what="metrics" @retry="refresh" />
    <FactoryState v-else-if="!rows.length" :icon="TrendingUp" title="No metrics yet" hint="Metrics are computed weekly after the first agent run." />

    <template v-else>
      <section class="space-y-3">
        <h2 class="text-sm font-semibold">Last 4 weeks</h2>
        <dl class="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border xl:grid-cols-4">
          <div v-for="m in summary" :key="m.label" class="flex flex-col gap-1 bg-card p-4">
            <dt class="text-xs font-medium text-muted-foreground">{{ m.label }}</dt>
            <dd class="text-3xl font-semibold tabular-nums" :class="m.tone">{{ m.value }}</dd>
            <dd class="text-xs text-muted-foreground">{{ m.hint }}</dd>
          </div>
        </dl>
      </section>
      <section class="space-y-3">
        <h2 class="text-sm font-semibold">Weekly breakdown, last 12 weeks</h2>
        <div class="overflow-x-auto rounded-xl border border-border bg-card">
          <table class="w-full text-sm">
            <thead class="text-xs text-muted-foreground">
              <tr class="[&_th]:px-3 [&_th]:py-3 [&_th]:font-normal [&_th]:text-right [&_th:first-child]:text-left">
                <th scope="col">Week</th><th scope="col">Completed</th><th scope="col">Bounced</th><th scope="col">Approval rate</th><th scope="col">Cost</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in rows" :key="r.week_start" class="border-t border-border tabular-nums [&_td]:px-3 [&_td]:py-2.5 [&_td]:text-right [&_td:first-child]:text-left">
                <td class="text-muted-foreground">{{ r.week_start }}</td><td class="font-medium">{{ r.tasks_completed }}</td><td>{{ r.tasks_bounced }}</td>
                <td :class="rateText(r.approval_rate)">{{ percent(r.approval_rate) }}</td><td>${{ parseFloat(r.cost_usd).toFixed(4) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </div>
</template>
