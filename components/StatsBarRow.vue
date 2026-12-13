<template>
  <!-- One labelled row of the statistics page with a thin bar under it: label and hint left, value right. -->
  <div class="flex flex-col gap-1.5" :title="`${label} · ${value}`">
    <div class="flex items-baseline gap-2 min-w-0">
      <span class="flex-1 min-w-0 text-sm truncate"
        >{{ label }}<span v-if="hint" class="text-muted"> · {{ hint }}</span></span
      >
      <span class="font-mono tabular-nums text-sm font-bold shrink-0">{{ value }}</span>
    </div>
    <div class="h-1.5 w-full rounded-full bg-default overflow-hidden">
      <div class="h-full rounded-full bg-inverted" :style="{ width: `${width}%` }" />
    </div>
  </div>
</template>

<script setup lang="ts">
const { hint = '' } = defineProps<{
  label: string
  hint?: string
  value: string
  /** Bar length, 0 to 100 (percent of the largest row). */
  width: number
}>()
</script>
