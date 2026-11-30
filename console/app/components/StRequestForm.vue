<script setup lang="ts">
// Shared shell of the Business and Marketing request forms (es-419).
import { CheckCircle2, ExternalLink, FileText, GitBranch, X } from 'lucide-vue-next'
import { MAX_CHARS, MAX_FILES, attachmentError, type Attachment } from '../../shared/attachments'

const props = defineProps<{ title: string; description: string; endpoint: 'business' | 'marketing'; form: Record<string, unknown> }>()
const slug = useRoute().params.slug as string

const { data: repos, failed, pending, refresh } = await useApi<Array<{ repo: string }>>(`/api/orgs/${slug}/repos`)
const repoOptions = computed(() => (repos.value ?? []).map(r => ({ label: r.repo, value: r.repo })))

const result = ref<{ issueUrl: string; issueNumber: number } | null>(null)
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
    fileError.value = 'Los archivos son demasiado grandes.'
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
    const created = await $fetch<{ issueUrl?: string; issueNumber?: number }>(`/api/orgs/${slug}/requests/${props.endpoint}`, { method: 'POST', body: { ...props.form, attachments: files.value } })
    if (!created.issueUrl) throw new Error('degraded')
    result.value = created as { issueUrl: string; issueNumber: number }
  } catch (e) {
    error.value = (e as { data?: { message?: string } }).data?.message ?? 'No se pudo enviar la solicitud. Intenta de nuevo.'
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <div class="max-w-lg mx-auto px-4 py-6 md:px-6 space-y-6" lang="es-419">
    <div>
      <h1 class="text-xl font-semibold tracking-tight">{{ title }}</h1>
      <p class="mt-1 text-sm text-muted-foreground">{{ description }}</p>
    </div>

    <USkeleton v-if="pending" class="h-64 w-full rounded-xl" aria-label="Cargando repositorios" />
    <StLoadError v-else-if="failed" what="repositories" @retry="refresh" />
    <StState v-else-if="result" :icon="CheckCircle2" title="Solicitud enviada" hint="Se creó como issue en GitHub.">
      <UButton :to="result.issueUrl" target="_blank" variant="outline" size="sm">
        <ExternalLink class="size-3.5" aria-hidden="true" /> Ver issue #{{ result.issueNumber }}
      </UButton>
    </StState>
    <StState v-else-if="!repoOptions.length" :icon="GitBranch" title="Primero vincula un repositorio" hint="Las solicitudes se crean como issues en un repositorio vinculado.">
      <UButton size="sm" variant="outline" :to="`/orgs/${slug}/repos`">Ir a repositorios</UButton>
    </StState>

    <form v-else class="space-y-5" @submit.prevent="submit">
      <UFormGroup label="Repositorio" required>
        <USelect :model-value="form.repo as string" :options="repoOptions" placeholder="Seleccionar repositorio" required @update:model-value="form.repo = $event" />
      </UFormGroup>
      <slot />
      <UFormGroup label="Archivos .md (opcional)" :error="fileError || undefined"
        :help="`Hasta ${MAX_FILES} archivos y 50 000 caracteres en total. Su contenido se publica en el issue de GitHub.`">
        <UInput :key="picks" type="file" accept=".md,.markdown,text/markdown" multiple @change="pick" />
      </UFormGroup>
      <ul v-if="files.length" class="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card" aria-label="Archivos adjuntos">
        <li v-for="(file, i) in files" :key="`${file.name}-${i}`" class="flex items-center gap-2 py-1 pl-3 pr-1 text-sm">
          <FileText class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span class="min-w-0 flex-1 truncate">{{ file.name }}</span>
          <span class="shrink-0 text-xs text-muted-foreground tabular-nums">{{ file.content.length.toLocaleString('es-419') }} caracteres</span>
          <UButton size="xs" variant="ghost" color="gray" :aria-label="`Quitar ${file.name}`" @click="drop(i)">
            <X class="size-4" aria-hidden="true" />
          </UButton>
        </li>
      </ul>
      <p v-if="error" class="text-sm text-error" role="alert">{{ error }}</p>
      <UButton type="submit" block :loading="sending">Enviar solicitud</UButton>
    </form>
  </div>
</template>
