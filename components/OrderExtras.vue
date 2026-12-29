<template>
  <dl
    v-if="rows.length"
    class="p-3 rounded-lg bg-elevated border border-default flex flex-col gap-1 text-sm"
    data-testid="order-extras"
  >
    <div v-for="row in rows" :key="row.label" class="flex justify-between gap-3">
      <dt class="text-muted">{{ row.label }}</dt>
      <dd :class="row.wanted ? 'font-bold' : 'text-muted'">{{ row.value }}</dd>
    </div>
  </dl>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Order } from '~/types'
import { orderExtraRows } from '~/utils/orderExtras'

/** What the customer wants in the bag: chopsticks, condiments, sauce, cutlery. */
const { order } = defineProps<{ order: Order }>()
const { t } = useI18n()
const rows = computed(() => orderExtraRows(order, t))
</script>
