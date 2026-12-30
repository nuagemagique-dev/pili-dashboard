<script setup lang="ts">
import { computed } from 'vue'
import { count, euros, percent } from '@/lib/format'
import { t } from '@/lib/i18n'
import { askService, type Period } from '@/lib/numbers'
import { useExport } from '@/lib/export'
import { useQuery } from '@/lib/query'
import { slug } from '@/lib/session'
import Bar from '@/ui/Bar.vue'
import State from '@/ui/State.vue'
import Tile from '@/ui/Tile.vue'

const props = defineProps<{ period: Period }>()
const query = useQuery(
  () => `service:${slug.value}:${props.period.from}:${props.period.to}`,
  () => askService(props.period),
)
const s = computed(() => query.data.value)
const minutes = (value: number | null): string =>
  value === null ? '–' : t('numbers.minutes', { n: count(value) })
const lost = computed(() => ({
  orders: (s.value?.lost ?? []).reduce((n, l) => n + l.orders, 0),
  cents: (s.value?.lost ?? []).reduce((n, l) => n + l.cents, 0),
}))
const why = (reason: string): string =>
  t(reason === 'FAILED' ? 'numbers.failed' : `orders.cancelReason.${reason.toLowerCase()}`)
const most = computed(() => Math.max(1, ...(s.value?.postcodes ?? []).map((p) => p.orders)))
useExport(
  'service',
  () => props.period,
  () =>
    s.value && [
      [t('numbers.lost'), t('numbers.orders'), '€'],
      ...s.value.lost.map((l) => [why(l.reason), l.orders, l.cents / 100]),
      [],
      [t('numbers.postcode'), t('numbers.orders'), '€'],
      ...s.value.postcodes.map((p) => [
        p.postcode || t('numbers.elsewhere'),
        p.orders,
        p.salesCents / 100,
      ]),
    ],
)
</script>

<template>
  <State :query="query" />
  <template v-if="s">
    <div class="tiles">
      <Tile
        :name="t('numbers.accept')"
        :value="minutes(s.acceptMinutes)"
        :note="t('numbers.halfFaster')"
      />
      <Tile
        :name="t('numbers.ready')"
        :value="minutes(s.readyMinutes)"
        :note="
          s.readyMinutesHigh === null
            ? undefined
            : t('numbers.nineOfTen', { n: count(s.readyMinutesHigh) })
        "
      />
      <Tile
        :name="t('numbers.late')"
        :value="s.measured ? percent(s.late, s.measured) : '–'"
        :note="t('numbers.lateHelp', { n: count(s.measured) })"
      />
      <Tile :name="t('numbers.lost')" :value="count(lost.orders)" :note="euros(lost.cents)" />
    </div>
    <div class="two-col">
      <section class="card">
        <header><h2>{{ t('numbers.where') }}</h2></header>
        <p v-if="!s.postcodes.length" class="mute">{{ t('numbers.noDelivery') }}</p>
        <div class="bars">
          <Bar
            v-for="p in s.postcodes"
            :key="p.postcode"
            :name="p.postcode || t('numbers.elsewhere')"
            :value="count(p.orders)"
            :extra="euros(p.salesCents)"
            :share="(100 * p.orders) / most"
          />
        </div>
      </section>
      <section class="card">
        <header><h2>{{ t('numbers.whyLost') }}</h2></header>
        <p v-if="!s.lost.length" class="mute">{{ t('numbers.noneLost') }}</p>
        <div class="rows">
          <div v-for="l in s.lost" :key="l.reason">
            <span class="grow">{{ why(l.reason) }}</span
            ><span class="num">{{ count(l.orders) }}</span
            ><span class="num mute">{{ euros(l.cents) }}</span>
          </div>
        </div>
      </section>
    </div>
  </template>
</template>
