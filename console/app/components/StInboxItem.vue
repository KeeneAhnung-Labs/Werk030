<script setup lang="ts">
const props = defineProps<{
  item: { id: string; kindLabel: string; taskTitle: string | null; createdAt: string }
  onDecide: (id: string, decision: string, reason?: string) => Promise<void>
}>()
const reason = ref('')
const showReason = ref(false)
const loading = ref(false)

async function approve() {
  loading.value = true
  await props.onDecide(props.item.id, 'approved')
  loading.value = false
}
async function reject() {
  if (!showReason.value) { showReason.value = true; return }
  if (!reason.value.trim()) return
  loading.value = true
  await props.onDecide(props.item.id, 'rejected', reason.value)
  loading.value = false
}

const age = computed(() => {
  const diff = Date.now() - new Date(props.item.createdAt).getTime()
  const h = Math.floor(diff / 3_600_000)
  return h < 24 ? `hace ${h}h` : `hace ${Math.floor(h / 24)}d`
})
</script>

<template>
  <!-- FNFR-81: 375px compatible, touch targets ≥44px -->
  <div class="rounded-xl border border-border bg-card p-4 space-y-2">
    <div class="flex justify-between items-start gap-2">
      <div>
        <span class="text-xs font-medium text-primary">{{ item.kindLabel }}</span>
        <p class="text-sm font-semibold mt-0.5">{{ item.taskTitle ?? 'Sin título' }}</p>
      </div>
      <span class="text-xs text-muted-foreground shrink-0">{{ age }}</span>
    </div>
    <!-- FNFR-83: approve visible on load (tap 1: see, tap 2: approve) -->
    <div class="flex gap-2 flex-wrap">
      <button @click="approve" :disabled="loading"
        class="min-h-[44px] px-4 py-2 rounded-md bg-success-500 text-white dark:bg-success-400 dark:text-gray-900 text-sm font-medium disabled:opacity-50">
        Aprobar
      </button>
      <button @click="reject" :disabled="loading"
        class="min-h-[44px] px-4 py-2 rounded-md bg-error-500 text-white dark:bg-error-400 dark:text-gray-900 text-sm font-medium disabled:opacity-50">
        Rechazar
      </button>
    </div>
    <div v-if="showReason" class="space-y-2">
      <textarea v-model="reason" rows="2" placeholder="Motivo del rechazo…"
        class="w-full rounded-md border border-border bg-card p-2 text-sm min-h-[44px]" />
    </div>
  </div>
</template>
