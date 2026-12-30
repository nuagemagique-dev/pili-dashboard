<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { toCents } from '~/utils/money'
import { ago, cents, clock, count, dayLong, dayMonth, moment } from '@/lib/format'
import {
  problemsOf,
  stateOfRow,
  type FleetRow,
  type FleetState,
  type Problem,
  type Summary,
} from '@/lib/fleet'
import { call } from '@/lib/http'
import { t } from '@/lib/i18n'
import { businessDay } from '@/lib/numbers'
import { me, now } from '@/lib/session'
import Choice from '@/ui/Choice.vue'
import Icon from '@/ui/Icon.vue'
import type { IconName } from '@/ui/icons'

/** Every restaurant at once: what needs somebody first, then the table. Each row fills as its restaurant answers. */
const router = useRouter()
const answers = reactive(new Map<string, Summary>())
const ask = async (slug: string): Promise<void> => {
  try {
    answers.set(slug, await call<Summary>('GET', `/api/restaurants/${slug}/summary`))
  } catch {
    const last = answers.get(slug)
    if (last) answers.set(slug, { ...last, down: true })
  }
}
const askAll = (): void => {
  if (!document.hidden) for (const r of me.value?.restaurants ?? []) void ask(r.slug)
}
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  askAll()
  timer = setInterval(askAll, 60_000)
  document.addEventListener('visibilitychange', askAll)
})
onUnmounted(() => {
  clearInterval(timer)
  document.removeEventListener('visibilitychange', askAll)
})

const rows = computed((): FleetRow[] =>
  (me.value?.restaurants ?? [])
    .map((r) => ({ ...r, summary: answers.get(r.slug) ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name)),
)
const troubles = computed(() =>
  rows.value.flatMap((row) => problemsOf(row, now.value).map((problem) => ({ row, problem }))),
)
const alive = computed(() =>
  rows.value.flatMap((r) => (r.summary && !r.summary.down ? [r.summary] : [])),
)
const total = computed(() => alive.value.reduce((sum, s) => sum + toCents(s.sales), 0))
const orders = computed(() => alive.value.reduce((sum, s) => sum + s.orders, 0))
const inState = (state: FleetState): number =>
  rows.value.filter((r) => stateOfRow(r) === state).length
const answering = computed(() =>
  t('fleet.answering', { n: alive.value.length, all: rows.value.length }),
)

const search = ref('')
const filter = ref<'all' | FleetState>('all')
const filters = computed(() => [
  { value: 'all' as const, text: t('fleet.all'), count: rows.value.length },
  ...(['open', 'paused', 'closed', 'down'] as const).flatMap((state) =>
    inState(state)
      ? [{ value: state, text: t(`fleet.state.${state}`), count: inState(state) }]
      : [],
  ),
])
const shown = computed(() =>
  rows.value.filter(
    (r) =>
      (filter.value === 'all' || stateOfRow(r) === filter.value) &&
      r.name.toLowerCase().includes(search.value.trim().toLowerCase()),
  ),
)

const DOT: Record<FleetState, string> = {
  unknown: '',
  down: 'err',
  paused: 'wait',
  open: 'ok',
  closed: '',
}
const ICON: Record<Problem, IconName> = { down: 'circle-x', waiting: 'clock', paused: 'pause' }
/** A restaurant that never answered has no figures to show. */
const figures = ({ summary }: FleetRow): Summary | null => (summary?.at ? summary : null)
const says = ({ summary }: FleetRow, problem: Problem): string =>
  problem === 'waiting'
    ? t('fleet.waiting', { ago: ago(summary?.waitingSince ?? 0, now.value) }, summary?.waiting ?? 1)
    : problem === 'down' && summary?.at
      ? t('fleet.downSince', { time: moment(summary.at * 1000) })
      : t(`fleet.${problem}`)
const stateText = (row: FleetRow): string => {
  const state = stateOfRow(row)
  const next = row.summary?.nextOpeningAt
  return state === 'closed' && next
    ? t('shop.closedUntil', { time: moment(next) })
    : t(`fleet.state.${state}`)
}
</script>

<template>
  <div class="head"><h1>{{ t('nav.restaurants') }}</h1></div>
  <p class="t14 mute under-title">
    {{ dayLong(businessDay()) }} · <span class="num">{{ clock(now) }}</span> · {{ answering }}
  </p>

  <div class="tiles four">
    <div class="card">
      <span class="t14 mute">{{ t('fleet.sales') }}</span
      ><span class="num tile">{{ cents(total) }}</span>
    </div>
    <div class="card">
      <span class="t14 mute">{{ t('fleet.orders') }}</span
      ><span class="num tile">{{ count(orders) }}</span>
    </div>
    <div class="card">
      <span class="t14 mute">{{ t('fleet.open') }}</span
      ><span class="num tile">{{ inState('open') }}</span>
    </div>
    <div class="card">
      <span class="t14 mute">{{ t('fleet.pausedNow') }}</span
      ><span class="num tile">{{ inState('paused') }}</span>
    </div>
  </div>

  <section class="card fix">
    <header>
      <h2>{{ t('fleet.todo') }}</h2>
      <span class="num mute">{{ troubles.length }}</span>
    </header>
    <p v-if="!troubles.length" class="mute">{{ t('fleet.nothing') }}</p>
    <div v-else class="rows">
      <div v-for="{ row, problem } in troubles" :key="row.slug + problem">
        <Icon :name="ICON[problem]" />
        <span class="grow"><b>{{ row.name }}</b> · {{ says(row, problem) }}</span>
        <button v-if="problem === 'down'" class="btn s" type="button" @click="ask(row.slug)">
          {{ t('retry') }}
        </button>
        <button
          v-else
          class="btn s"
          type="button"
          @click="router.push(`/r/${row.slug}${problem === 'waiting' ? '/orders' : ''}`)"
        >
          {{ t('fleet.enter') }}
        </button>
      </div>
    </div>
  </section>

  <div class="bar2">
    <Choice v-model="filter" :label="t('fleet.filter')" :options="filters" />
    <label class="find"
      ><Icon name="search" /><input
        v-model="search"
        type="search"
        :placeholder="t('fleet.search')"
        :aria-label="t('fleet.search')"
    /></label>
  </div>
  <section class="card fleet">
    <div class="hd">
      <span>{{ t('fleet.name') }}</span><span>{{ t('fleet.online') }}</span
      ><span class="right">{{ t('numbers.orders') }}</span>
      <span class="right">{{ t('fleet.todaySales') }}</span><span>{{ t('fleet.toAnswer') }}</span
      ><span>{{ t('fleet.terminal') }}</span><span>{{ t('fleet.lastZ') }}</span><span /><span />
    </div>
    <RouterLink
      v-for="row in shown"
      :key="row.slug"
      class="r"
      :class="{ dead: row.summary?.down }"
      :to="`/r/${row.slug}`"
    >
      <span class="n clip">{{ row.name }}</span>
      <span class="st"
        ><span class="dot" :class="DOT[stateOfRow(row)]" /><span class="clip">{{
          stateText(row)
        }}</span></span
      >
      <span class="m num">{{ figures(row) ? cents(toCents(figures(row)?.sales)) : '–' }}</span>
      <span class="o"
        ><span class="num">{{ figures(row)?.orders ?? '' }}</span
        ><span class="cmdw">
          {{
            figures(row) ? ` ${t('fleet.ordersWord', { count: figures(row)?.orders })}` : ''
          }}</span
        ></span
      >
      <span class="x">{{ row.summary?.waiting || '–' }}</span>
      <span class="x">{{
        row.summary?.terminalSeen ? ago(row.summary.terminalSeen, now) : '–'
      }}</span>
      <span class="x">{{ row.summary?.lastZ ? dayMonth(row.summary.lastZ) : '–' }}</span>
      <span class="x" />
      <span class="go2"><Icon name="chevron-right" /></span>
    </RouterLink>
    <p v-if="!shown.length" class="mute">{{ t('nothingFound') }}</p>
  </section>
</template>
