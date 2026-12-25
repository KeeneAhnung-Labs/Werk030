<script setup lang="ts">
import { CalendarDays, ExternalLink } from 'lucide-vue-next'
import type { Summary } from '#shared/summary'

const slug = useRoute().params.slug as string
useHead({ title: 'Friday summary' })

const { data, failed, pending, refresh } = await useApi<{ summary: Summary | null }>(`/api/orgs/${slug}/summary`)
const summary = computed(() => data.value?.summary)
const facts = computed(() => summary.value?.facts)
const usd = (n: number) => `$${n.toFixed(2)}`
const used = (b: { spentUsd: number; limitUsd: number }) => (b.limitUsd > 0 ? Math.round((b.spentUsd / b.limitUsd) * 100) : 0)
</script>

<template>
  <div class="max-w-3xl mx-auto px-4 py-6 md:px-6 space-y-6">
    <div>
      <h1 class="text-xl font-semibold tracking-tight">Friday summary</h1>
      <p v-if="facts" class="mt-1 text-sm text-muted-foreground">{{ facts.from }} to {{ facts.to }}</p>
    </div>

    <USkeleton v-if="pending" class="h-40 w-full rounded-xl" aria-label="Loading the summary" />
    <FactoryLoadError v-else-if="failed" what="the summary" @retry="refresh" />
    <FactoryState v-else-if="!summary || !facts" :icon="CalendarDays" title="No summary yet"
      hint="Hire a summary agent, then add a routine of the type Friday summary. The first one arrives the next Friday.">
      <UButton size="sm" variant="outline" :to="`/orgs/${slug}/routines`">Open routines</UButton>
    </FactoryState>

    <template v-else>
      <FactoryOutsideRequest v-if="summary.outside_request" :text="summary.outside_request" />
      <section class="space-y-2 rounded-lg border border-border bg-card p-4 text-sm">
        <template v-if="summary.text">
          <h2 class="break-words text-base font-semibold">{{ summary.headline }}</h2>
          <p class="whitespace-pre-wrap break-words">{{ summary.text }}</p>
          <p class="text-xs text-muted-foreground">Written by the summary agent. The lists and figures below come from the records.</p>
        </template>
        <p v-else class="text-muted-foreground">The summary agent wrote no text this week. The lists and figures below are complete.</p>
      </section>

      <section aria-labelledby="shipped-title" class="space-y-3">
        <h2 id="shipped-title" class="text-base font-semibold">Shipped ({{ facts.shipped.length }})</h2>
        <p v-if="!facts.shipped.length" class="text-sm text-muted-foreground">No pull request was merged.</p>
        <ul v-else class="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          <li v-for="s in facts.shipped" :key="s.cardId" class="space-y-2 px-4 py-2 text-sm">
            <a :href="s.url" target="_blank" rel="noopener noreferrer" class="flex min-h-11 items-center gap-1.5 break-words font-medium text-primary underline">
              {{ s.title }} <ExternalLink class="size-3.5 shrink-0" aria-hidden="true" />
            </a>
            <!-- Two per change: the pull request has the rest -->
            <div v-if="s.screenshots" class="grid gap-2 pb-2 sm:grid-cols-2">
              <img v-for="n in Math.min(s.screenshots, 2)" :key="n" :src="`/api/orgs/${slug}/cards/${s.cardId}/screenshots/${n - 1}`" :alt="`Screenshot ${n} of ${s.title}`"
                width="640" height="400" loading="lazy" class="aspect-[16/10] w-full rounded-md border border-border object-contain">
            </div>
          </li>
        </ul>
      </section>

      <section aria-labelledby="blocked-title" class="space-y-3">
        <h2 id="blocked-title" class="text-base font-semibold">Blocked ({{ facts.blocked.length }})</h2>
        <p v-if="!facts.blocked.length" class="text-sm text-muted-foreground">Nothing was waiting for a person.</p>
        <ul v-else class="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          <li v-for="(b, i) in facts.blocked" :key="i" class="px-4 py-3 text-sm">
            <a v-if="b.url" :href="b.url" target="_blank" rel="noopener noreferrer" class="inline-flex min-h-11 items-center break-words font-medium text-primary underline">{{ b.title }}</a>
            <p v-else class="break-words font-medium">{{ b.title }}</p>
            <p class="break-words text-muted-foreground">{{ b.why }}, {{ b.days === 0 ? 'since today' : b.days === 1 ? 'for 1 day' : `for ${b.days} days` }}</p>
          </li>
        </ul>
      </section>

      <section aria-labelledby="spend-title" class="space-y-3">
        <h2 id="spend-title" class="text-base font-semibold">Spend</h2>
        <dl class="divide-y divide-border rounded-xl border border-border bg-card text-sm [&>div]:flex [&>div]:justify-between [&>div]:gap-4 [&>div]:px-4 [&>div]:py-3 [&_dd]:text-right [&_dd]:tabular-nums">
          <div><dt>Last 7 days</dt><dd class="font-medium">{{ usd(facts.spentUsd) }}</dd></div>
          <div v-for="(b, i) in facts.budgets" :key="i">
            <dt><span class="capitalize">{{ b.period }}</span> budget</dt>
            <dd :class="used(b) >= 100 ? 'text-error' : ''">{{ usd(b.spentUsd) }} of {{ usd(b.limitUsd) }} ({{ used(b) }}%)</dd>
          </div>
        </dl>
        <p v-if="!facts.budgets.length" class="text-sm text-muted-foreground">This organization has no budget.</p>
      </section>
    </template>
  </div>
</template>
