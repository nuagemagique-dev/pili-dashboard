<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import { hasText } from '~/utils/guards'
import { defaultOverrideDate } from '~/utils/scheduleOverride'
import {
  buildOverrideInputs,
  emptyOverrideForm,
  overrideDates,
  overrideToForm,
  type ScheduleOverride,
} from '~/utils/settings'
import { brusselsDateISO } from '~/utils/utils'
import { t } from '@/lib/i18n'
import { readOnly } from '@/lib/session'
import { saveOverride } from '@/lib/shop'
import { attempt } from '@/lib/toast'
import Choice from '@/ui/Choice.vue'
import DayHours from '@/ui/DayHours.vue'

/** Closes one or several days, or gives them other hours. */
const props = defineProps<{ edited?: ScheduleOverride }>()
const emit = defineEmits<{ done: [] }>()
const form = reactive(
  props.edited
    ? overrideToForm(props.edited)
    : { ...emptyOverrideForm(), date: defaultOverrideDate() },
)
const kind = computed({
  get: () => (form.closed ? 'closed' : 'hours'),
  set: (value: string) => {
    form.closed = value === 'closed'
  },
})
const busy = ref(false)
const MOST_DAYS = 60
const dates = computed(() =>
  hasText(form.date) ? overrideDates({ ...form }, props.edited ? form.date : null) : [],
)
const wrong = computed(
  () =>
    dates.value.length === 0 ||
    dates.value.length > MOST_DAYS ||
    (hasText(form.dateEnd) && form.dateEnd < form.date),
)
const save = async (): Promise<void> => {
  busy.value = true
  const ok = await attempt(async () => {
    for (const input of buildOverrideInputs({ ...form }, dates.value)) await saveOverride(input)
  }, t('saved'))
  busy.value = false
  if (ok) emit('done')
}
</script>

<template>
  <form class="stack" @submit.prevent="save">
    <Choice
      v-model="kind"
      look="seg"
      :label="t('days.what')"
      :options="[
        { value: 'closed', text: t('days.closed') },
        { value: 'hours', text: t('days.hours') },
      ]"
    />
    <div v-if="!edited" class="pair">
      <label class="field"
        ><span>{{ t('days.from') }}</span
        ><input v-model="form.date" type="date" :min="brusselsDateISO()" required
      /></label>
      <label class="field"
        ><span>{{ t('days.to') }}</span><input v-model="form.dateEnd" type="date" :min="form.date"
      /></label>
    </div>
    <DayHours v-if="!form.closed" v-model="form.schedule" :name="t('days.hours')" />
    <label class="field"
      ><span>{{ t('days.note') }}</span><input v-model="form.note" maxlength="200" /><small>{{
        t('days.noteHelp')
      }}</small></label
    >
    <button class="btn go" :disabled="busy || wrong || readOnly">
      {{ dates.length > 1 ? t('days.saveMany', { count: dates.length }) : t('save') }}
    </button>
  </form>
</template>
