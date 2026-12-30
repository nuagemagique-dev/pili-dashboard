<script setup lang="ts">
defineProps<{ name: string; note?: string; value: string; extra?: string; share: number }>()
</script>

<template>
  <div class="bar">
    <div class="lab">
      <span>{{ name }} <span v-if="note" class="mute t14 keep">· {{ note }}</span></span>
      <span class="num">{{ value }} <span v-if="extra" class="mute">{{ extra }}</span></span>
    </div>
    <div class="tr"><i :style="{ width: `${share}%`, background: 'var(--d-web)' }" /></div>
  </div>
</template>
