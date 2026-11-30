<script setup lang="ts">
import { Clock, Plus, Trash2 } from 'lucide-vue-next'

const slug = useRoute().params.slug as string
useHead({ title: 'Routines' })

const KIND_LABELS: Record<string, string> = {
  'cron': 'Cron', 'webhook': 'Webhook', 'friday-summary': 'Friday summary',
  'marketing-content': 'Weekly content', 'marketing-seo': 'Monthly SEO review',
}
interface Routine { id: string; name: string; kind: string; enabled: boolean; cronExpr: string | null; nextFireAt: string | null }

const { data, failed, pending, refresh } = await useApi<Routine[]>(`/api/orgs/${slug}/routines`)
const routines = computed(() => data.value ?? [])

const showCreate = ref(false)
const form = reactive({ name: '', kind: 'cron', cronExpr: '0 9 * * 1' })
const kindOptions = Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label }))
const { busy, run } = useAction()

async function create() {
  if (await run(() => $fetch(`/api/orgs/${slug}/routines`, { method: 'POST', body: form }), 'Could not add the routine', 'Routine added')) {
    showCreate.value = false
    form.name = ''
    await refresh()
  }
}

async function toggle(r: Routine) {
  await run(() => $fetch(`/api/orgs/${slug}/routines/${r.id}`, { method: 'PATCH', body: { enabled: !r.enabled } }), `Could not update ${r.name}`)
  await refresh()
}

const removing = ref<Routine | null>(null)
const confirmOpen = computed({ get: () => !!removing.value, set: (open) => { if (!open) removing.value = null } })
async function remove() {
  const r = removing.value
  if (!r) return
  if (await run(() => $fetch(`/api/orgs/${slug}/routines/${r.id}`, { method: 'DELETE' }), `Could not delete ${r.name}`, 'Routine deleted')) {
    removing.value = null
    await refresh()
  }
}
</script>

<template>
  <div class="px-4 py-6 md:px-6 space-y-6">
    <div class="flex items-center justify-between">
      <h1 class="text-xl font-semibold tracking-tight">Routines</h1>
      <UButton size="sm" @click="showCreate = true"><Plus class="size-4" aria-hidden="true" /> Add routine</UButton>
    </div>

    <USkeleton v-if="pending" class="h-40 w-full rounded-xl" aria-label="Loading routines" />
    <FactoryLoadError v-else-if="failed" what="routines" @retry="refresh" />
    <FactoryState v-else-if="!routines.length" :icon="Clock" title="No routines yet" hint="A routine starts work on a schedule or from a trigger.">
      <UButton size="sm" variant="outline" @click="showCreate = true">Add first routine</UButton>
    </FactoryState>

    <div v-else class="relative overflow-x-auto rounded-xl border border-border bg-card">
      <table class="w-full text-left text-sm" aria-label="Routines">
        <thead class="text-xs text-muted-foreground">
          <tr class="[&_th]:px-3 [&_th]:py-3 [&_th]:font-normal">
            <th scope="col">Name</th><th scope="col">Status</th><th scope="col">Next run</th>
            <th scope="col">Type</th><th scope="col">Schedule</th><th scope="col"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in routines" :key="r.id" class="border-t border-border hover:bg-accent/40 [&_td]:px-3 [&_td]:py-2.5 [&_td]:align-middle">
            <td class="font-medium">{{ r.name }}</td>
            <td><UBadge :color="r.enabled ? 'success' : 'gray'" size="xs" variant="soft">{{ r.enabled ? 'Enabled' : 'Disabled' }}</UBadge></td>
            <td class="text-xs text-muted-foreground">{{ r.nextFireAt ? timeAgo(r.nextFireAt) : 'Not scheduled yet' }}</td>
            <td class="text-xs text-muted-foreground">{{ KIND_LABELS[r.kind] ?? r.kind }}</td>
            <td class="text-xs text-muted-foreground font-mono">{{ r.cronExpr ?? NONE }}</td>
            <td>
              <div class="flex justify-end gap-1">
                <UButton size="xs" variant="ghost" color="gray" :disabled="busy" @click="toggle(r)">
                  {{ r.enabled ? 'Disable' : 'Enable' }}<span class="sr-only"> {{ r.name }}</span>
                </UButton>
                <UButton size="xs" variant="ghost" color="error" :aria-label="`Delete ${r.name}`" @click="removing = r">
                  <Trash2 class="size-3.5" aria-hidden="true" />
                </UButton>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <UModal v-model="showCreate">
      <UCard>
        <template #header><h2 class="font-semibold">Add routine</h2></template>
        <form class="space-y-4" @submit.prevent="create">
          <UFormGroup label="Name" required><UInput v-model="form.name" required /></UFormGroup>
          <UFormGroup label="Type"><USelect v-model="form.kind" :options="kindOptions" /></UFormGroup>
          <UFormGroup v-if="form.kind === 'cron'" label="Schedule (cron)" help="0 9 * * 1 means Mondays at 09:00.">
            <UInput v-model="form.cronExpr" class="font-mono" />
          </UFormGroup>
          <div class="flex justify-end gap-2">
            <UButton color="gray" variant="ghost" @click="showCreate = false">Cancel</UButton>
            <UButton type="submit" :loading="busy" :disabled="!form.name">Add routine</UButton>
          </div>
        </form>
      </UCard>
    </UModal>

    <FactoryConfirm v-model="confirmOpen" :title="`Delete ${removing?.name ?? 'routine'}?`"
      message="The routine stops running and is removed. This cannot be undone." confirm-label="Delete routine" :loading="busy" @confirm="remove" />
  </div>
</template>
