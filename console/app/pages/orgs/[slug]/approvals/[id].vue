<script setup lang="ts">
import { CheckCircle, XCircle, CornerUpLeft, ChevronLeft, AlertTriangle, FileQuestion } from 'lucide-vue-next'

const route = useRoute()
const slug = route.params.slug as string
const id = route.params.id as string
useHead({ title: 'Review approval' })

interface Approval {
  id: string; kind: string; status: string; payload: ApprovalPayload; decisionReason: string | null
  createdAt: string; requestedBy: { id: string; name: string; kind: string } | null
}
const { data: approval, failed, pending, refresh } = await useApi<Approval>(`/api/orgs/${slug}/approvals/${id}`)
const details = computed(() => approvalDetails(approval.value?.payload))
const FIELDS = [['Problem', 'problem'], ['Solution', 'fix'], ['Acceptance criteria', 'ac']] as const

const reason = ref('')
// "Reject" and "Send back" first ask for a reason, then submit on the second press
const choosing = ref<'rejected' | 'sent-back' | null>(null)
const { busy, run } = useAction()

async function decide(decision: 'approved' | 'rejected' | 'sent-back') {
  if (decision !== 'approved' && (choosing.value !== decision || !reason.value.trim())) {
    choosing.value = decision
    return
  }
  const ok = await run(() => $fetch(`/api/me/approvals/${id}/decide`, { method: 'POST', body: { decision, reason: reason.value.trim() || undefined } }),
    'Your decision was not saved', 'Decision saved')
  if (ok) await navigateTo(`/orgs/${slug}/approvals`)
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
        <h1 class="text-xl font-semibold tracking-tight">{{ APPROVAL_KINDS[approval.kind] ?? 'Approval' }}</h1>
        <p class="mt-1 text-sm text-muted-foreground">
          Requested by <span class="font-medium text-foreground">{{ approval.requestedBy?.name ?? 'unknown' }}</span>
          <UBadge v-if="approval.requestedBy?.kind === 'agent'" size="xs" color="gray" variant="soft" class="ml-1">agent</UBadge>
          · {{ timeAgo(approval.createdAt) }} · <span class="capitalize">{{ approval.status }}</span>
        </p>
      </div>

      <FactoryState v-if="!details.reviewable" :icon="FileQuestion" title="Nothing to review here"
        hint="This request carries no details, so it cannot be approved. Send it back or reject it." />
      <section v-if="details.prUrl || details.note" class="space-y-2 rounded-lg border border-border bg-card p-4 text-sm">
        <h2 v-if="details.title || details.prUrl" class="text-base font-semibold">{{ details.title ?? 'Pull request' }}</h2>
        <p v-if="details.note" class="whitespace-pre-wrap break-words"><span v-if="details.from" class="font-medium">{{ details.from }}: </span>{{ details.note }}</p>
        <a v-if="details.prUrl" :href="details.prUrl" target="_blank" rel="noopener noreferrer"
          class="inline-flex items-center font-medium text-primary underline">Open the pull request</a>
      </section>
      <article v-for="(card, i) in details.cards" :key="i" class="space-y-3 rounded-lg border border-border bg-card p-4 text-sm">
        <h2 class="text-base font-semibold">{{ card.title ?? 'Untitled card' }}</h2>
        <dl class="space-y-2">
          <template v-for="[label, key] in FIELDS" :key="key">
            <div v-if="card[key]"><dt class="text-xs font-medium text-muted-foreground">{{ label }}</dt><dd>{{ card[key] }}</dd></div>
          </template>
        </dl>
        <p v-if="card.risk" class="flex items-start gap-1.5">
          <AlertTriangle class="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
          <span><span class="font-medium">Risk:</span> {{ card.risk }}</span>
        </p>
      </article>

      <template v-if="approval.status === 'pending'">
        <UFormGroup v-if="choosing" label="Reason" required help="Say what needs to change, then press the same button again.">
          <UTextarea v-model="reason" :rows="3" autofocus />
        </UFormGroup>
        <div class="flex flex-wrap gap-3">
          <UButton color="success" :loading="busy" :disabled="!details.reviewable" @click="decide('approved')"><CheckCircle class="size-4" aria-hidden="true" /> Approve</UButton>
          <UButton color="gray" variant="outline" :disabled="busy || (choosing === 'sent-back' && !reason.trim())" @click="decide('sent-back')"><CornerUpLeft class="size-4" aria-hidden="true" /> Send back</UButton>
          <UButton color="error" variant="outline" :disabled="busy || (choosing === 'rejected' && !reason.trim())" @click="decide('rejected')"><XCircle class="size-4" aria-hidden="true" /> Reject</UButton>
        </div>
      </template>
      <p v-else class="text-sm text-muted-foreground">
        Already decided: <span class="font-medium capitalize text-foreground">{{ approval.status }}</span>
        <span v-if="approval.decisionReason">. {{ approval.decisionReason }}</span>
      </p>
    </template>
  </div>
</template>
