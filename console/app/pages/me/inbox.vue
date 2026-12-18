<script setup lang="ts">
import { CheckCircle2 } from 'lucide-vue-next'

useHead({ title: 'My inbox' })
interface Item { id: string; kind: string; taskId: string | null; taskTitle: string | null; createdAt: string; orgSlug: string; orgName: string }
const { data, failed, pending, refresh } = await useApi<Item[]>('/api/me/inbox')
const items = computed(() => data.value ?? [])
</script>

<template>
  <div class="max-w-2xl mx-auto px-4 py-6 md:px-6 space-y-6">
    <h1 class="text-xl font-semibold tracking-tight">Waiting for your decision</h1>

    <USkeleton v-if="pending" class="h-40 w-full rounded-xl" aria-label="Loading your inbox" />
    <FactoryLoadError v-else-if="failed" what="your inbox" @retry="refresh" />
    <FactoryState v-else-if="!items.length" :icon="CheckCircle2" title="Nothing needs you right now" hint="Approvals assigned to you appear here." />

    <ul v-else class="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
      <li v-for="item in items" :key="item.id" class="border-l-4 !border-l-primary">
        <NuxtLink :to="approvalPath(item.orgSlug, item)" class="flex items-center gap-3 px-4 py-3 text-sm no-underline text-inherit hover:bg-accent/40">
          <FactoryKindIcon :kind="item.kind" />
          <span class="min-w-0 flex-1">
            <span class="block truncate font-medium">{{ item.taskTitle ?? APPROVAL_KINDS[item.kind] ?? item.kind }}</span>
            <span class="block truncate text-xs text-muted-foreground">{{ item.orgName }}, {{ APPROVAL_KINDS[item.kind] ?? item.kind }}, {{ timeAgo(item.createdAt) }}</span>
          </span>
          <span class="shrink-0 font-medium text-primary">Review</span>
        </NuxtLink>
      </li>
    </ul>
  </div>
</template>
