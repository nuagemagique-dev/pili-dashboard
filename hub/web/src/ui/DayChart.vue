<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { cents, count, dayLong, dayMonth, weekday } from '@/lib/format'
import { t } from '@/lib/i18n'
import type { OnlineDay } from '@/lib/numbers'

/** One column a day, with what is usual as a mark. The line above follows the finger. */
const props = defineProps<{ days: OnlineDay[]; height: number }>()

const box = ref<HTMLElement>()
const width = ref(320)
const observer = new ResizeObserver(([entry]) => {
  if (entry) width.value = Math.max(280, Math.round(entry.contentRect.width))
})
onMounted(() => box.value && observer.observe(box.value))
onBeforeUnmount(() => observer.disconnect())

const LEFT = 44
const BOTTOM = 22
const TOP = 8
const plot = computed(() => props.height - BOTTOM - TOP)
const slot = computed(() => (width.value - LEFT) / props.days.length)
const thick = computed(() => Math.min(24, Math.max(3, slot.value - Math.max(2, slot.value * 0.28))))
const scale = computed(() => {
  const highest = Math.max(1000, ...props.days.flatMap((d) => [d.salesCents, d.usualCents ?? 0]))
  const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].map((s) => s * 1000)
  const step = steps.find((s) => highest / s <= 4) ?? highest
  const top = Math.ceil(highest / step) * step
  return { top, lines: Array.from({ length: top / step + 1 }, (_, i) => i * step) }
})
const y = (value: number): number => TOP + plot.value * (1 - value / scale.value.top)
const column = (i: number): string => {
  const x = LEFT + slot.value * i + (slot.value - thick.value) / 2
  const w = thick.value
  const top = y(props.days[i]?.salesCents ?? 0)
  const r = Math.min(4, w / 2, y(0) - top)
  return `M${x},${y(0)}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${y(0)}Z`
}
const every = computed(() =>
  props.days.length > 16 ? Math.ceil(props.days.length / 5) : width.value < 500 ? 2 : 1,
)
const labels = computed(() =>
  props.days.flatMap((d, i) => {
    if (i % every.value || (props.days.length > 16 && i > props.days.length - 3)) return []
    const wide = props.days.length > 16
    const name = weekday(new Date(`${d.day}T12:00:00Z`).getUTCDay() || 7, 'short').slice(0, 2)
    return [
      {
        key: d.day,
        x: LEFT + slot.value * (wide ? i : i + 0.5),
        anchor: wide ? ('start' as const) : ('middle' as const),
        text: wide ? dayMonth(d.day) : `${name} ${Number(d.day.slice(8))}`,
      },
    ]
  }),
)

const picked = ref(props.days.length - 1)
const active = ref(false)
watch(
  () => props.days,
  (days) => {
    picked.value = days.length - 1
    active.value = false
  },
)
const day = computed(() => props.days[picked.value] ?? props.days.at(-1))
const pick = (i: number): void => {
  picked.value = Math.max(0, Math.min(props.days.length - 1, i))
  active.value = true
}
const point = (event: PointerEvent): void => {
  const at = (event.currentTarget as HTMLElement).getBoundingClientRect()
  pick(Math.floor((((event.clientX - at.left) / at.width) * width.value - LEFT) / slot.value))
}
const key = (event: KeyboardEvent): void => {
  const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
  if (step === undefined) return
  event.preventDefault()
  pick(picked.value + step)
}
</script>

<template>
  <div ref="box">
    <div v-if="day" class="read" aria-live="polite">
      <span class="t14 mute">{{ dayLong(day.day) }}</span>
      <span class="num tile">{{ day.orders ? cents(day.salesCents) : t('numbers.noSale') }}</span>
      <div class="keys">
        <span v-if="day.orders" class="key">
          <span class="mute">{{ t('numbers.orders') }}</span
          ><span class="num">{{ count(day.orders) }}</span>
        </span>
        <span v-if="day.usualCents !== null" class="key">
          <span class="sw line ref" /><span class="mute">{{ t('numbers.usual') }}</span>
          <span class="num">{{ cents(day.usualCents) }}</span>
        </span>
      </div>
    </div>
    <div
      class="plot"
      tabindex="0"
      role="group"
      :aria-label="t('numbers.chartHelp')"
      @pointermove="point"
      @pointerdown="point"
      @pointerleave="active = false"
      @keydown="key"
    >
      <svg :viewBox="`0 0 ${width} ${height}`" :height="height" aria-hidden="true">
        <template v-for="line in scale.lines" :key="line">
          <line :x1="LEFT" :x2="width" :y1="y(line)" :y2="y(line)" stroke="var(--line)" />
          <text :x="LEFT - 8" :y="y(line) + 4" text-anchor="end">{{ count(line / 100) }}</text>
        </template>
        <g
          v-for="(d, i) in days"
          :key="d.day"
          class="fade"
          :opacity="active && i !== picked ? 0.4 : 1"
        >
          <path v-if="d.salesCents" :d="column(i)" fill="var(--d-web)" />
          <template v-if="d.usualCents !== null && slot > 6">
            <rect
              :x="LEFT + slot * i + (slot - thick) / 2 - 3"
              :y="y(d.usualCents) - 3"
              :width="thick + 6"
              height="6"
              fill="var(--card)"
            />
            <rect
              :x="LEFT + slot * i + (slot - thick) / 2 - 2"
              :y="y(d.usualCents) - 1.25"
              :width="thick + 4"
              height="2.5"
              rx="1"
              fill="var(--d-ref)"
            />
          </template>
        </g>
        <text
          v-for="label in labels"
          :key="label.key"
          class="w"
          :x="label.x"
          :y="height - 4"
          :text-anchor="label.anchor"
        >
          {{ label.text }}
        </text>
      </svg>
    </div>
  </div>
</template>
