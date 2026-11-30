<script setup lang="ts">
useHead({ title: 'Nueva solicitud de marketing' })

const form = reactive({ repo: '', type: 'content', goal: '', audience: '', deadline: '' })
const typeOptions = [
  { label: 'Landing page', value: 'landing' }, { label: 'SEO', value: 'seo' },
  { label: 'Campaña', value: 'campaign' }, { label: 'Contenido', value: 'content' },
]
</script>

<template>
  <StRequestForm title="Nueva solicitud de marketing" description="El equipo de agentes generará el contenido solicitado." endpoint="marketing" :form="form">
    <UFormGroup label="Tipo de solicitud" required>
      <USelect v-model="form.type" :options="typeOptions" required />
    </UFormGroup>
    <UFormGroup label="Objetivo" required help="¿Qué resultado esperas? Al menos 10 caracteres.">
      <UTextarea v-model="form.goal" :rows="3" minlength="10" required />
    </UFormGroup>
    <UFormGroup label="Audiencia objetivo" required help="¿A quién va dirigido? Al menos 5 caracteres.">
      <UInput v-model="form.audience" minlength="5" required />
    </UFormGroup>
    <UFormGroup label="Fecha límite" required>
      <UInput v-model="form.deadline" type="date" required />
    </UFormGroup>
  </StRequestForm>
</template>
