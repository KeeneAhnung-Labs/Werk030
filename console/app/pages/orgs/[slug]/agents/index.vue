<script setup lang="ts">
import { Bot, Plus, UserMinus, PauseCircle, PlayCircle } from 'lucide-vue-next'

const slug = useRoute().params.slug as string
useHead({ title: 'Agents' })

const ROLE_LABELS: Record<string, string> = {
  'spec-agent': 'Spec', 'build-agent': 'Build', 'qa-agent': 'QA',
  'review-agent': 'Review', 'launch-agent': 'Launch', 'marketing-agent': 'Marketing', 'summary-agent': 'Summary',
}
interface Agent { id: string; name: string; agentRole: string; model: string | null; pausedAt: string | null; latestRunStatus: string | null }

const { data, failed, pending, refresh } = await useApi<Agent[]>(`/api/orgs/${slug}/agents`)
const agents = computed(() => data.value ?? [])

const tabs = ['all', 'active', 'paused'] as const
const filter = ref<(typeof tabs)[number]>('all')
const inTab = (tab: (typeof tabs)[number]) =>
  agents.value.filter(a => tab === 'all' || (tab === 'paused') === !!a.pausedAt)
const visible = computed(() => inTab(filter.value))

const showHire = ref(false)
const form = reactive({ name: '', agentRole: 'build-agent', model: 'claude-sonnet-4-6' })
const openCards = await useApi<Array<{ id: string; title: string; githubNumber: number }>>(`/api/orgs/${slug}/cards?kind=issue&status=open`)
const cardOptions = computed(() => [
  { value: '', label: 'None yet' },
  ...(openCards.data.value ?? []).map(c => ({ value: c.id, label: `#${c.githubNumber} ${c.title}` })),
])
const firstCard = ref('')
const roleOptions = Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label }))

const { busy, run } = useAction()

async function hire() {
  let agentId = ''
  const hired = await run(async () => {
    const agent = await $fetch<{ id: string }>(`/api/orgs/${slug}/agents`, { method: 'POST', body: form })
    agentId = agent.id
    return agent
  }, 'Could not hire the agent', `${form.name} hired`)
  if (!hired) return
  if (firstCard.value) {
    await run(() => $fetch(`/api/orgs/${slug}/cards/${firstCard.value}/start`, { method: 'POST', body: { agentId } }),
      `${form.name} is hired, but the card did not start`, 'The card is queued. Follow it under Runs.')
  }
  showHire.value = false
  form.name = ''
  firstCard.value = ''
  await refresh()
}

async function togglePause(agent: Agent) {
  const action = agent.pausedAt ? 'resume' : 'pause'
  await run(() => $fetch(`/api/orgs/${slug}/agents/${agent.id}/${action}`, { method: 'POST' }), `Could not ${action} ${agent.name}`)
  await refresh()
}

const retiring = ref<Agent | null>(null)
const confirmOpen = computed({ get: () => !!retiring.value, set: (open) => { if (!open) retiring.value = null } })
async function retire() {
  const agent = retiring.value
  if (!agent) return
  if (await run(() => $fetch(`/api/orgs/${slug}/agents/${agent.id}`, { method: 'DELETE' }), `Could not retire ${agent.name}`, `${agent.name} retired`)) {
    retiring.value = null
    await refresh()
  }
}
</script>

<template>
  <div class="px-4 py-6 md:px-6 space-y-6">
    <div class="flex items-center justify-between">
      <h1 class="text-xl font-semibold tracking-tight">Agents</h1>
      <UButton size="sm" @click="showHire = true"><Plus class="size-4" aria-hidden="true" /> Hire agent</UButton>
    </div>

    <div class="flex gap-1 border-b border-border" role="group" aria-label="Filter agents">
      <button v-for="tab in tabs" :key="tab" type="button" :aria-pressed="filter === tab" @click="filter = tab"
        :class="['px-3 py-2 text-sm font-medium capitalize border-b-2 -mb-px rounded-t-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
          filter === tab ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground']">
        {{ tab }} <span class="ml-1 text-xs text-muted-foreground tabular-nums">{{ failed ? NONE : inTab(tab).length }}</span>
      </button>
    </div>

    <USkeleton v-if="pending && !data" class="h-40 w-full rounded-xl" aria-label="Loading agents" />
    <FactoryLoadError v-else-if="failed" what="agents" @retry="refresh" />
    <FactoryState v-else-if="!visible.length" :icon="Bot"
      :title="agents.length ? `No ${filter} agents` : 'No agents yet'"
      :hint="agents.length ? 'Choose another filter.' : 'Hire your first agent to start running tasks.'">
      <UButton v-if="!agents.length" size="sm" variant="outline" @click="showHire = true">Hire your first agent</UButton>
    </FactoryState>

    <div v-else class="relative overflow-x-auto rounded-xl border border-border bg-card">
      <table class="pin-actions w-full text-left text-sm" aria-label="Agent roster">
        <thead class="text-xs text-muted-foreground">
          <tr class="[&_th]:px-3 [&_th]:py-3 [&_th]:font-normal">
            <th scope="col">Name</th><th scope="col">Status</th><th scope="col">Latest run</th>
            <th scope="col">Role</th><th scope="col">Model</th><th scope="col"><span class="sr-only">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="agent in visible" :key="agent.id" class="border-t border-border hover:bg-accent/40 [&_td]:px-3 [&_td]:py-2.5 [&_td]:align-middle">
            <td class="min-w-28 font-medium md:min-w-40">
              <NuxtLink :to="`/orgs/${slug}/agents/${agent.id}/metrics`" class="inline-flex items-center hover:underline">{{ agent.name }}</NuxtLink>
            </td>
            <td><FactoryStatus :status="agent.pausedAt ? 'paused' : 'active'" /></td>
            <td class="text-xs text-muted-foreground">
              <FactoryStatus v-if="agent.latestRunStatus" :status="agent.latestRunStatus" />
              <template v-else>{{ NONE }}</template>
            </td>
            <td class="text-xs text-muted-foreground">{{ ROLE_LABELS[agent.agentRole] ?? agent.agentRole }}</td>
            <td class="text-xs text-muted-foreground font-mono">{{ agent.model ?? NONE }}</td>
            <td>
              <div class="flex justify-end gap-1">
                <UButton size="xs" variant="ghost" color="gray" :aria-disabled="busy" class="aria-disabled:opacity-50" @click="togglePause(agent)">
                  <component :is="agent.pausedAt ? PlayCircle : PauseCircle" class="size-3.5" aria-hidden="true" />
                  {{ agent.pausedAt ? 'Resume' : 'Pause' }}<span class="sr-only"> {{ agent.name }}</span>
                </UButton>
                <!-- retiring pauses the agent and deletes nothing, so no trash can. On phones the word is for screen readers only -->
                <UButton size="xs" variant="ghost" color="error" class="justify-center" title="Retire" @click="retiring = agent">
                  <UserMinus class="size-3.5" aria-hidden="true" />
                  <span class="sr-only md:not-sr-only">Retire</span> <span class="sr-only">{{ agent.name }}</span>
                </UButton>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <UModal v-model="showHire">
      <UCard>
        <template #header><h2 class="font-semibold">Hire agent</h2></template>
        <form class="space-y-4" @submit.prevent="hire">
          <UFormGroup label="Name" required><UInput v-model="form.name" required /></UFormGroup>
          <UFormGroup label="Role"><USelect v-model="form.agentRole" :options="roleOptions" /></UFormGroup>
          <UFormGroup label="Model"><UInput v-model="form.model" class="font-mono" /></UFormGroup>
          <UFormGroup label="First card" help="An agent works only on tasks it is given. Choosing a card queues a run now.">
            <USelect v-model="firstCard" :options="cardOptions" />
          </UFormGroup>
          <div class="flex justify-end gap-2">
            <UButton color="gray" variant="ghost" @click="showHire = false">Cancel</UButton>
            <UButton type="submit" :loading="busy" :disabled="!form.name">Hire</UButton>
          </div>
        </form>
      </UCard>
    </UModal>

    <FactoryConfirm v-model="confirmOpen" :title="`Retire ${retiring?.name ?? 'agent'}?`"
      message="The agent stops taking work and stays in the list as paused." confirm-label="Retire agent" :loading="busy" @confirm="retire" />
  </div>
</template>
