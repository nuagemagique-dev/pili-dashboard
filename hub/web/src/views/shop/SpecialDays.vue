<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import {
  advanceOpeningDate,
  isValidAdvanceDays,
  MAX_ADVANCE_DAYS,
  type AdvanceOrderDate,
} from '~/utils/advanceDates'
import { overrideDetail, type ScheduleOverride } from '~/utils/settings'
import { brusselsDateISO } from '~/utils/utils'
import { dayFull, dayLong } from '@/lib/format'
import { t } from '@/lib/i18n'
import { readOnly, slug } from '@/lib/session'
import { deleteAdvanceDate, deleteOverride, saveAdvanceDate, useSpecialDays } from '@/lib/shop'
import { attempt } from '@/lib/toast'
import CloseDay from '@/ui/CloseDay.vue'
import Icon from '@/ui/Icon.vue'
import Sheet from '@/ui/Sheet.vue'
import State from '@/ui/State.vue'

/** The days unlike the others: closed, other hours, or open to orders several days before. */
const days = useSpecialDays()
const overrides = computed(() =>
  [...(days.data.value?.scheduleOverrides ?? [])].sort((a, b) => a.date.localeCompare(b.date)),
)
const advance = computed(() =>
  [...(days.data.value?.advanceOrderDates ?? [])].sort((a, b) => a.date.localeCompare(b.date)),
)

const closing = ref(false)
const edited = ref<ScheduleOverride | undefined>()
const edit = (o?: ScheduleOverride): void => {
  edited.value = o
  closing.value = true
}
const done = (): void => {
  closing.value = false
  void days.reload()
}
const remove = async (): Promise<void> => {
  const date = edited.value?.date
  if (date !== undefined && (await attempt(() => deleteOverride(date), t('days.back')))) done()
}

const planning = ref(false)
const known = ref(false)
const form = reactive({ date: '', daysInAdvance: 3, note: '' })
const plan = (a?: AdvanceOrderDate): void => {
  known.value = a !== undefined
  Object.assign(form, a ? { ...a, note: a.note ?? '' } : { date: '', daysInAdvance: 3, note: '' })
  planning.value = true
}
const planned = (): void => {
  planning.value = false
  void days.reload()
}
const savePlan = async (): Promise<void> => {
  if (await attempt(() => saveAdvanceDate({ ...form, note: form.note.trim() || null }), t('saved')))
    planned()
}
const dropPlan = async (): Promise<void> => {
  if (await attempt(() => deleteAdvanceDate(form.date), t('days.back'))) planned()
}
</script>

<template>
  <RouterLink class="back" :to="`/r/${slug}/settings`"
    ><Icon name="chevron-left" />{{ t('nav.settings') }}</RouterLink
  >
  <h1>{{ t('days.title') }}</h1>
  <State :query="days" />
  <div v-if="days.data.value" class="two-col">
    <section class="card flush">
      <header>
        <h2>{{ t('days.closedTitle') }}</h2>
        <button class="btn s" type="button" :disabled="readOnly" @click="edit()">
          <Icon name="plus" />{{ t('coupons.addShort') }}
        </button>
      </header>
      <p v-if="!overrides.length" class="mute">{{ t('days.none') }}</p>
      <div class="rows">
        <button v-for="o in overrides" :key="o.date" class="row" type="button" @click="edit(o)">
          <span class="grow"
            ><b>{{ dayLong(o.date) }}</b><br /><span class="t14 mute">{{
              [o.closed ? t('hours.closed') : '', overrideDetail(o)].filter(Boolean).join(' · ')
            }}</span></span
          ><Icon name="chevron-right" />
        </button>
      </div>
    </section>
    <section class="card flush">
      <header>
        <h2>{{ t('days.advanceTitle') }}</h2>
        <button class="btn s" type="button" :disabled="readOnly" @click="plan()">
          <Icon name="plus" />{{ t('coupons.addShort') }}
        </button>
      </header>
      <p class="t14 mute">{{ t('days.advanceHelp') }}</p>
      <div class="rows">
        <button v-for="a in advance" :key="a.date" class="row" type="button" @click="plan(a)">
          <span class="grow"
            ><b>{{ dayLong(a.date) }}</b><br /><span class="t14 mute"
              >{{ t('days.opensOn', { day: dayLong(advanceOpeningDate(a.date, a.daysInAdvance)) })
              }}<template v-if="a.note"> · {{ a.note }}</template></span
            ></span
          ><Icon name="chevron-right" />
        </button>
      </div>
    </section>
  </div>
  <Sheet v-model="closing" :title="edited ? dayFull(edited.date) : t('home.act.close')">
    <CloseDay v-bind="edited ? { edited } : {}" @done="done" />
    <button v-if="edited" class="btn bad" type="button" :disabled="readOnly" @click="remove">
      {{ t('days.asUsual') }}
    </button>
  </Sheet>
  <Sheet v-model="planning" :title="t('days.advanceTitle')">
    <form class="stack" @submit.prevent="savePlan">
      <label class="field"
        ><span>{{ t('numbers.day') }}</span
        ><input v-model="form.date" type="date" :min="brusselsDateISO()" :disabled="known" required
      /></label>
      <label class="field"
        ><span>{{ t('days.howMany') }}</span
        ><input
          v-model.number="form.daysInAdvance"
          type="number"
          min="1"
          :max="MAX_ADVANCE_DAYS"
          inputmode="numeric"
        />
        <small v-if="form.date && isValidAdvanceDays(form.daysInAdvance)">{{
          t('days.opensOn', { day: dayLong(advanceOpeningDate(form.date, form.daysInAdvance)) })
        }}</small></label
      >
      <label class="field"
        ><span>{{ t('days.note') }}</span><input v-model="form.note" maxlength="200"
      /></label>
      <button
        class="btn go"
        :disabled="readOnly || !form.date || !isValidAdvanceDays(form.daysInAdvance)"
      >
        {{ t('save') }}
      </button>
      <button v-if="known" class="btn bad" type="button" :disabled="readOnly" @click="dropPlan">
        {{ t('days.asUsual') }}
      </button>
    </form>
  </Sheet>
</template>
