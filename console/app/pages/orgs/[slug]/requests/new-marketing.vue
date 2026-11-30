<script setup lang="ts">
useHead({ title: 'New marketing request' })

const form = reactive({ repo: '', type: 'content', goal: '', audience: '', deadline: '' })
const typeOptions = [
  { label: 'Landing page', value: 'landing' }, { label: 'SEO', value: 'seo' },
  { label: 'Campaign', value: 'campaign' }, { label: 'Content', value: 'content' },
]
</script>

<template>
  <FactoryRequestForm title="New marketing request" description="Agents draft the requested content." endpoint="marketing" :form="form">
    <UFormGroup label="Request type" required>
      <USelect v-model="form.type" :options="typeOptions" required />
    </UFormGroup>
    <UFormGroup label="Goal" required help="What result do you expect? At least 10 characters.">
      <UTextarea v-model="form.goal" :rows="3" minlength="10" required />
    </UFormGroup>
    <UFormGroup label="Target audience" required help="Who is it for? At least 5 characters.">
      <UInput v-model="form.audience" minlength="5" required />
    </UFormGroup>
    <UFormGroup label="Deadline" required>
      <UInput v-model="form.deadline" type="date" required />
    </UFormGroup>
  </FactoryRequestForm>
</template>
