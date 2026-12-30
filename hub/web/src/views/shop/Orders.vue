<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import { MOBILE_TABS, mobileCards, type MobileTab } from '~/utils/orders'
import { brusselsDateISO } from '~/utils/utils'
import { rings, setRings } from '@/lib/alarm'
import { moment, price } from '@/lib/format'
import { t } from '@/lib/i18n'
import { PAST_PAGE, pastOrders, useOrders, type PastOrder } from '@/lib/orders'
import { now, slug } from '@/lib/session'
import { attempt } from '@/lib/toast'
import Choice from '@/ui/Choice.vue'
import Icon from '@/ui/Icon.vue'
import OrderCard from '@/ui/OrderCard.vue'
import State from '@/ui/State.vue'

/** The orders of the day: one list at a time on a phone, three side by side on a wide screen. Then the past ones. */
type View = MobileTab | 'past'
const orders = useOrders()
const view = ref<View>('new')
const cards = (key: MobileTab) => {
  const today = brusselsDateISO(new Date(now.value))
  return mobileCards(orders.data.value ?? [], key, { completed: today, today })
}
const board = computed(
  () =>
    Object.fromEntries(MOBILE_TABS.map(({ key }) => [key, cards(key)])) as Record<
      MobileTab,
      ReturnType<typeof cards>
    >,
)
// The first answer opens the first list that holds something.
const stop = watch(
  orders.data,
  (list) => {
    if (list === null) return
    view.value =
      (['new', 'kitchen', 'out'] as const).find((key) => board.value[key].length) ?? 'new'
    queueMicrotask(() => stop())
  },
  { immediate: true },
)

const query = matchMedia('(min-width: 1000px)')
const wide = ref(query.matches)
const resized = (): void => {
  wide.value = query.matches
}
query.addEventListener('change', resized)
onScopeDispose(() => query.removeEventListener('change', resized))
const LIVE = ['new', 'kitchen', 'out'] as const
const split = computed(() => wide.value && (LIVE as readonly View[]).includes(view.value))
const choice = computed({
  get: (): View | 'live' => (split.value ? 'live' : view.value),
  set: (next: View | 'live') => {
    view.value = next === 'live' ? 'new' : next
  },
})
const options = computed(() => [
  ...(wide.value
    ? [
        {
          value: 'live' as const,
          text: t('orders.live'),
          count: LIVE.reduce((n, key) => n + board.value[key].length, 0),
        },
      ]
    : LIVE.map((key) => ({
        value: key,
        text: t(`orders.tabs.${key}`),
        count: board.value[key].length,
      }))),
  { value: 'done' as const, text: t('orders.tabs.done'), count: board.value.done.length },
  { value: 'past' as const, text: t('orders.past') },
])

const past = ref<PastOrder[]>([])
const search = ref('')
const more = ref(false)
const loading = ref(false)
let page = 0
let turn = 0
const load = async (fresh: boolean): Promise<void> => {
  const mine = ++turn
  if (fresh) page = 0
  loading.value = true
  await attempt(async () => {
    const list = await pastOrders(search.value.trim(), page + 1)
    if (mine !== turn) return
    page++
    past.value = fresh ? list : [...past.value, ...list]
    more.value = list.length === PAST_PAGE
  })
  if (mine === turn) loading.value = false
}
watch(view, (next) => {
  if (next === 'past' && !past.value.length) void load(true)
})
let typing: ReturnType<typeof setTimeout> | undefined
watch(search, () => {
  clearTimeout(typing)
  typing = setTimeout(() => void load(true), 300)
})
</script>

<template>
  <div class="head">
    <h1>{{ t('nav.orders') }}</h1>
    <button class="btn s" type="button" :aria-pressed="rings" @click="setRings(!rings)">
      <Icon :name="rings ? 'bell' : 'bell-off'" />{{
        t(rings ? 'orders.ringsOn' : 'orders.ringsOff')
      }}
    </button>
  </div>
  <Choice v-model="choice" :label="t('nav.orders')" :options="options" />

  <template v-if="view !== 'past'">
    <State :query="orders" />
    <div v-if="orders.data.value && split" class="board split">
      <div v-for="key in LIVE" :key="key">
        <h2>{{ t(`orders.tabs.${key}`) }}<span class="num mute">{{ board[key].length }}</span></h2>
        <OrderCard v-for="o in board[key]" :key="o.id" :order="o" @changed="orders.reload" />
        <p v-if="!board[key].length" class="card mute">{{ t('orders.none') }}</p>
      </div>
    </div>
    <div v-else-if="orders.data.value" class="board">
      <OrderCard v-for="o in board[view]" :key="o.id" :order="o" @changed="orders.reload" />
      <p v-if="!board[view].length" class="card mute">{{ t('orders.none') }}</p>
    </div>
  </template>

  <template v-else>
    <label class="find"
      ><Icon name="search" /><input
        v-model="search"
        type="search"
        :placeholder="t('orders.searchPast')"
        :aria-label="t('orders.searchPast')"
    /></label>
    <section class="card flush" :aria-busy="loading">
      <p v-if="!past.length && !loading" class="mute">{{ t('nothingFound') }}</p>
      <div class="rows">
        <RouterLink v-for="o in past" :key="o.id" :to="`/r/${slug}/orders/${o.id}`">
          <span class="grow"
            ><b class="clip">{{ o.displayCustomerName }}</b><br />
            <span class="t14 mute"
              >{{ moment(o.createdAt) }} · {{ t(`orders.status.${o.status.toLowerCase()}`) }}</span
            ></span
          >
          <span class="num">{{ price(o.totalPrice) }}</span><Icon name="chevron-right" />
        </RouterLink>
      </div>
      <button v-if="more" class="btn" type="button" :disabled="loading" @click="load(false)">
        {{ t('more') }}
      </button>
    </section>
  </template>
</template>
