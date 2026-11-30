<script setup lang="ts">
defineProps<{ org: { id: string; slug: string; name: string; role: string } }>()
</script>

<template>
  <NuxtLink :to="`/orgs/${org.slug}`" class="block rounded-xl no-underline text-inherit focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
    <UCard class="h-full transition-colors hover:bg-accent/40">
      <template #header>
        <span class="text-base font-semibold">{{ org.name }}</span>
      </template>
      <p class="text-sm text-muted-foreground font-mono">{{ org.slug }}</p>
      <UBadge :label="org.role" size="xs" variant="soft" class="mt-2" />
    </UCard>
  </NuxtLink>
</template>
