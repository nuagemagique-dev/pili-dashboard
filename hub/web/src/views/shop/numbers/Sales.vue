<script setup lang="ts">
import { computed } from 'vue'
import {
  arrow,
  cents,
  change,
  count,
  dayFull,
  dayShort,
  euros,
  percent,
  weekday,
} from '@/lib/format'
import { t } from '@/lib/i18n'
import { askSales, type Period, type Share } from '@/lib/numbers'
import { useExport } from '@/lib/export'
import { useQuery } from '@/lib/query'
import { slug } from '@/lib/session'
import Bar from '@/ui/Bar.vue'
import ChartCard from '@/ui/ChartCard.vue'
import DayChart from '@/ui/DayChart.vue'
import HeatMap from '@/ui/HeatMap.vue'
import State from '@/ui/State.vue'
import Tile from '@/ui/Tile.vue'

const props = defineProps<{ period: Period }>()
const query = useQuery(
  () => `sales:${slug.value}:${props.period.from}:${props.period.to}`,
  () => askSales(props.period),
)
const s = computed(() => query.data.value)

/** The period in one sentence: a difference is said only when it is more than chance. */
const says = computed(() => {
  const usual = s.value?.usual
  if (!s.value?.orders) return t('numbers.noSaleYet')
  if (!usual || usual.evidence === 'TOO_FEW') return t('numbers.tooFew')
  if (usual.evidence === 'STABLE') return t('numbers.stable')
  const up = usual.comparedOrders >= usual.orders
  const part = percent(Math.abs(usual.comparedOrders - usual.orders), usual.orders)
  return t(up ? 'numbers.above' : 'numbers.below', { part })
})
const compare = (now: number, before: number): string =>
  s.value?.usual?.evidence === 'CHANGED'
    ? `${arrow(now, before)} ${change(now, before)}`
    : `= ${t('numbers.normal')}`
const share = (key: string): Share | undefined => s.value?.byType.find((x) => x.key === key)
const channels = computed(() => s.value?.byChannel ?? [])
const channel = (key: string): string =>
  t(`numbers.channel.${['web', 'app'].includes(key) ? key : 'other'}`)
const byDay = computed(() =>
  (s.value?.byDay ?? []).map((d) => [
    dayShort(d.day),
    cents(d.salesCents),
    count(d.orders),
    d.usualCents === null ? '–' : cents(d.usualCents),
  ]),
)
const hours = computed(() =>
  (s.value?.byHour ?? []).map((h) => [`${weekday(h.weekday)} ${h.hour} h`, count(h.orders)]),
)
useExport(
  'ventes',
  () => props.period,
  () =>
    s.value && [
      [
        t('numbers.day'),
        `${t('numbers.sales')} (€)`,
        t('numbers.orders'),
        `${t('numbers.usual')} (€)`,
      ],
      ...s.value.byDay.map((d) => [
        d.day,
        d.salesCents / 100,
        d.orders,
        d.usualCents === null ? null : d.usualCents / 100,
      ]),
    ],
)
</script>

<template>
  <State :query="query" />
  <template v-if="s">
    <p class="says">{{ says }}</p>
    <p v-if="s.firstDay && s.firstDay > s.from" class="t14 mute">
      {{ t('numbers.since', { day: dayFull(s.firstDay) }) }}
    </p>
    <div class="tiles">
      <Tile
        :name="t('numbers.sales')"
        :value="euros(s.salesCents)"
        :delta="s.usual ? compare(s.usual.comparedCents, s.usual.salesCents) : undefined"
        :note="s.usual ? `${t('numbers.usualWord')} ${euros(s.usual.salesCents)}` : undefined"
      />
      <Tile
        :name="t('numbers.orders')"
        :value="count(s.orders)"
        :delta="s.usual ? compare(s.usual.comparedOrders, s.usual.orders) : undefined"
        :note="s.usual ? `${t('numbers.usualWord')} ${count(s.usual.orders)}` : undefined"
      />
      <Tile
        :name="t('numbers.basketTitle')"
        :value="s.orders ? cents(s.salesCents / s.orders) : '–'"
      />
      <Tile
        :name="t('orders.delivery')"
        :value="percent(share('DELIVERY')?.orders ?? 0, s.orders)"
        :note="t('numbers.ofOrders')"
      />
    </div>
    <template v-if="s.orders">
      <ChartCard
        v-if="s.byDay.length > 1"
        :title="t('numbers.perDay')"
        :head="[t('numbers.day'), t('numbers.sales'), t('numbers.orders'), t('numbers.usual')]"
        :rows="byDay"
      >
        <DayChart :days="s.byDay" :height="240" />
      </ChartCard>
      <div class="two-col">
        <ChartCard
          :title="t('numbers.when')"
          :note="t('numbers.whenHelp')"
          :head="[t('numbers.slotHead'), t('numbers.orders')]"
          :rows="hours"
        >
          <HeatMap :hours="s.byHour" :open-days="s.openDays" />
        </ChartCard>
        <section class="card">
          <header><h2>{{ t('numbers.how') }}</h2></header>
          <div class="bars">
            <Bar
              v-for="x in s.byType"
              :key="x.key"
              :name="t(x.key === 'DELIVERY' ? 'orders.delivery' : 'orders.pickup')"
              :value="euros(x.salesCents)"
              :extra="percent(x.salesCents, s.salesCents)"
              :share="(100 * x.salesCents) / Math.max(1, s.salesCents)"
            />
          </div>
          <template v-if="channels.length > 1">
            <h2>{{ t('numbers.from') }}</h2>
            <div class="bars">
              <Bar
                v-for="x in channels"
                :key="x.key"
                :name="channel(x.key)"
                :value="euros(x.salesCents)"
                :extra="percent(x.salesCents, s.salesCents)"
                :share="(100 * x.salesCents) / Math.max(1, s.salesCents)"
              />
            </div>
          </template>
        </section>
      </div>
    </template>
  </template>
</template>
