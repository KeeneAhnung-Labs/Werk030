<script setup lang="ts">
useHead({ title: 'New business request' })

const form = reactive({ repo: '', problem: '', expectedResult: '', brRef: '', approver: '', urgency: 'medium' })
const urgencyOptions = [{ label: 'Low', value: 'low' }, { label: 'Medium', value: 'medium' }, { label: 'High', value: 'high' }]
</script>

<template>
  <FactoryRequestForm title="New business request" description="An agent turns your request into work cards." endpoint="business" :form="form">
    <UFormGroup label="Problem" required help="What doesn't work, or what is missing? At least 10 characters.">
      <UTextarea v-model="form.problem" :rows="3" minlength="10" required />
    </UFormGroup>
    <UFormGroup label="Expected result" required help="What does success look like? At least 10 characters.">
      <UTextarea v-model="form.expectedResult" :rows="3" minlength="10" required />
    </UFormGroup>
    <UFormGroup label="Requirement reference" help="Optional. For example, BR-12.">
      <UInput v-model="form.brRef" />
    </UFormGroup>
    <UFormGroup label="Approver" required help="Email of the person who approves the generated cards.">
      <UInput v-model="form.approver" placeholder="name@example.com" required />
    </UFormGroup>
    <UFormGroup label="Urgency" required>
      <USelect v-model="form.urgency" :options="urgencyOptions" required />
    </UFormGroup>
  </FactoryRequestForm>
</template>
