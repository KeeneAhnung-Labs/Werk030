<script setup lang="ts">
import type { Component } from 'vue'
defineProps<{ icon: Component; title: string; hint?: string }>()
</script>

<template>
  <div class="flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-6 py-12 text-center">
    <component :is="icon" class="size-8 text-muted" aria-hidden="true" />
    <div class="space-y-1">
      <p class="text-sm font-medium">{{ title }}</p>
      <p v-if="hint" class="text-xs text-muted-foreground max-w-sm">{{ hint }}</p>
    </div>
    <slot />
  </div>
</template>
