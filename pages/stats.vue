<template>
  <div class="md:p-6">
    <!-- Header: desktop title, phone sub-header -->
    <div class="hidden md:block mb-4">
      <h1 class="text-2xl font-bold text-highlighted">{{ t('stats.title') }}</h1>
      <p class="text-sm text-muted mt-0.5">{{ t('stats.subtitle') }}</p>
    </div>
    <div class="md:hidden">
      <PiliSubHeader :title="t('stats.title')" />
    </div>

    <!-- Period -->
    <PiliChipRail
      v-model="period"
      :options="periodOptions"
      :label="t('stats.period')"
      class="md:px-0 mb-2"
    />
    <p class="px-4 md:px-0 mb-4 font-mono text-xs text-muted tabular-nums">
      {{ rangeLabel }}
      <template v-if="stats">
        · {{ t('stats.lastZ') }}
        {{ stats.lastBookingDate ? formatDay(stats.lastBookingDate) : t('stats.none') }}
      </template>
    </p>

    <div v-if="error" class="px-4 md:px-0">
      <div class="rounded-[14px] border border-default bg-elevated p-4 text-sm">
        {{ t('stats.loadFailed') }}
      </div>
    </div>

    <div v-else class="px-4 md:px-0 flex flex-col gap-4">
      <!-- Nothing received for the period -->
      <div
        v-if="stats && stats.days === 0"
        class="rounded-[14px] border border-default bg-elevated p-4 flex flex-col gap-1"
      >
        <span class="text-base font-bold">{{ t('stats.empty.title') }}</span>
        <span class="text-sm text-muted">{{
          stats.lastBookingDate ? t('stats.empty.period') : t('stats.empty.never')
        }}</span>
      </div>

      <!-- Headline numbers -->
      <div class="grid grid-cols-2 lg:grid-cols-5 gap-2 md:gap-3">
        <PiliStatCard
          v-for="card in cards"
          :key="card.label"
          size="lg"
          :label="card.label"
          :value="pending || !stats ? '-' : card.value"
        />
      </div>

      <template v-if="stats && stats.days > 0">
        <!-- Online / offline -->
        <section class="rounded-[14px] border border-default bg-elevated p-4 flex flex-col gap-3">
          <h2 class="text-base font-bold">{{ t('stats.sections.origin') }}</h2>
          <div
            class="h-3 w-full rounded-full overflow-hidden flex gap-[2px] bg-default"
            role="img"
            :aria-label="originSummary"
          >
            <div
              v-for="o in originBars"
              :key="o.origin"
              class="h-full first:rounded-l-full last:rounded-r-full"
              :class="o.origin === 'online' ? 'bg-info' : 'bg-inverted'"
              :style="{ width: `${o.percent}%` }"
              :title="`${t(originKey(o.origin))} · ${o.percent} % · ${money(o.turnoverCents)}`"
            />
          </div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div v-for="o in originBars" :key="o.origin" class="flex items-center gap-2.5 min-w-0">
              <span
                class="size-2.5 rounded-full shrink-0"
                :class="o.origin === 'online' ? 'bg-info' : 'bg-inverted'"
                aria-hidden="true"
              />
              <span class="flex-1 min-w-0 text-sm truncate">
                {{ t(originKey(o.origin)) }}
                <span class="text-muted">· {{ t(`stats.originHints.${o.origin}`) }}</span>
              </span>
              <span class="font-mono tabular-nums text-sm font-bold">{{ o.percent }} %</span>
              <span class="font-mono tabular-nums text-sm text-muted w-28 text-right">{{
                money(o.turnoverCents)
              }}</span>
            </div>
          </div>
        </section>

        <div class="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <!-- Channels -->
          <section class="rounded-[14px] border border-default bg-elevated p-4 flex flex-col gap-3">
            <h2 class="text-base font-bold">{{ t('stats.sections.channels') }}</h2>
            <StatsBarRow
              v-for="c in stats.byChannel"
              :key="c.channel"
              :label="t(channelKey(c.channel))"
              :hint="t('stats.tickets', { count: c.salesCount }, c.salesCount)"
              :value="money(c.turnoverCents)"
              :width="barWidth(c.turnoverCents, channelValues)"
            />
          </section>

          <!-- Peak hours -->
          <section class="rounded-[14px] border border-default bg-elevated p-4 flex flex-col gap-3">
            <div class="flex items-baseline gap-2">
              <h2 class="flex-1 text-base font-bold">{{ t('stats.sections.hours') }}</h2>
              <span v-if="peak" class="font-mono tabular-nums text-xs text-muted">
                {{ t('stats.peak', { hour: hourLabel(peak.hour) }) }}
              </span>
            </div>
            <div v-if="hours.length" class="flex items-end gap-[2px] h-32" role="list">
              <div
                v-for="h in hours"
                :key="h.hour"
                role="listitem"
                class="group relative flex-1 h-full flex flex-col justify-end items-center"
                :aria-label="`${hourLabel(h.hour)} · ${t('stats.tickets', { count: h.salesCount }, h.salesCount)} · ${money(h.turnoverCents)}`"
              >
                <div
                  class="w-full rounded-t-[4px]"
                  :class="peak && h.hour === peak.hour ? 'bg-inverted' : 'bg-brume-700'"
                  :style="{ height: `${barWidth(h.salesCount, hourCounts)}%` }"
                />
                <span
                  class="pointer-events-none absolute bottom-full mb-1 hidden group-hover:block whitespace-nowrap rounded-md border border-default bg-default px-2 py-1 font-mono text-xs tabular-nums z-10"
                  >{{ hourLabel(h.hour) }} ·
                  {{ t('stats.tickets', { count: h.salesCount }, h.salesCount) }} ·
                  {{ money(h.turnoverCents) }}</span
                >
              </div>
            </div>
            <div v-if="hours.length" class="flex gap-[2px] -mt-1">
              <span
                v-for="h in hours"
                :key="h.hour"
                class="flex-1 text-center font-mono tabular-nums text-[10px] text-muted"
                >{{ h.hour % 2 === 0 || hours.length <= 12 ? h.hour : '' }}</span
              >
            </div>
            <p v-else class="text-sm text-muted">{{ t('stats.noHours') }}</p>
            <p v-if="stats.untimedTickets > 0" class="text-xs text-muted">
              {{ t('stats.untimed', { count: stats.untimedTickets }, stats.untimedTickets) }}
            </p>
          </section>

          <!-- Best sellers -->
          <section class="rounded-[14px] border border-default bg-elevated p-4 flex flex-col gap-3">
            <h2 class="text-base font-bold">{{ t('stats.sections.products') }}</h2>
            <p v-if="!stats.topProducts.length" class="text-sm text-muted">
              {{ t('stats.none') }}
            </p>
            <StatsBarRow
              v-for="(p, i) in stats.topProducts"
              :key="`${p.productCode ?? ''}|${p.productName}`"
              :label="`${i + 1}. ${p.productName}`"
              :hint="p.department ?? ''"
              :value="`${formatQuantity(p.quantity, locale)} · ${money(p.turnoverCents)}`"
              :width="barWidth(p.quantity, productQuantities)"
            />
          </section>

          <!-- Payments -->
          <section class="rounded-[14px] border border-default bg-elevated p-4 flex flex-col gap-3">
            <h2 class="text-base font-bold">{{ t('stats.sections.payments') }}</h2>
            <StatsBarRow
              v-for="p in stats.byPayment"
              :key="p.method"
              :label="t(paymentKey(p.method))"
              :value="money(p.amountCents)"
              :width="barWidth(p.amountCents, paymentValues)"
            />
          </section>
        </div>

        <!-- Days, for a range of more than one day -->
        <section
          v-if="stats.byDay.length > 1"
          class="rounded-[14px] border border-default bg-elevated p-4 flex flex-col gap-3"
        >
          <h2 class="text-base font-bold">{{ t('stats.sections.days') }}</h2>
          <StatsBarRow
            v-for="d in [...stats.byDay].reverse()"
            :key="d.bookingDate"
            :label="formatDay(d.bookingDate)"
            :hint="t('stats.tickets', { count: d.salesCount }, d.salesCount)"
            :value="money(d.turnoverCents)"
            :width="barWidth(d.turnoverCents, dayValues)"
          />
        </section>

        <!-- Platforms, from pili-api's own records -->
        <section class="rounded-[14px] border border-default bg-elevated p-4 flex flex-col gap-3">
          <div class="flex flex-col gap-0.5">
            <h2 class="text-base font-bold">{{ t('stats.sections.platforms') }}</h2>
            <p class="text-xs text-muted">{{ t('stats.platformsNote') }}</p>
          </div>
          <p v-if="!stats.platforms.length" class="text-sm text-muted">{{ t('stats.none') }}</p>
          <StatsBarRow
            v-for="p in stats.platforms"
            :key="p.source"
            :label="t(platformKey(p.source))"
            :hint="t('stats.orders', { count: p.orderCount }, p.orderCount)"
            :value="money(p.amountCents)"
            :width="barWidth(p.amountCents, platformValues)"
          />
        </section>

        <p class="text-xs text-muted pb-4">{{ t('stats.footnote') }}</p>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import { centsToEuros } from '~/utils/money'
import {
  POS_SALES_STATS,
  STATS_PERIODS,
  type PosSalesStats,
  type StatsPeriod,
  barWidth,
  channelKey,
  formatQuantity,
  hourSeries,
  originKey,
  paymentKey,
  peakHour,
  percentOf,
  periodRange,
  platformKey,
} from '~/utils/posStats'
import { brusselsDateISO, formatPrice } from '~/utils/utils'

const { t, locale } = useI18n()

const period = ref<StatsPeriod>('yesterday')
// "Yesterday" moves at midnight: a tab left open overnight takes the new day when it comes back into view.
const today = ref(brusselsDateISO())
const refreshToday = () => {
  if (document.visibilityState === 'visible') today.value = brusselsDateISO()
}
onMounted(() => document.addEventListener('visibilitychange', refreshToday))
onBeforeUnmount(() => document.removeEventListener('visibilitychange', refreshToday))
const range = computed(() => periodRange(period.value, today.value))

const { data, pending, error } = await useGqlQuery<{ posSalesStats: PosSalesStats }>(
  POS_SALES_STATS,
  () => ({ ...range.value, topLimit: 10 }),
  { immediate: true, cache: false, server: false },
)
// Only the answer for the range on screen: while another period loads, the old numbers must not show under the
// new dates.
const stats = computed(() => {
  const s = data.value?.posSalesStats
  return s && s.from === range.value.from && s.to === range.value.to ? s : undefined
})

const periodOptions = computed(() =>
  STATS_PERIODS.map((value) => ({ value, label: t(`stats.periods.${value}`) })),
)

const money = (cents: number) => formatPrice(centsToEuros(cents))

const dayFormatter = computed(
  () =>
    new Intl.DateTimeFormat(
      locale.value === 'zh' ? 'zh-CN' : locale.value === 'nl' ? 'nl-BE' : locale.value,
      { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' },
    ),
)
const formatDay = (iso: string) => dayFormatter.value.format(new Date(`${iso}T00:00:00Z`))
const rangeLabel = computed(() =>
  range.value.from === range.value.to
    ? formatDay(range.value.from)
    : `${formatDay(range.value.from)} – ${formatDay(range.value.to)}`,
)
const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00`

const cards = computed(() => {
  const s = stats.value
  return [
    { label: t('stats.cards.turnover'), value: s ? money(s.turnoverCents) : '-' },
    { label: t('stats.cards.tickets'), value: s ? String(s.salesCount) : '-' },
    { label: t('stats.cards.average'), value: s ? money(s.averageTicketCents) : '-' },
    {
      label: t('stats.cards.refunds'),
      value: s ? `${s.refundCount} · ${money(s.refundCents)}` : '-',
    },
    { label: t('stats.cards.vat'), value: s ? money(s.vatCents) : '-' },
  ]
})

const originBars = computed(() => {
  const s = stats.value
  if (!s) return []
  // Offline first: it is the till, the usual majority. A third "other" origin only shows when a newer POS sends a
  // channel this page does not know.
  const positive = s.byOrigin.reduce((sum, o) => sum + Math.max(0, o.turnoverCents), 0)
  return s.byOrigin
    .filter((o) => o.origin !== 'other' || o.turnoverCents !== 0)
    .map((o) => ({ ...o, percent: percentOf(Math.max(0, o.turnoverCents), positive) }))
})
const originSummary = computed(() =>
  originBars.value.map((o) => `${t(originKey(o.origin))} ${o.percent} %`).join(' · '),
)

const channelValues = computed(() => stats.value?.byChannel.map((c) => c.turnoverCents) ?? [])
const hours = computed(() => hourSeries(stats.value?.byHour ?? []))
const hourCounts = computed(() => hours.value.map((h) => h.salesCount))
const peak = computed(() => peakHour(hours.value))
const productQuantities = computed(() => stats.value?.topProducts.map((p) => p.quantity) ?? [])
const paymentValues = computed(() => stats.value?.byPayment.map((p) => p.amountCents) ?? [])
const dayValues = computed(() => stats.value?.byDay.map((d) => d.turnoverCents) ?? [])
const platformValues = computed(() => stats.value?.platforms.map((p) => p.amountCents) ?? [])
</script>
