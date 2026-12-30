<script setup lang="ts">
defineProps<{ label: string; note?: string; disabled?: boolean }>()
const on = defineModel<boolean>({ required: true })
</script>

<template>
  <label class="switch">
    <span class="grow">{{ label }}<small v-if="note">{{ note }}</small></span>
    <input v-model="on" type="checkbox" role="switch" :disabled="disabled" />
    <i aria-hidden="true" />
  </label>
</template>
