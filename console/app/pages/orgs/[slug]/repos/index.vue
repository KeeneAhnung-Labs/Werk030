<script setup lang="ts">
import { GitBranch, Plus, ExternalLink } from 'lucide-vue-next'

const slug = useRoute().params.slug as string
useHead({ title: 'Repos' })

interface RepoLink { id: string; repo: string; defaultBranch: string; verifyCommands: string[]; rulesSkill: string | null; githubInstallationId: number; syncedAt: string | null }
const { data, failed, pending, refresh } = await useApi<RepoLink[]>(`/api/orgs/${slug}/repos`)
const repos = computed(() => data.value ?? [])

const showAdd = ref(false)
const empty = { repo: '', defaultBranch: 'main', verifyCommands: '', rulesSkill: '', protectedPaths: '', githubInstallationId: '' }
const form = reactive({ ...empty })
const lines = (text: string) => text.split('\n').map(s => s.trim()).filter(Boolean)
const { busy, run } = useAction()

async function addRepo() {
  const body = {
    repo: form.repo.trim(),
    defaultBranch: form.defaultBranch || 'main',
    verifyCommands: lines(form.verifyCommands),
    rulesSkill: form.rulesSkill || undefined,
    protectedPaths: lines(form.protectedPaths),
    githubInstallationId: Number(form.githubInstallationId),
  }
  if (await run(() => $fetch(`/api/orgs/${slug}/repos`, { method: 'POST', body }), 'Could not link the repository', 'Repository linked')) {
    showAdd.value = false
    Object.assign(form, empty)
    await refresh()
  }
}
</script>

<template>
  <div class="px-4 py-6 md:px-6 space-y-6">
    <div class="flex items-center justify-between">
      <h1 class="text-xl font-semibold tracking-tight">Repos</h1>
      <UButton size="sm" @click="showAdd = true"><Plus class="size-4" aria-hidden="true" /> Link repo</UButton>
    </div>

    <USkeleton v-if="pending && !data" class="h-32 w-full rounded-xl" aria-label="Loading repositories" />
    <FactoryLoadError v-else-if="failed" what="repositories" @retry="refresh" />
    <FactoryState v-else-if="!repos.length" :icon="GitBranch" title="No repos linked yet" hint="Link a GitHub repository so agents can work on it.">
      <UButton size="sm" variant="outline" @click="showAdd = true">Link first repo</UButton>
    </FactoryState>

    <ul v-else class="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
      <li v-for="r in repos" :key="r.id" class="flex items-start gap-4 px-4 py-3">
        <GitBranch class="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <p class="flex flex-wrap items-center gap-2">
            <a :href="`https://github.com/${r.repo}`" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 text-sm font-medium hover:underline">
              {{ r.repo }} <ExternalLink class="size-3" aria-label="Opens on GitHub" />
            </a>
            <span class="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">{{ r.defaultBranch }}</span>
          </p>
          <p v-if="r.verifyCommands.length" class="mt-1 truncate font-mono text-xs text-muted-foreground">{{ r.verifyCommands.join(' · ') }}</p>
          <p class="mt-0.5 text-xs text-muted-foreground">{{ r.syncedAt ? `Checked on GitHub ${timeAgo(r.syncedAt)}` : 'Not checked on GitHub yet' }}</p>
          <p v-if="r.rulesSkill" class="mt-0.5 text-xs text-muted-foreground">Skill: {{ r.rulesSkill }}</p>
        </div>
        <span class="shrink-0 text-xs text-muted-foreground tabular-nums">Installation {{ r.githubInstallationId }}</span>
      </li>
    </ul>

    <UModal v-model="showAdd">
      <UCard>
        <template #header><h2 class="font-semibold">Link a GitHub repo</h2></template>
        <form class="space-y-4" @submit.prevent="addRepo">
          <UFormGroup label="Repository" required help="owner/name">
            <UInput v-model="form.repo" placeholder="owner/name" class="font-mono" pattern="[^/\s]+/[^/\s]+" required />
          </UFormGroup>
          <UFormGroup label="GitHub App installation ID" required help="The number at the end of the app's installation page address on GitHub.">
            <UInput v-model="form.githubInstallationId" type="number" min="1" required />
          </UFormGroup>
          <UFormGroup label="Default branch"><UInput v-model="form.defaultBranch" /></UFormGroup>
          <UFormGroup label="Verify commands" help="One per line. They run before every push.">
            <UTextarea v-model="form.verifyCommands" :rows="3" class="font-mono text-xs" />
          </UFormGroup>
          <UFormGroup label="Rules skill" help="Folder name under skills/, if this repo has one."><UInput v-model="form.rulesSkill" /></UFormGroup>
          <UFormGroup label="Protected paths" help="One glob per line. Changes there need a person.">
            <UTextarea v-model="form.protectedPaths" :rows="2" class="font-mono text-xs" />
          </UFormGroup>
          <div class="flex justify-end gap-2 pt-1">
            <UButton variant="ghost" color="gray" @click="showAdd = false">Cancel</UButton>
            <UButton type="submit" :loading="busy">Link repo</UButton>
          </div>
        </form>
      </UCard>
    </UModal>
  </div>
</template>
