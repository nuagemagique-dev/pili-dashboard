<script setup lang="ts">
import { computed, ref } from 'vue'
import { count, weekday } from '@/lib/format'
import { t } from '@/lib/i18n'
import type { OnlineHour } from '@/lib/numbers'

/** Orders per weekday and hour, on average for the days that were open. Hours run down on a phone. */
const props = defineProps<{ hours: OnlineHour[]; openDays: number[] }>()

const DAYS = [1, 2, 3, 4, 5, 6, 7]
const range = computed(() => {
  const all = props.hours.map((h) => (h.hour < 5 ? h.hour + 24 : h.hour))
  const from = Math.min(...all)
  return Array.from({ length: Math.max(...all) - from + 1 }, (_, i) => (from + i) % 24)
})
const cells = computed(() => new Map(props.hours.map((h) => [`${h.weekday}-${h.hour}`, h.orders])))
const value = (day: number, hour: number): number =>
  (cells.value.get(`${day}-${hour}`) ?? 0) / Math.max(1, props.openDays[day - 1] ?? 0)
const most = computed(() =>
  Math.max(0.01, ...DAYS.flatMap((day) => range.value.map((hour) => value(day, hour)))),
)
const shade = (v: number): number =>
  v === 0 ? 0 : Math.min(6, 1 + Math.floor((v / most.value) * 5.999))
const peak = computed((): [number, number] => {
  for (const day of DAYS)
    for (const hour of range.value) if (value(day, hour) === most.value) return [day, hour]
  return [1, range.value[0] ?? 12]
})
const picked = ref<[number, number] | null>(null)
const shown = computed(() => picked.value ?? peak.value)
const isShown = (day: number, hour: number): boolean =>
  shown.value[0] === day && shown.value[1] === hour
const label = (day: number, hour: number): string =>
  t('numbers.slot', { day: weekday(day), from: hour, to: (hour + 1) % 24 })
const move = (event: KeyboardEvent): void => {
  const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
    event.key
  ]
  if (!step) return
  event.preventDefault()
  const at = range.value.indexOf(shown.value[1])
  const hour =
    range.value[Math.max(0, Math.min(range.value.length - 1, at + (step[1] ?? 0)))] ??
    shown.value[1]
  const day = Math.max(1, Math.min(7, shown.value[0] + (step[0] ?? 0)))
  picked.value = [day, hour]
  document.querySelector<HTMLElement>(`[data-cell="${day}-${hour}"]`)?.focus()
}
</script>

<template>
  <div>
    <div class="read">
      <span class="t14 mute">{{ label(...shown) }}</span>
      <span class="tile"
        ><span class="num">{{ count(value(...shown), 1) }}</span
        ><span class="t14 mute plain">&nbsp;{{ t('numbers.ordersWord') }}</span></span
      >
    </div>
    <div class="heat" role="group" :aria-label="t('numbers.when')" @keydown="move">
      <span />
      <span v-for="day in DAYS" :key="day" class="l">{{ weekday(day, 'short').slice(0, 3) }}</span>
      <template v-for="hour in range" :key="hour">
        <span class="l num">{{ hour }}</span>
        <template v-for="day in DAYS" :key="day">
          <span v-if="!openDays[day - 1]" class="c off" />
          <button
            v-else
            type="button"
            class="c"
            :data-cell="`${day}-${hour}`"
            :aria-pressed="isShown(day, hour)"
            :tabindex="isShown(day, hour) ? 0 : -1"
            :aria-label="`${label(day, hour)} : ${count(value(day, hour), 1)}`"
            :style="{ background: `var(--h${shade(value(day, hour))})` }"
            @click="picked = [day, hour]"
            @pointerenter="picked = [day, hour]"
          />
        </template>
      </template>
    </div>
    <div class="scale">
      {{ t('numbers.less') }}
      <span class="st"
        ><i v-for="s in 7" :key="s" :style="{ background: `var(--h${s - 1})` }"
      /></span>
      {{ t('numbers.more') }}
    </div>
  </div>
</template>
