<script setup lang="ts">
import { ChevronLeft, Menu, X } from 'lucide-vue-next'

const route = useRoute()
const { appName } = useRuntimeConfig().public
const slug = computed(() => route.params.slug as string | undefined)

// Pending approval count for the nav badge, only on org routes
const { data: approvals, execute } = useFetch<Array<{ status: string }>>(
  () => `/api/orgs/${slug.value}/approvals?status=pending`, { server: false, immediate: false, watch: false },
)
// client only: a count fetched during SSR would not match the first client render
onMounted(() => watch(() => [slug.value, route.path], () => { if (slug.value) execute() }, { immediate: true }))
const pending = computed(() =>
  Array.isArray(approvals.value) ? approvals.value.filter(a => a.status === 'pending').length : 0,
)

const orgName = computed(() => (slug.value ?? '').replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase()))

const mobileOpen = ref(false)
const closeButton = ref<HTMLButtonElement | null>(null)
watch(() => route.path, () => { mobileOpen.value = false })
const backClass = 'inline-flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors'
</script>

<template>
  <div v-if="slug" class="flex h-screen overflow-hidden bg-background">
    <aside class="hidden md:flex flex-col w-56 shrink-0 border-r border-border bg-card">
      <div class="flex items-center gap-2 px-4 h-14 border-b border-border shrink-0">
        <NuxtLink to="/orgs" :class="backClass" aria-label="All organizations"><ChevronLeft class="size-4" /></NuxtLink>
        <span class="font-semibold text-sm truncate">{{ orgName }}</span>
      </div>
      <FactoryNav :slug="slug" :pending="pending" />
    </aside>

    <div class="flex flex-col flex-1 min-w-0 overflow-hidden">
      <header class="md:hidden flex items-center gap-2 px-2 h-14 border-b border-border bg-card shrink-0">
        <button type="button" :class="[backClass, 'size-11']" :aria-expanded="mobileOpen" aria-label="Open navigation" @click="mobileOpen = true">
          <Menu class="size-5" />
        </button>
        <span class="font-semibold text-sm truncate">{{ orgName }}</span>
      </header>

      <USlideover v-model="mobileOpen" side="left" :ui="{ width: 'w-screen max-w-[16rem]' }" :initial-focus="closeButton">
        <div class="flex h-full flex-col bg-card">
          <div class="flex items-center gap-2 px-2 h-14 border-b border-border shrink-0">
            <NuxtLink to="/orgs" :class="[backClass, 'size-11']" aria-label="All organizations"><ChevronLeft class="size-4" /></NuxtLink>
            <span class="flex-1 font-semibold text-sm truncate">{{ orgName }}</span>
            <button ref="closeButton" type="button" :class="[backClass, 'size-11']" aria-label="Close navigation" @click="mobileOpen = false"><X class="size-5" /></button>
          </div>
          <FactoryNav :slug="slug" :pending="pending" @navigate="mobileOpen = false" />
        </div>
      </USlideover>

      <main class="flex-1 overflow-y-auto"><slot /></main>
    </div>
  </div>

  <div v-else class="min-h-screen bg-background">
    <header class="border-b border-border bg-card">
      <nav class="mx-auto flex max-w-7xl items-center gap-4 px-4 py-2 text-sm sm:px-6 lg:px-8" aria-label="Main navigation">
        <span class="mr-auto font-semibold">{{ appName }}</span>
        <NuxtLink to="/orgs" class="inline-flex items-center text-muted-foreground hover:text-foreground" active-class="!text-foreground font-medium">Organizations</NuxtLink>
        <NuxtLink to="/me/inbox" class="inline-flex items-center text-muted-foreground hover:text-foreground" active-class="!text-foreground font-medium">My inbox</NuxtLink>
      </nav>
    </header>
    <main><slot /></main>
  </div>
</template>
