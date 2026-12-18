<script setup lang="ts">
import { Bot, Clock, PauseCircle, PlayCircle, Plus, Trash2 } from 'lucide-vue-next'

const slug = useRoute().params.slug as string
useHead({ title: 'Routines' })

const KIND_LABELS: Record<string, string> = {
  'cron': 'Cron', 'webhook': 'Webhook', 'friday-summary': 'Friday summary',
  'marketing-content': 'Weekly content', 'marketing-seo': 'Monthly SEO review',
}
interface Routine { id: string; name: string; kind: string; enabled: boolean; cronExpr: string | null; nextFireAt: string | null; agentId: string | null }
// Same list as the API: these types are one agent's job
const KIND_ROLE: Record<string, string> = { 'friday-summary': 'summary-agent', 'marketing-content': 'marketing-agent', 'marketing-seo': 'marketing-agent' }
interface Agent { id: string; name: string; agentRole: string; pausedAt: string | null }

const { data, failed, pending, refresh } = await useApi<Routine[]>(`/api/orgs/${slug}/routines`)
const routines = computed(() => data.value ?? [])
const form = reactive({ name: '', kind: 'cron', cronExpr: '0 9 * * 1', agentId: '' })
const { data: roster, failed: rosterFailed, refresh: refreshRoster } = await useApi<Agent[]>(`/api/orgs/${slug}/agents`)
const agentOptions = computed(() => (roster.value ?? []).filter(a => !KIND_ROLE[form.kind] || a.agentRole === KIND_ROLE[form.kind]).map(a => ({ value: a.id, label: a.pausedAt ? `${a.name} (paused)` : a.name })))
const agentName = (id: string) => roster.value?.find(a => a.id === id)?.name ?? NONE
const orphans = computed(() => routines.value.filter(r => !r.agentId).length)

const showCreate = ref(false)
const siteUrl = ref('')
watch(() => form.kind, () => { if (!agentOptions.value.some(a => a.value === form.agentId)) form.agentId = '' })
const kindOptions = Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label }))
const { busy, run } = useAction()

async function create() {
  if (await run(() => $fetch(`/api/orgs/${slug}/routines`, { method: 'POST', body: { ...form, taskTemplate: form.kind === 'marketing-seo' ? { site_url: siteUrl.value } : {} } }), 'Could not add the routine', 'Routine added')) {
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

    <USkeleton v-if="pending && !data" class="h-40 w-full rounded-xl" aria-label="Loading routines" />
    <FactoryLoadError v-else-if="failed" what="routines" @retry="refresh" />
    <FactoryState v-else-if="!routines.length" :icon="Clock" title="No routines yet" hint="A routine starts work on a schedule or from a trigger.">
      <UButton size="sm" variant="outline" @click="showCreate = true">Add first routine</UButton>
    </FactoryState>

    <div v-else class="space-y-2">
      <p v-if="orphans" class="text-sm text-muted-foreground">
        Routines marked "No agent" never create a task. Delete each one and add it again with an agent.
      </p>
      <div class="relative overflow-x-auto rounded-xl border border-border bg-card">
        <table class="pin-actions w-full text-left text-sm" aria-label="Routines">
          <thead class="text-xs text-muted-foreground">
            <tr class="[&_th]:px-3 [&_th]:py-3 [&_th]:font-normal">
              <th scope="col">Name</th><th scope="col">Agent</th><th scope="col">Status</th><th scope="col">Next run</th>
              <th scope="col">Type</th><th scope="col">Schedule</th><th scope="col"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in routines" :key="r.id" class="border-t border-border hover:bg-accent/40 [&_td]:px-3 [&_td]:py-2.5 [&_td]:align-middle">
              <td class="font-medium">{{ r.name }}</td>
              <td class="text-xs text-muted-foreground">
                <template v-if="r.agentId">{{ agentName(r.agentId) }}</template>
                <UBadge v-else color="warning" size="xs" variant="soft">No agent</UBadge>
              </td>
              <td><FactoryStatus :status="r.enabled ? 'enabled' : 'disabled'" /></td>
              <td class="text-xs text-muted-foreground">{{ !r.agentId ? NONE : r.nextFireAt ? timeAgo(r.nextFireAt) : 'Not scheduled yet' }}</td>
              <td class="text-xs text-muted-foreground">{{ KIND_LABELS[r.kind] ?? r.kind }}</td>
              <td class="text-xs text-muted-foreground font-mono">{{ r.cronExpr ?? NONE }}</td>
              <td>
                <div class="flex justify-end gap-1">
                  <UButton size="xs" variant="ghost" color="gray" :aria-disabled="busy" class="aria-disabled:opacity-50" @click="toggle(r)">
                    <component :is="r.enabled ? PauseCircle : PlayCircle" class="size-3.5" aria-hidden="true" />
                    {{ r.enabled ? 'Disable' : 'Enable' }}<span class="sr-only"> {{ r.name }}</span>
                  </UButton>
                  <UButton size="xs" variant="ghost" color="error" class="justify-center" title="Delete" @click="removing = r">
                    <Trash2 class="size-3.5" aria-hidden="true" />
                    <span class="sr-only md:not-sr-only">Delete</span> <span class="sr-only">{{ r.name }}</span>
                  </UButton>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <UModal v-model="showCreate">
      <UCard>
        <template #header><h2 class="font-semibold">Add routine</h2></template>
        <FactoryLoadError v-if="rosterFailed" what="agents" @retry="refreshRoster" />
        <FactoryState v-else-if="!roster?.length" :icon="Bot" title="No agents yet" hint="A routine creates its task for an agent. Hire one first.">
          <UButton size="sm" :to="`/orgs/${slug}/agents`">Hire an agent</UButton>
        </FactoryState>
        <form v-else class="space-y-4" @submit.prevent="create">
          <UFormGroup label="Name" required><UInput v-model="form.name" required /></UFormGroup>
          <UFormGroup label="Type"><USelect v-model="form.kind" :options="kindOptions" /></UFormGroup>
          <UFormGroup label="Agent" required :help="agentOptions.length ? undefined : `Hire a ${KIND_ROLE[form.kind]?.replace('-', ' ')} first.`">
            <USelect v-model="form.agentId" :options="agentOptions" placeholder="Choose an agent" required />
          </UFormGroup>
          <UFormGroup v-if="form.kind === 'marketing-seo'" label="Page to check" required><UInput v-model="siteUrl" type="url" pattern="https://.*" placeholder="https://" required /></UFormGroup>
          <UFormGroup v-if="form.kind === 'cron'" label="Schedule (cron)" help="0 9 * * 1 means Mondays at 09:00 UTC.">
            <UInput v-model="form.cronExpr" class="font-mono" />
          </UFormGroup>
          <div class="flex justify-end gap-2">
            <UButton color="gray" variant="ghost" @click="showCreate = false">Cancel</UButton>
            <UButton type="submit" :loading="busy" :disabled="!form.name || !form.agentId">Add routine</UButton>
          </div>
        </form>
      </UCard>
    </UModal>

    <FactoryConfirm v-model="confirmOpen" :title="`Delete ${removing?.name ?? 'routine'}?`"
      message="The routine stops running and is removed. This cannot be undone." confirm-label="Delete routine" :loading="busy" @confirm="remove" />
  </div>
</template>
