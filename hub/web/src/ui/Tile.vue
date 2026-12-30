<script setup lang="ts">
defineProps<{
  name: string
  value: string
  note?: string | undefined
  delta?: string | undefined
}>()
</script>

<template>
  <div class="card">
    <span class="t14 mute">{{ name }}</span><span class="num tile">{{ value }}</span>
    <span v-if="delta" class="t14 strong">{{ delta }}</span
    ><span v-if="note" class="t14 mute">{{ note }}</span>
  </div>
</template>
