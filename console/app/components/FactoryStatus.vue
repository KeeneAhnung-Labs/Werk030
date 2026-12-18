<script setup lang="ts">
// Every status in the console: a word, a shape and a colour, so none of the three carries it alone
import { Activity, CircleCheck, CircleDot, CirclePause, CircleSlash, CircleX, Clock, CornerUpLeft, GitMerge } from 'lucide-vue-next'
import type { Component } from 'vue'

const STATUS: Record<string, [label: string, icon: Component, color: BadgeColor]> = {
  queued: ['Queued', Clock, 'gray'], running: ['Running', Activity, 'primary'], done: ['Done', CircleCheck, 'success'],
  failed: ['Failed', CircleX, 'error'], cancelled: ['Cancelled', CircleSlash, 'gray'],
  pending: ['Pending', Clock, 'warning'], approved: ['Approved', CircleCheck, 'success'], accepted: ['Accepted', CircleCheck, 'success'],
  rejected: ['Rejected', CircleX, 'error'], 'sent-back': ['Sent back', CornerUpLeft, 'warning'],
  active: ['Active', CircleCheck, 'success'], paused: ['Paused', CirclePause, 'warning'],
  enabled: ['Enabled', CircleCheck, 'success'], disabled: ['Disabled', CircleSlash, 'gray'],
  open: ['Open', CircleDot, 'success'], closed: ['Closed', CircleCheck, 'gray'], merged: ['Merged', GitMerge, 'primary'],
}
const props = defineProps<{ status: string }>()
const shown = computed(() => STATUS[props.status])
</script>

<template>
  <UBadge :color="shown?.[2] ?? 'gray'" size="xs" variant="soft" class="gap-1 whitespace-nowrap">
    <component :is="shown[1]" v-if="shown" class="size-3 shrink-0" aria-hidden="true" />{{ shown?.[0] ?? status }}
  </UBadge>
</template>
