<script setup lang="ts">
import { Check, PackageCheck } from 'lucide-vue-next'

const route = useRoute()
const slug = route.params.slug as string
useHead({ title: 'Aceptar entrega' })

interface Approval { id: string; taskId: string; payload: { ac_checklist?: string[]; screenshots?: string[]; preview_url?: string } }
const { data, failed, pending, refresh } = await useApi<Approval[]>(`/api/orgs/${slug}/approvals?kind=business-acceptance&status=pending`)
const approval = computed(() => data.value?.find(a => a.taskId === route.params.id))
const payload = computed(() => approval.value?.payload ?? {})
// Only web links: the payload is written by an agent
const previewUrl = computed(() => (/^https?:\/\//.test(payload.value.preview_url ?? '') ? payload.value.preview_url : undefined))

const reason = ref('')
const showReason = ref(false)
const { busy, run } = useAction()

async function decide(decision: 'accepted' | 'sent-back') {
  if (decision === 'sent-back' && (!showReason.value || !reason.value.trim())) { showReason.value = true; return }
  const id = approval.value?.id
  if (!id) return
  const ok = await run(() => $fetch(`/api/me/approvals/${id}/decide`, { method: 'POST', body: { decision, reason: reason.value.trim() || undefined } }),
    'No se guardó tu decisión', 'Decisión guardada')
  if (ok) await navigateTo('/me/inbox')
}
</script>

<template>
  <div class="max-w-2xl mx-auto px-4 py-6 md:px-6 space-y-6" lang="es-419">
    <h1 class="text-xl font-semibold tracking-tight">Aceptar entrega</h1>

    <USkeleton v-if="pending" class="h-40 w-full rounded-xl" aria-label="Cargando la entrega" />
    <StLoadError v-else-if="failed" what="the delivery" @retry="refresh" />
    <StState v-else-if="!approval" :icon="PackageCheck" title="No hay entregas pendientes" hint="Esta tarea no tiene una entrega esperando tu decisión." />

    <template v-else>
      <section v-if="payload.ac_checklist?.length" class="space-y-2">
        <h2 class="text-sm font-semibold">Criterios de aceptación</h2>
        <ul class="space-y-1 text-sm">
          <li v-for="(item, i) in payload.ac_checklist" :key="i" class="flex gap-2"><Check class="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" /> {{ item }}</li>
        </ul>
      </section>
      <section v-if="payload.screenshots?.length" class="space-y-2">
        <h2 class="text-sm font-semibold">Evidencia</h2>
        <div class="grid gap-2 sm:grid-cols-2">
          <img v-for="(url, i) in payload.screenshots" :key="i" :src="url" :alt="`Captura ${i + 1} de la entrega`" width="640" height="400"
            class="aspect-[16/10] w-full rounded-md border border-border object-contain bg-card">
        </div>
      </section>
      <p v-if="previewUrl">
        <a :href="previewUrl" target="_blank" rel="noopener noreferrer" class="inline-flex items-center text-sm font-medium text-primary underline">Abrir vista previa</a>
      </p>
      <UFormGroup v-if="showReason" label="Motivo para devolver" required help="Explica qué falta y vuelve a pulsar «Devolver».">
        <UTextarea v-model="reason" :rows="3" autofocus />
      </UFormGroup>
      <div class="flex flex-wrap gap-3">
        <UButton size="lg" color="success" :loading="busy" @click="decide('accepted')">Aceptar</UButton>
        <UButton size="lg" color="error" variant="outline" :disabled="busy || (showReason && !reason.trim())" @click="decide('sent-back')">Devolver con motivo</UButton>
      </div>
    </template>
  </div>
</template>
