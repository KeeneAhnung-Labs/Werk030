<script setup lang="ts">
import { Bot, CheckCircle, XCircle, Copy, CornerUpLeft, ChevronLeft, ExternalLink, FileQuestion, Pencil, Send } from 'lucide-vue-next'

const route = useRoute()
const slug = route.params.slug as string
const id = route.params.id as string
useHead({ title: 'Review approval' })

interface Approval {
  id: string; kind: string; status: string; payload: ApprovalPayload; decisionReason: string | null
  createdAt: string; requestedBy: { id: string; name: string; kind: string } | null
  thread: Array<{ from: string; kind: string; text: string }>
}
const { data: approval, failed, pending, refresh } = await useApi<Approval>(`/api/orgs/${slug}/approvals/${id}`)
const details = computed(() => approvalDetails(approval.value?.payload))
const FIELDS = [['Problem', 'problem'], ['Today', 'context'], ['Solution', 'fix'], ['Risk', 'risk']] as const

// A proposed card can be changed before it is approved (FBR-13). `edit` is null until the person presses "Change".
const proposed = computed(() => (approval.value?.kind === 'spec-approval' && details.value.request ? details.value.cards[0] : undefined))
const edit = ref<(ProposedCard & { criteria: string }) | null>(null)
const startEdit = () => { if (proposed.value) edit.value = { ...proposed.value, criteria: proposed.value.acceptance_criteria.join('\n') } }
const changed = computed(() => {
  if (!edit.value) return undefined
  const { criteria, ...card } = edit.value
  return { ...card, acceptance_criteria: criteria.split('\n').map(c => c.trim()).filter(Boolean) }
})

const launch = computed(() => approval.value?.kind === 'launch-review')
const toast = useToast()
async function copy(label: string, text: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast.add({ title: `${label} copied`, color: 'success' })
  } catch { toast.add({ title: 'Could not copy. Select the text instead.', color: 'error' }) }
}

const reason = ref('')
// "Reject" and "Send back" first ask for a reason, then submit on the second press
const choosing = ref<'rejected' | 'sent-back' | null>(null)
const { busy, run } = useAction()
const sending = ref('') // the decision on its way, so only its own button spins

async function decide(decision: 'approved' | 'rejected' | 'sent-back') {
  if (decision !== 'approved' && (choosing.value !== decision || !reason.value.trim())) {
    choosing.value = decision
    return
  }
  sending.value = decision
  const ok = await run(() => $fetch(`/api/me/approvals/${id}/decide`, { method: 'POST', body: { decision, reason: reason.value.trim() || undefined, card: decision === 'approved' ? changed.value : undefined } }),
    'Your decision was not saved', 'Decision saved')
  if (ok) await navigateTo(`/orgs/${slug}/approvals`)
}

// A question gets an answer, not a verdict
const asks = computed(() => approval.value?.kind === 'agent-ask')
const answer = ref('')
async function sendAnswer() {
  const ok = await run(() => $fetch(`/api/me/approvals/${id}/decide`, { method: 'POST', body: { decision: 'answered', reason: answer.value.trim() } }),
    'Your answer was not sent', 'Answer sent')
  if (ok) await navigateTo('/me/inbox')
}
</script>

<template>
  <div class="max-w-2xl mx-auto px-4 py-6 md:px-6 space-y-6">
    <NuxtLink :to="`/orgs/${slug}/approvals`" class="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ChevronLeft class="size-4" aria-hidden="true" /> All approvals
    </NuxtLink>

    <USkeleton v-if="pending" class="h-40 w-full rounded-xl" aria-label="Loading approval" />
    <FactoryLoadError v-else-if="failed || !approval" what="this approval" @retry="refresh" />

    <template v-else>
      <div>
        <h1 class="flex items-center gap-2 text-xl font-semibold tracking-tight"><FactoryKindIcon :kind="approval.kind" />{{ APPROVAL_KINDS[approval.kind] ?? 'Approval' }}</h1>
        <p class="mt-1 text-sm text-muted-foreground">
          Requested by <span class="font-medium text-foreground">{{ approval.requestedBy?.name ?? 'unknown' }}</span>
          <UBadge v-if="approval.requestedBy?.kind === 'agent'" size="xs" color="gray" variant="soft" class="ml-1 gap-1"><Bot class="size-3" aria-hidden="true" />agent</UBadge>
          · {{ timeAgo(approval.createdAt) }} · <FactoryStatus :status="approval.status" />
        </p>
      </div>

      <FactoryOutsideRequest v-if="details.warning" :text="details.warning" />
      <FactoryState v-if="!details.reviewable && !asks" :icon="FileQuestion" title="Nothing to review here"
        hint="This request carries no details, so it cannot be approved. Send it back or reject it." />
      <section v-if="details.prUrl || details.note" class="space-y-2 rounded-lg border border-border bg-card p-4 text-sm">
        <h2 v-if="details.title || details.prUrl" class="text-base font-semibold">{{ details.title ?? 'Pull request' }}</h2>
        <p v-if="details.note" class="whitespace-pre-wrap break-words"><span v-if="details.from" class="font-medium">{{ details.from }}: </span>{{ details.note }}</p>
        <a v-if="details.prUrl" :href="details.prUrl" target="_blank" rel="noopener noreferrer"
          class="inline-flex items-center gap-1.5 font-medium text-primary underline">Open the pull request <ExternalLink class="size-3.5" aria-hidden="true" /></a>
      </section>
      <a v-if="asks && details.issueUrl" :href="details.issueUrl" target="_blank" rel="noopener noreferrer" class="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary underline">Open the request on GitHub <ExternalLink class="size-3.5" aria-hidden="true" /></a>
      <section v-if="approval.thread.length > 1" class="space-y-3 rounded-lg border border-border bg-card p-4 text-sm">
        <h2 class="text-base font-semibold">Messages so far</h2>
        <ol class="space-y-3">
          <li v-for="(m, n) in approval.thread" :key="n" class="whitespace-pre-wrap break-words"><span class="font-medium">{{ m.from }}: </span>{{ m.text }}</li>
        </ol>
      </section>
      <template v-if="launch">
        <p class="text-sm text-muted-foreground">
          {{ details.drafts ? 'Nothing is published from here. Copy each text to where you post it.' : details.note ? '' : 'No drafts yet. The launch agent writes them; you get an email when they are ready.' }}
        </p>
        <template v-if="details.drafts">
          <article v-for="(label, key) in LAUNCH_DRAFTS" :key="key" class="rounded-lg border border-border bg-card p-4 text-sm">
            <div class="flex items-center justify-between gap-3">
              <h2 class="text-base font-semibold">{{ label }}</h2>
              <UButton size="lg" color="gray" variant="outline" :aria-label="`Copy ${label.toLowerCase()}`" @click="copy(label, details.drafts[key])"><Copy class="size-4" aria-hidden="true" /> Copy</UButton>
            </div>
            <p class="mt-2 whitespace-pre-wrap break-words">{{ details.drafts[key] }}</p>
          </article>
        </template>
      </template>
      <p v-if="details.request" class="text-sm text-muted-foreground">
        For request <a :href="details.request.url" target="_blank" rel="noopener noreferrer" class="font-medium text-primary underline">#{{ details.request.number }} {{ details.request.title }}</a>
      </p>
      <form v-if="edit" id="card-form" class="space-y-4" @submit.prevent="decide('approved')">
        <UFormGroup label="Title" required><UInput v-model="edit.title" maxlength="200" required autofocus /></UFormGroup>
        <UFormGroup v-for="[label, key] in FIELDS" :key="key" :label="label" required><UTextarea v-model="edit[key]" :rows="3" autoresize required /></UFormGroup>
        <UFormGroup label="Acceptance criteria" required help="One per line."><UTextarea v-model="edit.criteria" :rows="4" autoresize required /></UFormGroup>
      </form>
      <article v-for="(card, i) in details.cards" v-else :key="i" class="space-y-3 rounded-lg border border-border bg-card p-4 text-sm">
        <h2 class="break-words text-base font-semibold">{{ card.title }}</h2>
        <dl class="space-y-2">
          <div v-for="[label, key] in FIELDS" :key="key">
            <dt class="text-xs font-medium text-muted-foreground">{{ label }}</dt>
            <dd class="whitespace-pre-wrap break-words">{{ card[key] }}</dd>
          </div>
          <div>
            <dt class="text-xs font-medium text-muted-foreground">Acceptance criteria</dt>
            <dd><ul class="list-disc space-y-1 pl-5"><li v-for="(c, n) in card.acceptance_criteria" :key="n" class="break-words">{{ c }}</li></ul></dd>
          </div>
        </dl>
        <p v-if="card.cites?.length" class="text-xs text-muted-foreground">Serves {{ card.cites.join(', ') }}</p>
        <a v-if="details.issueUrl" :href="details.issueUrl" target="_blank" rel="noopener noreferrer" class="inline-flex min-h-11 items-center gap-1.5 font-medium text-primary underline">Open the card on GitHub <ExternalLink class="size-3.5" aria-hidden="true" /></a>
      </article>

      <form v-if="approval.status === 'pending' && asks" class="space-y-4" @submit.prevent="sendAnswer">
        <UFormGroup label="Your answer" required help="The agent gets this text. If the task has a GitHub issue, it is also posted there.">
          <UTextarea v-model="answer" :rows="4" autoresize maxlength="4000" required />
        </UFormGroup>
        <UButton type="submit" size="lg" :loading="busy" :disabled="!answer.trim()"><Send v-if="!busy" class="size-4" aria-hidden="true" /> Send answer</UButton>
      </form>
      <template v-else-if="approval.status === 'pending'">
        <UFormGroup v-if="choosing" label="Reason" required help="Say what needs to change, then press the same button again.">
          <UTextarea v-model="reason" :rows="3" autofocus />
        </UFormGroup>
        <div class="flex flex-wrap gap-3">
          <UButton v-if="edit" type="submit" form="card-form" size="lg" color="success" :loading="busy && sending === 'approved'" :disabled="busy"><CheckCircle v-if="!(busy && sending === 'approved')" class="size-4" aria-hidden="true" /> Save and approve</UButton>
          <UButton v-else size="lg" color="success" :loading="busy && sending === 'approved'" :disabled="busy || !details.reviewable" @click="decide('approved')"><CheckCircle v-if="!(busy && sending === 'approved')" class="size-4" aria-hidden="true" /> Approve</UButton>
          <UButton v-if="proposed" size="lg" color="gray" variant="outline" :disabled="busy" @click="edit ? edit = null : startEdit()"><Pencil class="size-4" aria-hidden="true" /> {{ edit ? 'Undo changes' : 'Change' }}</UButton>
          <UButton v-else size="lg" color="gray" variant="outline" :loading="busy && sending === 'sent-back'" :disabled="busy || (choosing === 'sent-back' && !reason.trim())" @click="decide('sent-back')"><CornerUpLeft v-if="!(busy && sending === 'sent-back')" class="size-4" aria-hidden="true" /> Send back</UButton>
          <UButton size="lg" color="error" variant="outline" :loading="busy && sending === 'rejected'" :disabled="busy || (choosing === 'rejected' && !reason.trim())" @click="decide('rejected')"><XCircle v-if="!(busy && sending === 'rejected')" class="size-4" aria-hidden="true" /> Reject</UButton>
        </div>
      </template>
      <p v-else class="text-sm text-muted-foreground">
        Already decided: <span class="font-medium capitalize text-foreground">{{ approval.status }}</span>
        <span v-if="approval.decisionReason">. {{ approval.decisionReason }}</span>
      </p>
    </template>
  </div>
</template>
