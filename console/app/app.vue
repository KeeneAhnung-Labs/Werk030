<script setup lang="ts">
const { appName } = useRuntimeConfig().public
useHead({
  htmlAttrs: { lang: 'en' },
  titleTemplate: title => (title ? `${title} · ${appName}` : appName),
})
</script>

<template>
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
  <UNotifications />
</template>
