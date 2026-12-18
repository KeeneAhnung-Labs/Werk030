<script setup lang="ts">
import { BookOpen, Plus, CheckCircle2, XCircle, Lightbulb, AlertTriangle } from 'lucide-vue-next'

const slug = useRoute().params.slug as string
useHead({ title: 'Lessons' })

type Kind = 'success' | 'failure' | 'insight' | 'warning'
interface Lesson { id: string; kind: Kind; title: string; body: string; tags: string[]; createdAt: string; authorName: string | null }
const { data, failed, pending, refresh } = await useApi<Lesson[]>(`/api/orgs/${slug}/lessons`)
const lessons = computed(() => data.value ?? [])

const KINDS: Record<Kind, { label: string; icon: typeof BookOpen; text: string; color: BadgeColor }> = {
  insight: { label: 'Insight', icon: Lightbulb, text: 'text-primary', color: 'primary' },
  success: { label: 'Success', icon: CheckCircle2, text: 'text-success', color: 'success' },
  failure: { label: 'Failure', icon: XCircle, text: 'text-error', color: 'error' },
  warning: { label: 'Warning', icon: AlertTriangle, text: 'text-warning', color: 'warning' },
}
const kindOptions = Object.entries(KINDS).map(([value, k]) => ({ value, label: k.label }))

const showForm = ref(false)
const form = reactive({ kind: 'insight' as Kind, title: '', body: '', tags: '' })
const { busy, run } = useAction()

async function submit() {
  const body = { ...form, tags: form.tags.split(',').map(t => t.trim()).filter(Boolean) }
  if (await run(() => $fetch(`/api/orgs/${slug}/lessons`, { method: 'POST', body }), 'The lesson was not saved', 'Lesson saved')) {
    showForm.value = false
    Object.assign(form, { kind: 'insight', title: '', body: '', tags: '' })
    await refresh()
  }
}
</script>

<template>
  <div class="px-4 py-6 md:px-6 space-y-6">
    <div class="flex items-center justify-between">
      <h1 class="text-xl font-semibold tracking-tight">Lessons</h1>
      <UButton size="sm" @click="showForm = true"><Plus class="size-4" aria-hidden="true" /> Add lesson</UButton>
    </div>

    <USkeleton v-if="pending && !data" class="h-40 w-full rounded-xl" aria-label="Loading lessons" />
    <FactoryLoadError v-else-if="failed" what="lessons" @retry="refresh" />
    <FactoryState v-else-if="!lessons.length" :icon="BookOpen" title="No lessons yet" hint="Record what agent runs taught you, so the next ones do better.">
      <UButton size="sm" variant="outline" @click="showForm = true">Add first lesson</UButton>
    </FactoryState>

    <ul v-else class="space-y-3">
      <li v-for="lesson in lessons" :key="lesson.id" class="flex items-start gap-3 rounded-lg border border-border bg-card p-4">
        <component :is="KINDS[lesson.kind].icon" class="mt-0.5 size-4 shrink-0" :class="KINDS[lesson.kind].text" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-sm font-medium">{{ lesson.title }}</h2>
            <UBadge :color="KINDS[lesson.kind].color" size="xs" variant="soft">{{ KINDS[lesson.kind].label }}</UBadge>
          </div>
          <p class="mt-1 whitespace-pre-line text-sm text-muted-foreground">{{ lesson.body }}</p>
          <p class="mt-2 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            <span v-for="tag in lesson.tags" :key="tag" class="rounded-md border border-border bg-muted/40 px-2 py-0.5">{{ tag }}</span>
            <span>{{ lesson.authorName ?? 'Unknown author' }}, {{ timeAgo(lesson.createdAt) }}</span>
          </p>
        </div>
      </li>
    </ul>

    <UModal v-model="showForm">
      <UCard>
        <template #header><h2 class="font-semibold">New lesson</h2></template>
        <form class="space-y-4" @submit.prevent="submit">
          <UFormGroup label="Kind"><USelect v-model="form.kind" :options="kindOptions" /></UFormGroup>
          <UFormGroup label="Title" required help="At least 3 characters."><UInput v-model="form.title" minlength="3" maxlength="200" required /></UFormGroup>
          <UFormGroup label="Details" required help="What happened and what to do differently. At least 10 characters.">
            <UTextarea v-model="form.body" :rows="4" minlength="10" maxlength="5000" required />
          </UFormGroup>
          <UFormGroup label="Tags" help="Separate with commas."><UInput v-model="form.tags" /></UFormGroup>
          <div class="flex justify-end gap-2">
            <UButton variant="ghost" color="gray" @click="showForm = false">Cancel</UButton>
            <UButton type="submit" :loading="busy">Save lesson</UButton>
          </div>
        </form>
      </UCard>
    </UModal>
  </div>
</template>
