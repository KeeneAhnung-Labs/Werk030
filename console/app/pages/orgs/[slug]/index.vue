<script setup lang="ts">
import { Bot, CalendarDays, CircleDot, DollarSign, ShieldCheck, TrendingUp, Check, ArrowRight } from 'lucide-vue-next'

const slug = useRoute().params.slug as string
useHead({ title: 'Dashboard' })

interface Agent { id: string; pausedAt: string | null }
interface Run { id: string; status: string; model: string; agentName: string | null; createdAt: string }
interface Approval { id: string; kind: string; status: string; taskId: string | null; taskTitle: string | null; createdAt: string }
interface Stats { dailyStats: Array<{ day: string; total: number; done: number }>; totals: { total: number; done: number; finished: number }; successRate: number | null }

const base = `/api/orgs/${slug}`
const [agents, runs, approvals, spend, stats, repos, budgets, week] = await Promise.all([
  useApi<Agent[]>(`${base}/agents`),
  useApi<Run[]>(`${base}/runs`),
  useApi<Approval[]>(`${base}/approvals?status=pending`),
  useApi<{ spend_usd: number; cap_usd: number; over: boolean }>(`${base}/spend/today`),
  useApi<Stats>(`${base}/runs/stats`),
  useApi<unknown[]>(`${base}/repos`),
  useApi<unknown[]>(`${base}/budgets`),
  useApi<{ summary: { headline?: string; facts: { to: string } } | null }>(`${base}/summary`),
])

const waiting = computed(() => (approvals.data.value ?? []).filter(a => a.status === 'pending'))
const recent = computed(() => (runs.data.value ?? []).slice(0, 5))
const maxDay = computed(() => Math.max(1, ...(stats.data.value?.dailyStats.map(d => d.total) ?? [])))

// A failed count shows "n/a", never zero
const metrics = computed(() => {
  const a = agents.data.value, r = runs.data.value, s = spend.data.value, t = stats.data.value
  return [
    { label: 'Active agents', icon: Bot, to: `/orgs/${slug}/agents`, value: a ? a.filter(x => !x.pausedAt).length : NONE, hint: a ? `of ${a.length} hired` : 'Could not load', tone: '' },
    { label: 'Running now', icon: CircleDot, to: `/orgs/${slug}/runs`, value: r ? r.filter(x => x.status === 'running').length : NONE, hint: r ? `${r.filter(x => x.status === 'queued').length} queued` : 'Could not load', tone: '' },
    { label: 'Spend today', icon: DollarSign, to: `/orgs/${slug}/budgets`, value: s ? `$${s.spend_usd.toFixed(2)}` : NONE, hint: s ? `of $${s.cap_usd.toFixed(2)} daily cap` : 'Could not load', tone: s?.over ? 'text-error' : '' },
    { label: 'Success rate', icon: TrendingUp, to: `/orgs/${slug}/runs`, value: t?.successRate != null ? `${t.successRate}%` : NONE,
      hint: !t ? 'Could not load' : t.totals.finished ? `${t.totals.done} of ${t.totals.finished} finished runs, last 7 days`
        : t.totals.total ? 'No run has finished yet' : 'No runs in the last 7 days',
      tone: t?.successRate == null ? '' : t.successRate >= 80 ? 'text-success' : t.successRate >= 50 ? 'text-warning' : 'text-error' },
  ]
})

// First-run steps, shown until each one exists
const setup = computed(() => {
  if (repos.failed.value || agents.failed.value || budgets.failed.value) return []
  const steps = [
    { label: 'Link a repository', to: `/orgs/${slug}/repos`, done: !!repos.data.value?.length },
    { label: 'Hire an agent', to: `/orgs/${slug}/agents`, done: !!agents.data.value?.length },
    { label: 'Set a budget', to: `/orgs/${slug}/budgets`, done: !!budgets.data.value?.length },
  ]
  return steps.every(s => s.done) ? [] : steps
})
</script>

<template>
  <div class="px-4 py-6 md:px-6 space-y-6">
    <h1 class="text-xl font-semibold tracking-tight">Dashboard</h1>

    <FactoryNeedsYou :slug="slug" />

    <section aria-labelledby="waiting-title" class="space-y-3">
      <h2 id="waiting-title" class="text-sm font-semibold">Waiting for approval</h2>
      <FactoryLoadError v-if="approvals.failed.value" what="approvals" @retry="approvals.refresh" />
      <p v-else-if="!waiting.length" class="flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
        <ShieldCheck class="size-4" aria-hidden="true" /> Nothing is waiting for a decision.
      </p>
      <ul v-else class="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
        <li v-for="item in waiting.slice(0, 5)" :key="item.id" class="border-l-4 !border-l-primary">
          <NuxtLink :to="approvalPath(slug, item)" class="flex items-center gap-3 px-4 py-3 text-sm no-underline text-inherit hover:bg-accent/40">
            <FactoryKindIcon :kind="item.kind" />
            <span class="min-w-0 flex-1">
              <span class="block truncate font-medium">{{ item.taskTitle ?? APPROVAL_KINDS[item.kind] ?? item.kind }}</span>
              <span class="block text-xs text-muted-foreground">{{ APPROVAL_KINDS[item.kind] ?? item.kind }}, requested {{ timeAgo(item.createdAt) }}</span>
            </span>
            <span class="shrink-0 font-medium text-primary">Review</span>
          </NuxtLink>
        </li>
      </ul>
      <NuxtLink v-if="waiting.length > 5" :to="`/orgs/${slug}/approvals`" class="inline-flex items-center text-sm text-primary hover:underline">
        See all {{ waiting.length }}
      </NuxtLink>
    </section>

    <NuxtLink v-if="week.data.value?.summary" :to="`/orgs/${slug}/summary`" class="flex items-center gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm no-underline text-inherit hover:bg-accent/40">
      <CalendarDays class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      <span class="min-w-0 flex-1">
        <span class="block font-medium">Friday summary, {{ week.data.value.summary.facts.to }}</span>
        <span v-if="week.data.value.summary.headline" class="block truncate text-muted-foreground">{{ week.data.value.summary.headline }}</span>
      </span>
      <span class="shrink-0 font-medium text-primary">Read</span>
    </NuxtLink>

    <section v-if="setup.length" aria-labelledby="setup-title" class="space-y-3">
      <h2 id="setup-title" class="text-sm font-semibold">Finish setting up</h2>
      <ol class="grid gap-3 sm:grid-cols-3">
        <li v-for="step in setup" :key="step.to">
          <NuxtLink :to="step.to" class="flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-3 text-sm no-underline text-inherit hover:bg-accent/40">
            <component :is="step.done ? Check : ArrowRight" class="size-4 shrink-0" :class="step.done ? 'text-success' : 'text-primary'" aria-hidden="true" />
            <span :class="step.done ? 'text-muted-foreground' : 'font-medium'">{{ step.label }}</span>
            <span class="sr-only">{{ step.done ? '(done)' : '(to do)' }}</span>
          </NuxtLink>
        </li>
      </ol>
    </section>

    <ul class="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-border bg-border xl:grid-cols-4">
      <li v-for="m in metrics" :key="m.label" class="flex">
        <NuxtLink :to="m.to" class="flex min-w-0 flex-1 flex-col items-stretch gap-1 bg-card p-4 no-underline text-inherit hover:bg-accent">
          <span class="flex items-center justify-between gap-2 text-xs font-medium text-muted-foreground">
            {{ m.label }} <component :is="m.icon" class="size-4" aria-hidden="true" />
          </span>
          <span class="text-3xl font-semibold tabular-nums" :class="m.tone">{{ m.value }}</span>
          <span class="text-xs text-muted-foreground">{{ m.hint }}</span>
        </NuxtLink>
      </li>
    </ul>

    <div class="grid gap-6 lg:grid-cols-2">
      <section aria-labelledby="chart-title" class="min-w-0 space-y-3">
        <h2 id="chart-title" class="text-sm font-semibold">Runs per day, last 7 days</h2>
        <FactoryLoadError v-if="stats.failed.value" what="run history" @retry="stats.refresh" />
        <p v-else-if="!stats.data.value?.totals.total" class="rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
          No runs in the last 7 days.
        </p>
        <div v-else class="rounded-xl border border-border bg-card p-4">
          <ul class="flex items-end gap-2">
            <li v-for="d in stats.data.value.dailyStats" :key="d.day" class="flex flex-1 flex-col items-center gap-1">
              <span class="text-xs tabular-nums">{{ d.total }}</span>
              <span class="flex h-16 w-full flex-col-reverse gap-0.5" aria-hidden="true">
                <span v-if="d.done" class="w-full rounded-sm bg-primary" :style="{ height: `${(d.done / maxDay) * 100}%` }" />
                <span v-if="d.total > d.done" class="w-full rounded-sm bg-gray-500" :style="{ height: `${((d.total - d.done) / maxDay) * 100}%` }" />
              </span>
              <span class="text-xs text-muted-foreground">{{ d.day.slice(5) }}</span>
              <span class="sr-only">{{ d.total }} runs, {{ d.done }} done</span>
            </li>
          </ul>
          <p class="mt-3 flex gap-4 text-xs text-muted-foreground">
            <span class="flex items-center gap-1.5"><span class="size-2 rounded-sm bg-primary" />Done</span>
            <span class="flex items-center gap-1.5"><span class="size-2 rounded-sm bg-gray-500" />Failed, cancelled or still open</span>
          </p>
        </div>
      </section>

      <section aria-labelledby="recent-title" class="min-w-0 space-y-3">
        <h2 id="recent-title" class="text-sm font-semibold">Recent runs</h2>
        <FactoryLoadError v-if="runs.failed.value" what="runs" @retry="runs.refresh" />
        <p v-else-if="!recent.length" class="rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
          No runs yet. Runs appear when an agent starts a task.
        </p>
        <ul v-else class="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          <li v-for="run in recent" :key="run.id">
            <NuxtLink :to="`/orgs/${slug}/runs`" class="flex items-center gap-3 px-4 py-3 text-sm no-underline text-inherit hover:bg-accent/40">
              <FactoryStatus :status="run.status" />
              <span class="min-w-0 flex-1 truncate">{{ run.agentName ?? run.model }}</span>
              <span class="shrink-0 text-xs text-muted-foreground">{{ timeAgo(run.createdAt) }}</span>
            </NuxtLink>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
