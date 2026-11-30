<script setup lang="ts">
const slug = useRoute().params.slug as string
useHead({ title: 'Settings' })

interface OrgSettings { id: string; settings: { brandVoice?: string; locale?: string; timezone?: string } }
const { data: org, failed, pending, refresh } = await useApi<OrgSettings>(`/api/orgs/${slug}/settings`)

const form = reactive({ brandVoice: '', locale: 'es-419', timezone: 'America/La_Paz' })
watch(org, (o) => {
  if (!o) return
  form.brandVoice = o.settings?.brandVoice ?? ''
  form.locale = o.settings?.locale ?? 'es-419'
  form.timezone = o.settings?.timezone ?? 'America/La_Paz'
}, { immediate: true })

const { busy, run } = useAction()
async function save() {
  if (await run(() => $fetch(`/api/orgs/${slug}/settings`, { method: 'PATCH', body: form }), 'Settings were not saved', 'Settings saved')) await refresh()
}

const LOCALES = [
  { label: 'Spanish (LatAm)', value: 'es-419' },
  { label: 'Spanish (Spain)', value: 'es' },
  { label: 'English', value: 'en' },
]
</script>

<template>
  <div class="max-w-2xl mx-auto px-4 py-6 md:px-6 space-y-6">
    <h1 class="text-xl font-semibold tracking-tight">Organization settings</h1>

    <USkeleton v-if="pending && !org" class="h-64 w-full rounded-xl" aria-label="Loading settings" />
    <StLoadError v-else-if="failed || !org" what="settings" @retry="refresh" />

    <form v-else class="space-y-6" @submit.prevent="save">
      <section class="space-y-4 rounded-lg border border-border bg-card p-4">
        <div>
          <h2 class="text-sm font-semibold">Brand voice</h2>
          <p class="mt-0.5 text-xs text-muted-foreground">Agents use this when they write copy, specs and launch content.</p>
        </div>
        <UFormGroup label="Voice and tone guidelines" help="Describe tone, vocabulary and what to avoid. Up to 2000 characters.">
          <UTextarea v-model="form.brandVoice" :rows="6" maxlength="2000" class="font-mono text-sm" />
        </UFormGroup>
      </section>
      <section class="space-y-4 rounded-lg border border-border bg-card p-4">
        <h2 class="text-sm font-semibold">Language and time</h2>
        <UFormGroup label="Language"><USelect v-model="form.locale" :options="LOCALES" /></UFormGroup>
        <UFormGroup label="Timezone" help="Used to schedule routines and reports."><UInput v-model="form.timezone" /></UFormGroup>
      </section>
      <UButton type="submit" :loading="busy">Save settings</UButton>
    </form>
  </div>
</template>
