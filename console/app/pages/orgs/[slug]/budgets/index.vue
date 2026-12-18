<script setup lang="ts">
import { Wallet, Plus, AlertTriangle, Ban, Pencil } from 'lucide-vue-next'

const slug = useRoute().params.slug as string
useHead({ title: 'Budgets' })

interface BudgetRow {
  id: string; scope: 'org' | 'agent'; agentId: string | null; period: 'daily' | 'monthly'
  limitUsd: string; warningThresholdPct: number; pct: number; status: 'normal' | 'alerta' | 'stop'
}
const [budgets, agents] = await Promise.all([
  useApi<BudgetRow[]>(`/api/orgs/${slug}/budgets`),
  useApi<Array<{ id: string; name: string }>>(`/api/orgs/${slug}/agents`),
])
const agentOptions = computed(() => (agents.data.value ?? []).map(a => ({ label: a.name, value: a.id })))
const scopeLabel = (b: BudgetRow) =>
  b.scope === 'org' ? 'Organization' : agentOptions.value.find(a => a.value === b.agentId)?.label ?? 'Agent'

const STATUS = {
  normal: { label: 'Normal', icon: Wallet, text: 'text-success', bar: 'bg-success' },
  alerta: { label: 'Warning', icon: AlertTriangle, text: 'text-warning', bar: 'bg-warning' },
  stop: { label: 'Hard stop', icon: Ban, text: 'text-error', bar: 'bg-error' },
}

const showCreate = ref(false)
const form = reactive({ scope: 'org', agentId: '', period: 'monthly', limitUsd: 50, warningThresholdPct: 80 })
const needsAgent = computed(() => form.scope === 'agent' && !form.agentId)
const { busy, run } = useAction()

async function create() {
  if (needsAgent.value) return
  const body = { ...form, agentId: form.scope === 'agent' ? form.agentId : undefined }
  if (await run(() => $fetch(`/api/orgs/${slug}/budgets`, { method: 'POST', body }), 'Could not create the budget', 'Budget created')) {
    showCreate.value = false
    await budgets.refresh()
  }
}

const editing = ref<BudgetRow | null>(null)
const editOpen = computed({ get: () => !!editing.value, set: (open) => { if (!open) editing.value = null } })
const change = reactive({ limitUsd: 0, warningThresholdPct: 80 })
function edit(b: BudgetRow) {
  editing.value = b
  Object.assign(change, { limitUsd: parseFloat(b.limitUsd), warningThresholdPct: b.warningThresholdPct })
}
async function save() {
  const b = editing.value
  if (!b) return
  if (await run(() => $fetch(`/api/orgs/${slug}/budgets/${b.id}`, { method: 'PATCH', body: change }), 'Could not change the budget', 'Budget changed')) {
    editing.value = null
    await budgets.refresh()
  }
}
</script>

<template>
  <div class="px-4 py-6 md:px-6 space-y-6">
    <div class="flex items-center justify-between">
      <h1 class="text-xl font-semibold tracking-tight">Budgets</h1>
      <UButton size="sm" @click="showCreate = true"><Plus class="size-4" aria-hidden="true" /> New budget</UButton>
    </div>

    <USkeleton v-if="budgets.pending.value && !budgets.data.value" class="h-28 w-full rounded-xl" aria-label="Loading budgets" />
    <FactoryLoadError v-else-if="budgets.failed.value" what="budgets" @retry="budgets.refresh" />
    <FactoryState v-else-if="!budgets.data.value?.length" :icon="Wallet" title="No budgets yet"
      hint="A budget caps agent spend and warns you before the limit is reached.">
      <UButton size="sm" variant="outline" @click="showCreate = true">Create first budget</UButton>
    </FactoryState>

    <ul v-else class="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
      <li v-for="b in budgets.data.value" :key="b.id" class="flex items-center gap-4 px-4 py-3">
        <component :is="STATUS[b.status].icon" class="size-4 shrink-0" :class="STATUS[b.status].text" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <p class="truncate text-sm"><span class="font-medium">{{ scopeLabel(b) }}</span> <span class="text-muted-foreground capitalize">· {{ b.period }}</span></p>
          <div class="mt-1 flex items-center gap-3">
            <div class="h-1.5 w-32 overflow-hidden rounded-full bg-muted ring-1 ring-inset ring-gray-500" role="progressbar" :aria-valuenow="b.pct" aria-valuemin="0" aria-valuemax="100" :aria-label="`${scopeLabel(b)} budget used`">
              <div class="h-full rounded-full" :class="STATUS[b.status].bar" :style="{ width: `${Math.min(b.pct, 100)}%` }" />
            </div>
            <span class="text-xs text-muted-foreground tabular-nums">{{ b.pct }}% used</span>
          </div>
        </div>
        <div class="shrink-0 text-right">
          <p class="text-sm font-medium tabular-nums">${{ parseFloat(b.limitUsd).toFixed(2) }}</p>
          <p class="mt-0.5 text-xs" :class="STATUS[b.status].text">{{ STATUS[b.status].label }}</p>
        </div>
        <UButton size="xs" variant="ghost" color="gray" class="shrink-0" @click="edit(b)"><Pencil class="size-3.5" aria-hidden="true" /> Edit<span class="sr-only"> {{ scopeLabel(b) }} {{ b.period }} budget</span></UButton>
      </li>
    </ul>

    <UModal v-model="showCreate">
      <UCard>
        <template #header><h2 class="font-semibold">New budget</h2></template>
        <form class="space-y-4" @submit.prevent="create">
          <UFormGroup label="Scope">
            <USelect v-model="form.scope" :options="[{ label: 'Organization', value: 'org' }, { label: 'Agent', value: 'agent' }]" />
          </UFormGroup>
          <UFormGroup v-if="form.scope === 'agent'" label="Agent" required
            :help="agentOptions.length ? undefined : 'Hire an agent first, then give it a budget.'">
            <USelect v-model="form.agentId" :options="agentOptions" placeholder="Choose an agent" required />
          </UFormGroup>
          <UFormGroup label="Period">
            <USelect v-model="form.period" :options="[{ label: 'Monthly', value: 'monthly' }, { label: 'Daily', value: 'daily' }]" />
          </UFormGroup>
          <UFormGroup label="Limit (USD)" required>
            <UInput v-model.number="form.limitUsd" type="number" min="0.01" step="0.01" required />
          </UFormGroup>
          <UFormGroup label="Warning threshold (%)" help="You get a warning at this share of the limit.">
            <UInput v-model.number="form.warningThresholdPct" type="number" min="1" max="99" />
          </UFormGroup>
          <div class="flex justify-end gap-2 pt-1">
            <UButton variant="ghost" color="gray" @click="showCreate = false">Cancel</UButton>
            <UButton type="submit" :loading="busy" :disabled="needsAgent">Create budget</UButton>
          </div>
        </form>
      </UCard>
    </UModal>

    <UModal v-model="editOpen">
      <UCard v-if="editing">
        <template #header><h2 class="font-semibold">Edit {{ scopeLabel(editing) }} budget</h2></template>
        <form class="space-y-4" @submit.prevent="save">
          <UFormGroup :label="`${editing.period === 'daily' ? 'Daily' : 'Monthly'} limit (USD)`" required help="At 100% no new run starts. The change is recorded with your name.">
            <UInput v-model.number="change.limitUsd" type="number" min="0.01" step="0.01" required />
          </UFormGroup>
          <UFormGroup label="Warning threshold (%)">
            <UInput v-model.number="change.warningThresholdPct" type="number" min="1" max="99" required />
          </UFormGroup>
          <div class="flex justify-end gap-2 pt-1">
            <UButton variant="ghost" color="gray" @click="editOpen = false">Cancel</UButton>
            <UButton type="submit" :loading="busy">Save budget</UButton>
          </div>
        </form>
      </UCard>
    </UModal>
  </div>
</template>
