<script setup lang="ts">
import {
  LayoutDashboard, Bot, CircleDot, ShieldCheck, Repeat2, GitBranch, Wallet, Kanban,
  Bell, Settings, BookOpen, FileText, Megaphone,
} from 'lucide-vue-next'

const props = defineProps<{ slug: string; pending: number }>()
defineEmits<{ navigate: [] }>()
const route = useRoute()

const groups = computed(() => {
  const base = `/orgs/${props.slug}`
  return [
    { label: 'Workspace', items: [
      { label: 'Dashboard', icon: LayoutDashboard, to: base, exact: true },
      { label: 'Approvals', icon: ShieldCheck, to: `${base}/approvals`, badge: props.pending },
      { label: 'Runs', icon: CircleDot, to: `${base}/runs` },
      { label: 'Agents', icon: Bot, to: `${base}/agents` },
      { label: 'Cards', icon: Kanban, to: `${base}/cards` },
    ] },
    { label: 'Requests', items: [
      { label: 'Business request', icon: FileText, to: `${base}/requests/new-business` },
      { label: 'Marketing request', icon: Megaphone, to: `${base}/requests/new-marketing` },
      { label: 'Lessons', icon: BookOpen, to: `${base}/lessons` },
    ] },
    { label: 'Configure', items: [
      { label: 'Repos', icon: GitBranch, to: `${base}/repos` },
      { label: 'Budgets', icon: Wallet, to: `${base}/budgets` },
      { label: 'Routines', icon: Repeat2, to: `${base}/routines` },
      { label: 'Settings', icon: Settings, to: `${base}/settings` },
    ] },
  ]
})

const isActive = (item: { to: string; exact?: boolean }) =>
  route.path === item.to || (!item.exact && route.path.startsWith(`${item.to}/`))
const linkClass = (active: boolean) => [
  'flex items-center gap-2.5 rounded-md border-l-2 px-3 py-2 text-sm no-underline transition-colors',
  active ? 'border-primary bg-accent text-foreground font-medium' : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-accent/40',
]
</script>

<template>
  <nav class="flex-1 overflow-y-auto py-3 px-2 space-y-4" aria-label="Main navigation">
    <div v-for="group in groups" :key="group.label">
      <p class="px-3 mb-1 text-xs font-semibold text-muted-foreground">{{ group.label }}</p>
      <NuxtLink v-for="item in group.items" :key="item.to" :to="item.to"
        :aria-current="isActive(item) ? 'page' : undefined" :class="linkClass(isActive(item))" @click="$emit('navigate')">
        <component :is="item.icon" class="size-4 shrink-0" aria-hidden="true" />
        <span class="flex-1">{{ item.label }}</span>
        <UBadge v-if="item.badge" size="xs" color="warning" variant="soft" :aria-label="`${item.badge} waiting`">{{ item.badge }}</UBadge>
      </NuxtLink>
    </div>
  </nav>
  <div class="border-t border-border p-2 shrink-0">
    <NuxtLink to="/me/inbox" :class="linkClass(false)" @click="$emit('navigate')">
      <Bell class="size-4 shrink-0" aria-hidden="true" />
      <span class="flex-1">My inbox</span>
    </NuxtLink>
  </div>
</template>
