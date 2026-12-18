<script setup lang="ts">
// Approval rows often share a task title; the shape says which decision each one asks for
import { FileCheck, GitMerge, Megaphone, MessageCircleQuestion, PackageCheck, ShieldCheck } from 'lucide-vue-next'
import type { Component } from 'vue'

const ICONS: Record<string, Component> = {
  'spec-approval': FileCheck, 'business-acceptance': PackageCheck, 'launch-review': Megaphone,
  'merge-human-gate': GitMerge, 'agent-ask': MessageCircleQuestion,
}
defineProps<{ kind: string }>()
</script>

<template>
  <component :is="ICONS[kind] ?? ShieldCheck" class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
</template>
