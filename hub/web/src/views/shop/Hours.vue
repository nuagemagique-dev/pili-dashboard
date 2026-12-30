<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  DAYS,
  buildHoursInput,
  copyOpeningHours,
  defaultSchedule,
  parseSchedule,
  type OpeningHoursMap,
} from '~/utils/settings'
import { weekday } from '@/lib/format'
import { t } from '@/lib/i18n'
import { readOnly, slug } from '@/lib/session'
import { saveHours, useConfig } from '@/lib/shop'
import { attempt } from '@/lib/toast'
import Choice from '@/ui/Choice.vue'
import DayHours from '@/ui/DayHours.vue'
import Icon from '@/ui/Icon.vue'
import State from '@/ui/State.vue'
import Switch from '@/ui/Switch.vue'

/** The week: when the restaurant is open, and when it takes orders online if that is not the same. */
const config = useConfig()
type Which = 'opening' | 'ordering'
const which = ref<Which>('opening')
const forms = ref<Record<Which, OpeningHoursMap> | null>(null)
const read = (hours: OpeningHoursMap): OpeningHoursMap =>
  copyOpeningHours(Object.fromEntries(DAYS.map(({ key }) => [key, parseSchedule(hours[key])])))
const saved = computed(() => {
  const c = config.data.value
  return c && { opening: read(c.openingHours), ordering: read(c.orderingHours ?? c.openingHours) }
})
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
const dirty = computed(() => forms.value !== null && !same(forms.value, saved.value))
let before: typeof saved.value = null
watch(
  saved,
  (next) => {
    // What somebody is typing is not thrown away by an answer that comes in.
    if (next && (forms.value === null || same(forms.value, before)))
      forms.value = structuredClone(next)
    before = next
  },
  { immediate: true },
)
const hours = computed(() => forms.value?.[which.value] ?? {})
const toggle = (key: string, on: boolean): void => {
  hours.value[key] = on ? defaultSchedule() : null
}
/** The first open day offers its hours to the other open days. */
const firstOpen = computed(() => DAYS.find(({ key }) => hours.value[key])?.key)
const copy = (from: string): void => {
  const model = hours.value[from]
  if (!model) return
  for (const { key } of DAYS) if (hours.value[key]) hours.value[key] = { ...model }
}
const busy = ref(false)
const save = async (): Promise<void> => {
  const f = forms.value
  if (!f || !saved.value) return
  busy.value = true
  const { opening, ordering } = saved.value
  await attempt(async () => {
    if (!same(f.opening, opening)) await saveHours('Opening', buildHoursInput(f.opening))
    if (!same(f.ordering, ordering)) await saveHours('Ordering', buildHoursInput(f.ordering))
    forms.value = null
    await config.reload()
  }, t('saved'))
  forms.value ??= saved.value && structuredClone(saved.value)
  busy.value = false
}
</script>

<template>
  <RouterLink class="back" :to="`/r/${slug}/settings`"
    ><Icon name="chevron-left" />{{ t('nav.settings') }}</RouterLink
  >
  <h1>{{ t('hours.title') }}</h1>
  <State :query="config" />
  <form v-if="forms" class="stack" @submit.prevent="save">
    <Choice
      v-model="which"
      look="seg"
      :label="t('hours.title')"
      :options="[
        { value: 'opening', text: t('hours.opening') },
        { value: 'ordering', text: t('hours.ordering') },
      ]"
    />
    <p class="t14 mute">{{ t(`hours.${which}Help`) }}</p>
    <section class="card">
      <div>
        <div v-for="(day, i) in DAYS" :key="which + day.key" class="hours-day">
          <Switch
            :model-value="Boolean(hours[day.key])"
            :label="weekday(i + 1)"
            :disabled="readOnly"
            v-bind="hours[day.key] ? {} : { note: t('hours.closed') }"
            @update:model-value="toggle(day.key, $event)"
          />
          <DayHours
            v-if="hours[day.key]"
            v-model="hours[day.key]!"
            :name="weekday(i + 1)"
            :disabled="readOnly"
          />
          <button
            v-if="day.key === firstOpen"
            class="btn quiet s"
            type="button"
            :disabled="readOnly"
            @click="copy(day.key)"
          >
            {{ t('hours.copy') }}
          </button>
        </div>
      </div>
    </section>
    <div v-if="dirty" class="sticky-act">
      <button class="btn go big-target" :disabled="busy || readOnly">{{ t('save') }}</button>
    </div>
  </form>
</template>
