<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { me } from '@/lib/session'
import Shell from '@/ui/Shell.vue'
import Toasts from '@/ui/Toasts.vue'

const route = useRoute()
const bare = computed(() => me.value?.stage !== 'full' || route.name === 'signin')
</script>

<template>
  <RouterView v-if="bare" />
  <Shell v-else>
    <RouterView v-slot="{ Component }">
      <component :is="Component" :key="String(route.params.slug ?? '')" />
    </RouterView>
  </Shell>
  <Toasts />
</template>
