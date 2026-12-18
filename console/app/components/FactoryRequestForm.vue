<script setup lang="ts">
// Shared shell of the Business and Marketing request forms.
import { CheckCircle2, ExternalLink, FileText, GitBranch, Send, X } from 'lucide-vue-next'
import { MAX_CHARS, MAX_FILES, attachmentError, type Attachment } from '../../shared/attachments'

const props = defineProps<{ title: string; description: string; endpoint: 'business' | 'marketing'; form: Record<string, unknown> }>()
const slug = useRoute().params.slug as string

const { data: repos, failed, pending, refresh } = await useApi<Array<{ repo: string }>>(`/api/orgs/${slug}/repos`)
const repoOptions = computed(() => (repos.value ?? []).map(r => ({ label: r.repo, value: r.repo })))

interface Filed { issueUrl: string; issueNumber: number; taskId: string | null }
const result = ref<Filed | null>(null)
const sending = ref(false)
const error = ref('')

const files = ref<Attachment[]>([])
const fileError = ref('')
// remounting the file input clears it, so the same file can be chosen again
const picks = ref(0)

async function pick(list: FileList | null) {
  const chosen = [...(list ?? [])]
  picks.value++
  if (!chosen.length) return
  // do not read huge files into memory: UTF-8 uses at most 4 bytes per character
  if (chosen.reduce((n, f) => n + f.size, 0) > MAX_CHARS * 4) {
    fileError.value = 'The files are too large.'
    return
  }
  const next = [...files.value, ...await Promise.all(chosen.map(async f => ({ name: f.name, content: await f.text() })))]
  fileError.value = attachmentError(next) ?? ''
  if (!fileError.value) files.value = next
}

function drop(index: number) {
  files.value = files.value.filter((_, i) => i !== index)
  fileError.value = ''
}

async function submit() {
  error.value = ''
  sending.value = true
  try {
    const created = await $fetch<Partial<Filed>>(`/api/orgs/${slug}/requests/${props.endpoint}`, { method: 'POST', body: { ...props.form, attachments: files.value } })
    if (!created.issueUrl) throw new Error('degraded')
    result.value = created as Filed
  } catch (e) {
    error.value = (e as { data?: { message?: string } }).data?.message ?? 'The request was not sent. Try again.'
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div class="max-w-lg mx-auto px-4 py-6 md:px-6 space-y-6">
    <div>
      <h1 class="text-xl font-semibold tracking-tight">{{ title }}</h1>
      <p class="mt-1 text-sm text-muted-foreground">{{ description }}</p>
    </div>

    <USkeleton v-if="pending" class="h-64 w-full rounded-xl" aria-label="Loading repositories" />
    <FactoryLoadError v-else-if="failed" what="repositories" @retry="refresh" />
    <FactoryState v-else-if="result" :icon="CheckCircle2" title="Request sent"
      :hint="result.taskId ? 'The spec agent is turning it into cards. The approver gets them in their inbox.' : 'It is a GitHub issue now, but no spec agent is free to turn it into cards. Hire or resume one, then press Start on the card.'">
      <UButton :to="result.issueUrl" target="_blank" variant="outline" size="sm">
        <ExternalLink class="size-3.5" aria-hidden="true" /> View issue #{{ result.issueNumber }}
      </UButton>
    </FactoryState>
    <FactoryState v-else-if="!repoOptions.length" :icon="GitBranch" title="Link a repository first" hint="Requests are created as issues in a linked repository.">
      <UButton size="sm" variant="outline" :to="`/orgs/${slug}/repos`">Go to repositories</UButton>
    </FactoryState>

    <form v-else class="space-y-5" @submit.prevent="submit">
      <UFormGroup label="Repository" required>
        <USelect :model-value="form.repo as string" :options="repoOptions" placeholder="Select a repository" required @update:model-value="form.repo = $event" />
      </UFormGroup>
      <slot />
      <UFormGroup label="Markdown files (optional)" :error="fileError || undefined"
        :help="`Up to ${MAX_FILES} files and 50,000 characters in total. Their content is posted in the GitHub issue.`">
        <UInput :key="picks" type="file" accept=".md,.markdown,text/markdown" multiple @change="pick" />
      </UFormGroup>
      <ul v-if="files.length" class="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card" aria-label="Attached files">
        <li v-for="(file, i) in files" :key="`${file.name}-${i}`" class="flex items-center gap-2 py-1 pl-3 pr-1 text-sm">
          <FileText class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate">{{ file.name }}</span>
          <span class="shrink-0 text-xs text-muted-foreground tabular-nums">{{ file.content.length.toLocaleString('en') }} characters</span>
          <UButton size="xs" variant="ghost" color="gray" :aria-label="`Remove ${file.name}`" @click="drop(i)">
            <X class="size-4" aria-hidden="true" />
          </UButton>
        </li>
      </ul>
      <p v-if="error" class="text-sm text-error" role="alert">{{ error }}</p>
      <UButton type="submit" block :loading="sending"><Send v-if="!sending" class="size-4" aria-hidden="true" /> Send request</UButton>
    </form>
  </div>
</template>
