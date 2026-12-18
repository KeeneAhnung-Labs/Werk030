<script setup lang="ts">
import { CheckCircle2, Circle, CornerUpLeft, ExternalLink, PackageCheck } from 'lucide-vue-next'

const route = useRoute()
const slug = route.params.slug as string
useHead({ title: 'Accept delivery' })

interface Criterion { text: string; done: boolean; proof?: string }
interface Approval {
  id: string; taskId: string; taskTitle: string | null
  payload: { issue_title?: string; issue_url?: string; pr_url?: string; criteria?: Criterion[]; screenshots?: string[]; preview_url?: string }
}
const { data, failed, pending, refresh } = await useApi<Approval[]>(`/api/orgs/${slug}/approvals?kind=business-acceptance&status=pending`)
const approval = computed(() => data.value?.find(a => a.taskId === route.params.id))
const payload = computed(() => approval.value?.payload ?? {})
// Only web links: agents write the payload
const web = (url?: string) => (url?.startsWith('https://') ? url : undefined)
const links = computed(() => [
  { label: 'Try the preview', url: web(payload.value.preview_url) },
  { label: 'Open the card', url: web(payload.value.issue_url) },
  { label: 'Open the pull request', url: web(payload.value.pr_url) },
].filter(l => l.url))
const criteria = computed(() => payload.value.criteria ?? [])
const open = computed(() => criteria.value.filter(c => !c.done).length)

const reason = ref('')
const showReason = ref(false)
const { busy, run } = useAction()
const sending = ref('') // the decision on its way, so only its own button spins

async function decide(decision: 'accepted' | 'sent-back') {
  if (decision === 'sent-back' && (!showReason.value || !reason.value.trim())) { showReason.value = true; return }
  const id = approval.value?.id
  if (!id) return
  sending.value = decision
  const ok = await run(() => $fetch(`/api/me/approvals/${id}/decide`, { method: 'POST', body: { decision, reason: reason.value.trim() || undefined } }),
    'Your decision was not saved', 'Decision saved')
  if (ok) await navigateTo('/me/inbox')
}
</script>

<template>
  <div class="max-w-2xl mx-auto px-4 py-6 md:px-6 space-y-6">
    <div>
      <h1 class="text-xl font-semibold tracking-tight">Accept delivery</h1>
      <p v-if="approval" class="mt-1 break-words text-sm text-muted-foreground">{{ payload.issue_title ?? approval.taskTitle }}</p>
    </div>

    <USkeleton v-if="pending" class="h-40 w-full rounded-xl" aria-label="Loading the delivery" />
    <FactoryLoadError v-else-if="failed" what="the delivery" @retry="refresh" />
    <FactoryState v-else-if="!approval" :icon="PackageCheck" title="No delivery waiting" hint="This task has no delivery waiting for your decision." />

    <template v-else>
      <section aria-labelledby="criteria-title" class="space-y-3 rounded-lg border border-border bg-card p-4 text-sm">
        <h2 id="criteria-title" class="text-base font-semibold">Acceptance criteria</h2>
        <p v-if="!criteria.length" class="text-muted-foreground">The pull request lists no criteria. Compare it with the card before you accept.</p>
        <p v-else-if="open" class="text-warning">{{ open }} of {{ criteria.length }} not proven by testing.</p>
        <ul class="space-y-3">
          <li v-for="(c, i) in criteria" :key="i" class="flex gap-2">
            <component :is="c.done ? CheckCircle2 : Circle" class="mt-0.5 size-4 shrink-0" :class="c.done ? 'text-success' : 'text-muted-foreground'" role="img" :aria-label="c.done ? 'Tested' : 'Not proven'" />
            <span class="min-w-0">
              <span class="block break-words">{{ c.text }}</span>
              <span v-if="c.proof" class="block break-words text-xs text-muted-foreground">{{ c.proof }}</span>
            </span>
          </li>
        </ul>
      </section>
      <section v-if="payload.screenshots?.length" aria-labelledby="shots-title" class="space-y-2">
        <h2 id="shots-title" class="text-base font-semibold">Screenshots</h2>
        <div class="grid gap-2 sm:grid-cols-2">
          <a v-for="(_, i) in payload.screenshots" :key="i" :href="`/api/orgs/${slug}/approvals/${approval.id}/screenshots/${i}`" target="_blank" rel="noopener">
            <img :src="`/api/orgs/${slug}/approvals/${approval.id}/screenshots/${i}`" :alt="`Screenshot ${i + 1} of the delivery, opens full size`" width="640" height="400" loading="lazy"
              class="aspect-[16/10] w-full rounded-md border border-border object-contain bg-card">
          </a>
        </div>
      </section>
      <p v-if="links.length" class="flex flex-wrap gap-x-6">
        <a v-for="l in links" :key="l.label" :href="l.url" target="_blank" rel="noopener noreferrer" class="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary underline">
          {{ l.label }} <ExternalLink class="size-3.5" aria-hidden="true" />
        </a>
      </p>
      <UFormGroup v-if="showReason" label="Reason for sending back" required help="Say what is missing, then press Send back again. It is also written on the pull request.">
        <UTextarea v-model="reason" :rows="3" autofocus />
      </UFormGroup>
      <div class="flex flex-wrap gap-3">
        <UButton size="lg" color="success" :loading="busy && sending === 'accepted'" :disabled="busy" @click="decide('accepted')"><CheckCircle2 v-if="!(busy && sending === 'accepted')" class="size-4" aria-hidden="true" /> Accept</UButton>
        <UButton size="lg" color="error" variant="outline" :loading="busy && sending === 'sent-back'" :disabled="busy || (showReason && !reason.trim())" @click="decide('sent-back')"><CornerUpLeft v-if="!(busy && sending === 'sent-back')" class="size-4" aria-hidden="true" /> Send back</UButton>
      </div>
    </template>
  </div>
</template>
