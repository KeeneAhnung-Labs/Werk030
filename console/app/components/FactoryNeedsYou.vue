<script setup lang="ts">
import { ExternalLink } from 'lucide-vue-next'

const props = defineProps<{ slug: string }>()

interface Task {
  id: string; cardTitle: string | null; cardNumber: number | null; cardUrl: string | null
  handoff: { description?: string; evidence?: string; left?: string } | null
}
const { data, failed, refresh } = await useApi<Task[]>(`/api/orgs/${props.slug}/tasks?status=needs-you`)
const tasks = computed(() => data.value ?? [])
const title = (t: Task) => t.cardTitle ? `#${t.cardNumber} ${t.cardTitle}` : t.handoff?.description?.split('\n')[0] ?? 'Task without a card'
</script>

<template>
  <section v-if="failed || tasks.length" aria-labelledby="needs-title" class="space-y-3">
    <h2 id="needs-title" class="text-sm font-semibold">Needs you</h2>
    <FactoryLoadError v-if="failed" what="tasks that need you" @retry="refresh" />
    <ul v-else class="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
      <li v-for="t in tasks" :key="t.id" class="space-y-1 border-l-4 !border-l-primary px-4 py-3 text-sm">
        <p class="break-words font-medium">{{ title(t) }}</p>
        <p v-if="t.handoff?.left" class="break-words text-muted-foreground">{{ t.handoff.left }}</p>
        <details v-if="t.handoff?.evidence">
          <summary class="min-h-11 cursor-pointer py-3 font-medium text-primary">Show what the agent produced</summary>
          <p class="max-h-80 overflow-y-auto whitespace-pre-wrap break-words">{{ t.handoff.evidence }}</p>
        </details>
        <a v-if="t.cardUrl" :href="t.cardUrl" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 font-medium text-primary underline">
          Open the card <ExternalLink class="size-3.5" aria-label="Opens on GitHub" />
        </a>
      </li>
    </ul>
  </section>
</template>
