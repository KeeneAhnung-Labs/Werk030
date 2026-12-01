<script setup lang="ts">
useHead({ title: 'New organization' })

const saving = ref(false)
const error = ref('')
const form = reactive({ name: '', slug: '' })

function autoSlug() {
  // strip accents first, so "Café Niño" becomes "cafe-nino"
  form.slug = form.name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}
watch(() => form.name, autoSlug)

async function create() {
  error.value = ''
  saving.value = true
  try {
    const org = await $fetch<{ slug?: string }>('/api/orgs', { method: 'POST', body: form })
    if (!org.slug) throw new Error('degraded')
    await navigateTo(`/orgs/${org.slug}`)
  } catch (e) {
    error.value = errorMessage(e)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UContainer class="py-12 max-w-md space-y-6">
    <div>
      <h1 class="text-xl font-semibold tracking-tight">New organization</h1>
      <p class="mt-1 text-sm text-muted-foreground">Each organization is isolated, with its own agents, budgets and audit log.</p>
    </div>

    <form class="space-y-4" @submit.prevent="create">
      <UFormGroup label="Name" required>
        <UInput v-model="form.name" placeholder="Your organization name" autofocus required />
      </UFormGroup>
      <UFormGroup label="Slug" help="Used in web addresses. Lowercase letters, numbers and hyphens." required>
        <UInput v-model="form.slug" placeholder="your-organization" class="font-mono" pattern="[a-z0-9\-]+" minlength="2" required />
      </UFormGroup>
      <p v-if="form.slug" class="text-xs text-muted-foreground">Console address: <span class="font-mono">/orgs/{{ form.slug }}</span></p>
      <p v-if="error" class="text-sm text-error" role="alert">{{ error }}</p>
      <div class="flex gap-2 pt-1">
        <UButton type="submit" :loading="saving" :disabled="!form.name || !form.slug">Create organization</UButton>
        <UButton variant="ghost" color="gray" to="/orgs">Cancel</UButton>
      </div>
    </form>
  </UContainer>
</template>
