<script setup lang="ts">
useHead({ title: 'Nueva solicitud de negocio' })

const form = reactive({ repo: '', problem: '', expectedResult: '', brRef: '', approver: '', urgency: 'medium' })
const urgencyOptions = [{ label: 'Baja', value: 'low' }, { label: 'Media', value: 'medium' }, { label: 'Alta', value: 'high' }]
</script>

<template>
  <StRequestForm title="Nueva solicitud de negocio" description="El agente convertirá tu solicitud en tarjetas de trabajo." endpoint="business" :form="form">
    <UFormGroup label="Problema" required help="¿Qué no funciona o qué falta? Al menos 10 caracteres.">
      <UTextarea v-model="form.problem" :rows="3" minlength="10" required />
    </UFormGroup>
    <UFormGroup label="Resultado esperado" required help="¿Cómo se ve el éxito? Al menos 10 caracteres.">
      <UTextarea v-model="form.expectedResult" :rows="3" minlength="10" required />
    </UFormGroup>
    <UFormGroup label="Referencia BR" help="Opcional. Por ejemplo, BR-12.">
      <UInput v-model="form.brRef" />
    </UFormGroup>
    <UFormGroup label="Aprobador" required help="Correo de quien debe aprobar las tarjetas generadas.">
      <UInput v-model="form.approver" placeholder="correo@tu-empresa.com" required />
    </UFormGroup>
    <UFormGroup label="Urgencia" required>
      <USelect v-model="form.urgency" :options="urgencyOptions" required />
    </UFormGroup>
  </StRequestForm>
</template>
