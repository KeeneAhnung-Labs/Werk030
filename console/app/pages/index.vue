<script setup lang="ts">
// Dev mode: mock session is auto-created, skip API check
if (import.meta.dev) {
  navigateTo('/orgs')
} else {
  const { data } = await useFetch('/api/orgs')
  if (data.value && !('_degraded' in (data.value as object))) {
    navigateTo('/orgs')
  } else {
    navigateTo('/api/auth/login')
  }
}
</script>
<template><div /></template>
