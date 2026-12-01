<script setup lang="ts">
const open = defineModel<boolean>({ required: true })
defineProps<{ title: string; message: string; confirmLabel: string; loading?: boolean }>()
defineEmits<{ confirm: [] }>()
</script>

<template>
  <UModal v-model="open">
    <UCard>
      <template #header><h2 class="font-semibold">{{ title }}</h2></template>
      <p class="text-sm text-muted-foreground">{{ message }}</p>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton color="gray" variant="ghost" @click="open = false">Cancel</UButton>
          <UButton color="error" :loading="loading" @click="$emit('confirm')">{{ confirmLabel }}</UButton>
        </div>
      </template>
    </UCard>
  </UModal>
</template>
