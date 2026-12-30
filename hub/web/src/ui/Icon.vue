<script setup lang="ts">
import { ICONS, type IconName } from '@/ui/icons'

defineProps<{ name: IconName }>()
</script>

<template>
  <!-- eslint-disable-next-line vue/no-v-html -- path data of our own build -->
  <svg class="i" viewBox="0 0 24 24" aria-hidden="true" v-html="ICONS[name]" />
</template>
