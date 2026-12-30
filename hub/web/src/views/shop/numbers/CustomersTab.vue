<script setup lang="ts">
import { computed } from 'vue'
import { count, euros, percent } from '@/lib/format'
import { t } from '@/lib/i18n'
import { askCustomers, type Period } from '@/lib/numbers'
import { useExport } from '@/lib/export'
import { useQuery } from '@/lib/query'
import { slug } from '@/lib/session'
import Bar from '@/ui/Bar.vue'
import State from '@/ui/State.vue'
import Tile from '@/ui/Tile.vue'

const props = defineProps<{ period: Period }>()
const query = useQuery(
  () => `customernumbers:${slug.value}:${props.period.from}:${props.period.to}`,
  () => askCustomers(props.period),
)
const c = computed(() => query.data.value)
const total = computed(() => Math.max(1, (c.value?.newCents ?? 0) + (c.value?.regularsCents ?? 0)))
useExport(
  'clients',
  () => props.period,
  () =>
    c.value && [
      ['', t('nav.customers'), '€'],
      [t('numbers.newOnes'), c.value.newCustomers, c.value.newCents / 100],
      [t('numbers.regulars'), c.value.regulars, c.value.regularsCents / 100],
    ],
)
</script>

<template>
  <State :query="query" />
  <template v-if="c">
    <div class="tiles">
      <Tile :name="t('numbers.newOnes')" :value="count(c.newCustomers)" />
      <Tile :name="t('numbers.regulars')" :value="count(c.regulars)" />
      <Tile
        :name="t('numbers.cameBack')"
        :value="c.firstTimers ? percent(c.cameBack, c.firstTimers) : '–'"
        :note="t('numbers.cameBackHelp', { n: count(c.firstTimers) })"
      />
      <Tile
        :name="t('numbers.slipping')"
        :value="count(c.slipping)"
        :note="t('numbers.slippingHelp')"
      />
    </div>
    <section class="card">
      <header><h2>{{ t('numbers.whoBuys') }}</h2></header>
      <div class="bars">
        <Bar
          :name="t('numbers.regulars')"
          :value="euros(c.regularsCents)"
          :extra="percent(c.regularsCents, total)"
          :share="(100 * c.regularsCents) / total"
        />
        <Bar
          :name="t('numbers.newOnes')"
          :value="euros(c.newCents)"
          :extra="percent(c.newCents, total)"
          :share="(100 * c.newCents) / total"
        />
      </div>
      <RouterLink class="btn quiet" :to="`/r/${slug}/customers`">{{
        t('numbers.seeCustomers')
      }}</RouterLink>
    </section>
  </template>
</template>
