<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { hasText } from '~/utils/guards'
import { receivedAt } from '~/utils/orders'
import { shiftBrusselsDate } from '~/utils/utils'
import {
  ago,
  arrow,
  cents,
  change,
  clock,
  count,
  dayLong,
  dayShort,
  moment,
  price,
} from '@/lib/format'
import { t } from '@/lib/i18n'
import { putBack, useMenu, type MenuProduct } from '@/lib/menu'
import { askSales, askToday, businessDay } from '@/lib/numbers'
import { useOrders } from '@/lib/orders'
import { useQuery } from '@/lib/query'
import { now, readOnly, slug } from '@/lib/session'
import { resumeOrdering, setDeliveries, useConfig, useDeliveries, useSpecialDays } from '@/lib/shop'
import { attempt } from '@/lib/toast'
import ChartCard from '@/ui/ChartCard.vue'
import CloseDay from '@/ui/CloseDay.vue'
import DayChart from '@/ui/DayChart.vue'
import Icon from '@/ui/Icon.vue'
import PauseOptions from '@/ui/PauseOptions.vue'
import Sheet from '@/ui/Sheet.vue'
import State from '@/ui/State.vue'

/** What needs an answer now, how today goes, the four gestures of a service, and the last two weeks. */
const router = useRouter()
const today = businessDay()
const orders = useOrders()
const config = useConfig()
const deliveries = useDeliveries()
const menu = useMenu()
const days = useSpecialDays()
const now1 = useQuery(() => `today:${slug.value}`, askToday, ['order', 'status'])
const weeks = useQuery(
  () => `home:${slug.value}:${today}`,
  () => askSales({ from: shiftBrusselsDate(today, -14), to: shiftBrusselsDate(today, -1) }),
)

const soldOut = computed(() =>
  (menu.data.value?.products ?? []).filter((p) => p.isVisible && !p.isAvailable),
)
/** Sold out for so long without an end, it was probably forgotten. */
const FORGOTTEN_MS = 2 * 86_400_000
const isForgotten = (p: MenuProduct): boolean =>
  p.soldOutUntil === null &&
  hasText(p.soldOutAt) &&
  now.value - new Date(p.soldOutAt).getTime() > FORGOTTEN_MS
const forgotten = computed(() => soldOut.value.filter(isForgotten))
const waiting = computed(() => (orders.data.value ?? []).filter((o) => o.status === 'PENDING'))
const stopped = computed(() => config.data.value?.orderingEnabled === false)
const noDeliveries = computed(() => {
  const d = deliveries.data.value
  return d !== null && d.deliveryOffered && !d.deliveryEnabled
})
const todo = computed(
  () =>
    waiting.value.length +
    forgotten.value.length +
    (stopped.value ? 1 : 0) +
    (noDeliveries.value ? 1 : 0),
)

/** What is special in the next three weeks; days in a row with the same news are one line. */
const know = computed(() => {
  const d = days.data.value
  if (!d) return []
  const limit = shiftBrusselsDate(today, 21)
  const all = [
    ...d.scheduleOverrides.map((o) => ({
      day: o.date.slice(0, 10),
      text: o.closed ? t('home.closedDay') : t('home.otherHours'),
      note: o.note,
    })),
    ...d.advanceOrderDates.map((a) => ({
      day: a.date,
      text: t('home.advance', { days: a.daysInAdvance }, a.daysInAdvance),
      note: a.note,
    })),
  ]
    .filter((x) => x.day >= today && x.day <= limit)
    .sort((a, b) => a.day.localeCompare(b.day))
  const lines: ((typeof all)[number] & { last: string })[] = []
  for (const x of all) {
    const before = lines.find(
      (l) => l.text === x.text && l.note === x.note && shiftBrusselsDate(l.last, 1) === x.day,
    )
    if (before) before.last = x.day
    else lines.push({ ...x, last: x.day })
  }
  return lines
})

const pausing = ref(false)
const closing = ref(false)
const resume = async (): Promise<void> => {
  if (await attempt(resumeOrdering, t('shop.resumed'))) await config.reload()
}
const resumeDeliveries = async (): Promise<void> => {
  if (await attempt(() => setDeliveries(true), t('shop.deliveriesOn'))) await deliveries.reload()
}
const rows = computed(() =>
  (weeks.data.value?.byDay ?? []).map((d) => [
    dayShort(d.day),
    cents(d.salesCents),
    count(d.orders),
    d.usualCents === null ? '–' : cents(d.usualCents),
  ]),
)
</script>

<template>
  <div class="head">
    <h1>{{ t('nav.home') }}</h1>
    <span class="mute">{{ dayLong(today) }} · <span class="num">{{ clock(now) }}</span></span>
  </div>
  <State v-if="!config.data.value && config.error.value" :query="config" />
  <div v-else class="grid home">
    <section class="card todo">
      <header>
        <h2>{{ t('home.todo') }}</h2>
        <span class="num mute">{{ todo }}</span>
      </header>
      <State v-if="!orders.data.value" :query="orders" />
      <p v-else-if="!todo" class="mute">{{ t('home.nothing') }}</p>
      <div v-else class="rows">
        <div v-for="o in waiting.slice(0, 5)" :key="o.id">
          <span class="dot wait" />
          <span class="grow"
            >{{ t('home.waiting', { ago: ago(receivedAt(o), now) }) }} ·
            <span class="num mute">{{ price(o.totalPrice) }}</span></span
          >
          <button class="btn go s" type="button" @click="router.push(`/r/${slug}/orders/${o.id}`)">
            {{ t('see') }}
          </button>
        </div>
        <div v-if="stopped">
          <span class="dot wait" />
          <span class="grow">{{
            config.data.value?.orderingPausedUntil
              ? t('shop.pausedUntil', { time: moment(config.data.value.orderingPausedUntil) })
              : t('home.pausedOpen')
          }}</span>
          <button class="btn s" type="button" :disabled="readOnly" @click="resume">
            {{ t('shop.resumeShort') }}
          </button>
        </div>
        <div v-if="noDeliveries">
          <span class="dot wait" />
          <span class="grow">{{ t('home.noDeliveries') }}</span>
          <button class="btn s" type="button" :disabled="readOnly" @click="resumeDeliveries">
            {{ t('shop.deliveriesResume') }}
          </button>
        </div>
        <div v-for="p in forgotten.slice(0, 4)" :key="p.id">
          <span class="dot wait" />
          <span class="grow">{{
            t('home.forgotten', { name: p.name, ago: ago(p.soldOutAt ?? 0, now) })
          }}</span>
          <button class="btn s" type="button" :disabled="readOnly" @click="putBack(p, menu.reload)">
            {{ t('menu.putBack') }}
          </button>
        </div>
      </div>
    </section>

    <section class="card now">
      <header><h2>{{ t('home.today') }}</h2></header>
      <State :query="now1" />
      <template v-if="now1.data.value">
        <span class="num hero">{{ cents(now1.data.value.salesCents) }}</span>
        <div v-if="now1.data.value.usualCents !== null" class="delta">
          <b v-if="now1.data.value.evidence === 'CHANGED'"
            >{{ arrow(now1.data.value.salesCents, now1.data.value.usualCents) }}
            {{ change(now1.data.value.salesCents, now1.data.value.usualCents) }}</b
          >
          <b v-else-if="now1.data.value.evidence === 'STABLE'">= {{ t('numbers.normal') }}</b>
          <span class="mute"
            >{{ t('home.usualNow') }}
            <span class="num">{{ cents(now1.data.value.usualCents) }}</span></span
          >
        </div>
        <p class="t14 mute">
          {{ t('home.orders', { count: now1.data.value.orders })
          }}<template v-if="now1.data.value.orders">
            · {{ t('numbers.basket') }}
            <span class="num">{{
              cents(now1.data.value.salesCents / now1.data.value.orders)
            }}</span></template
          ><template v-if="now1.data.value.ahead">
            · {{ t('home.ahead', { count: now1.data.value.ahead }) }}</template
          >
        </p>
        <RouterLink class="btn quiet" :to="`/r/${slug}/orders`">{{
          t('home.seeOrders')
        }}</RouterLink>
      </template>
    </section>

    <div class="acts">
      <RouterLink class="btn" :to="`/r/${slug}/menu?do=out`"
        ><Icon name="ban" />{{ t('home.act.out') }}</RouterLink
      >
      <button class="btn" type="button" @click="pausing = true">
        <Icon name="pause" />{{ t('home.act.pause') }}
      </button>
      <button class="btn" type="button" @click="closing = true">
        <Icon name="calendar-off" />{{ t('home.act.close') }}
      </button>
      <RouterLink class="btn" :to="`/r/${slug}/menu?do=price`"
        ><Icon name="tag" />{{ t('home.act.price') }}</RouterLink
      >
    </div>

    <section class="card out">
      <header>
        <h2>{{ t('home.soldOut') }}</h2>
        <span class="num mute">{{ soldOut.length }}</span>
      </header>
      <State v-if="!menu.data.value" :query="menu" />
      <p v-else-if="!soldOut.length" class="mute">{{ t('home.allOnSale') }}</p>
      <div v-else class="rows">
        <div v-for="p in soldOut.slice(0, 6)" :key="p.id">
          <span class="grow"
            >{{ p.name }}<br /><span class="t14 mute">{{
              p.soldOutUntil ? t('menu.backAt', { time: moment(p.soldOutUntil) }) : t('menu.noEnd')
            }}</span></span
          >
          <button class="btn s" type="button" :disabled="readOnly" @click="putBack(p, menu.reload)">
            {{ t('menu.putBack') }}
          </button>
        </div>
      </div>
      <RouterLink
        v-if="soldOut.length > 6"
        class="btn quiet"
        :to="`/r/${slug}/menu?show=soldOut`"
        >{{ t('home.seeAll') }}</RouterLink
      >
    </section>

    <ChartCard
      v-if="weeks.data.value"
      class="chart"
      :title="t('home.twoWeeks')"
      :head="[t('numbers.day'), t('numbers.sales'), t('numbers.orders'), t('numbers.usual')]"
      :rows="rows"
    >
      <DayChart :days="weeks.data.value.byDay" :height="200" />
    </ChartCard>
    <section v-else class="card chart"><State :query="weeks" /></section>

    <section v-if="know.length" class="card know">
      <header><h2>{{ t('home.know') }}</h2></header>
      <div class="rows">
        <RouterLink v-for="k in know" :key="k.day + k.text" :to="`/r/${slug}/settings/days`">
          <span class="grow"
            ><b
              >{{ dayLong(k.day)
              }}<template v-if="k.last !== k.day"> – {{ dayLong(k.last) }}</template></b
            >
            · {{ k.text }}<span v-if="k.note" class="mute"> · {{ k.note }}</span></span
          >
          <Icon name="chevron-right" />
        </RouterLink>
      </div>
    </section>
  </div>

  <Sheet v-model="pausing" :title="t('home.act.pause')">
    <template v-if="stopped">
      <p>{{ t('shop.paused') }}</p>
      <button
        class="btn go"
        type="button"
        :disabled="readOnly"
        @click="
          resume();
          pausing = false
        "
      >
        {{ t('shop.resume') }}
      </button>
    </template>
    <PauseOptions
      v-else
      @done="
        config.reload();
        pausing = false
      "
    />
  </Sheet>
  <Sheet v-model="closing" :title="t('home.act.close')"
    ><CloseDay
      @done="
        days.reload();
        closing = false
      "
  /></Sheet>
</template>
