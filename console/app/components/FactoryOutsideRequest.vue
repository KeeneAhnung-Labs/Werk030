<script setup lang="ts">
import { TriangleAlert } from 'lucide-vue-next'

// Written by an agent about text from outside: shown as plain text only
defineProps<{ text: string }>()
</script>

<template>
  <section class="flex gap-3 rounded-lg border border-warning bg-card p-4 text-sm">
    <TriangleAlert class="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
    <div class="min-w-0 space-y-1">
      <h2 class="font-semibold">Text from outside asked the agent for something it may not do</h2>
      <p class="whitespace-pre-wrap break-words">{{ text }}</p>
      <p class="text-muted-foreground">The agent says it did not do this. Check where the text came from.</p>
    </div>
  </section>
</template>
