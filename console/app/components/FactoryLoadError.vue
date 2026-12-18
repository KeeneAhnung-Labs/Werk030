<script setup lang="ts">
import { CloudOff, RefreshCw } from 'lucide-vue-next'
defineProps<{ what: string }>()
defineEmits<{ retry: [] }>()
</script>

<template>
  <div role="alert">
    <FactoryState :icon="CloudOff" :title="`Could not load ${what}`" hint="This is a loading failure, not an empty list. Try again in a moment.">
      <UButton size="sm" variant="outline" @click="$emit('retry')"><RefreshCw class="size-3.5" aria-hidden="true" /> Try again</UButton>
    </FactoryState>
  </div>
</template>
