<script setup lang="ts">
const { appName } = useRuntimeConfig().public
useHead({
  htmlAttrs: { lang: 'en' },
  titleTemplate: title => (title ? `${title} · ${appName}` : appName),
})
</script>

<template>
  <!-- a click on a link shows at once that something is loading; own colours, not the default gradient -->
  <NuxtLoadingIndicator color="rgb(var(--color-primary-DEFAULT))" error-color="rgb(var(--error))" />
  <NuxtLayout>
    <NuxtPage />
  </NuxtLayout>
  <UNotifications />
</template>
