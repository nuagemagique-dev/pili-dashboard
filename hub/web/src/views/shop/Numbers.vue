<script setup lang="ts">
import { computed, defineAsyncComponent, reactive, ref } from 'vue'
import { dayMonth } from '@/lib/format'
import { t } from '@/lib/i18n'
import { PERIODS, businessDay, periodOf, type Period, type PeriodName } from '@/lib/numbers'
import Choice from '@/ui/Choice.vue'
import Icon from '@/ui/Icon.vue'
import { exporting } from '@/lib/export'

/** The figures of the online orders, one question a tab. The period stays when the tab changes. */
const TABS = {
  sales: defineAsyncComponent(() => import('@/views/shop/numbers/Sales.vue')),
  menu: defineAsyncComponent(() => import('@/views/shop/numbers/MenuTab.vue')),
  service: defineAsyncComponent(() => import('@/views/shop/numbers/Service.vue')),
  customers: defineAsyncComponent(() => import('@/views/shop/numbers/CustomersTab.vue')),
  accounting: defineAsyncComponent(() => import('@/views/shop/numbers/Accounting.vue')),
}
type Tab = keyof typeof TABS
const tab = ref<Tab>('sales')
const name = ref<PeriodName>('month4')
const today = businessDay()
const own = reactive(periodOf('month4'))
const DAY_MS = 86_400_000
const ownValid = computed(
  () =>
    own.from !== '' &&
    own.to !== '' &&
    own.from <= own.to &&
    own.to <= today &&
    Date.parse(own.to) - Date.parse(own.from) <= 365 * DAY_MS,
)
let last = periodOf('month4')
const period = computed((): Period => {
  if (name.value !== 'dates') last = periodOf(name.value)
  else if (ownValid.value) last = { ...own }
  return last
})
const move = (event: KeyboardEvent): void => {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
  if (step === undefined) return
  const names = Object.keys(TABS) as Tab[]
  tab.value = names[(names.indexOf(tab.value) + step + names.length) % names.length] ?? 'sales'
  document.getElementById(`tab-${tab.value}`)?.focus()
}
</script>

<template>
  <div class="head">
    <h1>{{ t('nav.numbers') }}</h1>
    <button class="btn go" type="button" :disabled="!exporting" @click="exporting?.()">
      <Icon name="download" />{{ t('numbers.export') }}
    </button>
  </div>
  <div class="under" role="tablist" :aria-label="t('nav.numbers')" @keydown="move">
    <button
      v-for="(_, key) in TABS"
      :id="`tab-${key}`"
      :key="key"
      type="button"
      role="tab"
      aria-controls="figures"
      :aria-selected="tab === key"
      :tabindex="tab === key ? 0 : -1"
      @click="tab = key"
    >
      {{ t(`numbers.tab.${key}`) }}
    </button>
  </div>
  <Choice
    v-model="name"
    :label="t('numbers.period')"
    :options="PERIODS.map((value) => ({ value, text: t(`numbers.periods.${value}`) }))"
  />
  <div v-if="name === 'dates'" class="pair">
    <label class="field"
      ><span>{{ t('days.from') }}</span><input v-model="own.from" type="date" :max="today"
    /></label>
    <label class="field"
      ><span>{{ t('days.to') }}</span
      ><input v-model="own.to" type="date" :min="own.from" :max="today"
    /></label>
  </div>
  <p v-if="name === 'dates' && !ownValid" class="err-text">{{ t('numbers.badDates') }}</p>
  <p class="t14 mute">
    <span class="num"
      >{{ dayMonth(period.from)
      }}<template v-if="period.to !== period.from"> – {{ dayMonth(period.to) }}</template></span
    >
    · {{ t('numbers.onlineOnly') }}
  </p>
  <div id="figures" class="stack" role="tabpanel" :aria-labelledby="`tab-${tab}`">
    <component :is="TABS[tab]" :period="period" />
  </div>
</template>
