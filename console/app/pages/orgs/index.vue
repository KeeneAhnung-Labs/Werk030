<script setup lang="ts">
import { Plus, Building2 } from 'lucide-vue-next'

useHead({ title: 'Organizations' })
interface OrgRow { id: string; slug: string; name: string; role: string }
const { data, failed, pending, refresh } = await useApi<OrgRow[]>('/api/orgs')
</script>

<template>
  <UContainer class="py-6 space-y-6">
    <h1 class="text-xl font-semibold tracking-tight">My organizations</h1>
    <USkeleton v-if="pending" class="h-40 w-full rounded-xl" aria-label="Loading organizations" />
    <FactoryLoadError v-else-if="failed" what="your organizations" @retry="refresh" />
    <FactoryState v-else-if="!data?.length" :icon="Building2" title="No organizations yet" hint="An organization holds its own agents, budgets and audit log.">
      <UButton size="sm" to="/orgs/new">Create your first organization</UButton>
    </FactoryState>
    <ul v-else class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <li v-for="org in data" :key="org.id"><FactoryOrgCard :org="org" /></li>
      <li>
        <NuxtLink to="/orgs/new"
          class="flex h-full min-h-32 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border text-muted-foreground no-underline hover:border-primary/40 hover:bg-card hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          <Plus class="size-5" aria-hidden="true" />
          <span class="text-sm font-medium">New organization</span>
        </NuxtLink>
      </li>
    </ul>
  </UContainer>
</template>
