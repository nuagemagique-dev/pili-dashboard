<script setup lang="ts">
import { computed } from 'vue'
import { encode } from 'uqr'

const props = defineProps<{ text: string; label: string }>()
const square = computed(() => {
  const { data, size } = encode(props.text, { border: 0 })
  return {
    size,
    path: data
      .flatMap((row, y) => row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : [])))
      .join(''),
  }
})
</script>

<template>
  <div class="qr">
    <svg
      :viewBox="`0 0 ${square.size} ${square.size}`"
      role="img"
      :aria-label="label"
      shape-rendering="crispEdges"
    >
      <path :d="square.path" fill="#000" />
    </svg>
  </div>
</template>
