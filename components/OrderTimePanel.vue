<template>
  <div class="p-3.5 rounded-[14px] bg-elevated border border-default flex flex-col gap-3">
    <div class="grid grid-cols-2 gap-2">
      <div class="flex flex-col gap-0.5">
        <span class="text-xs text-muted">{{ t('orders.preferredTime') }}</span>
        <span class="font-mono tabular-nums text-[17px] font-bold">
          {{
            order.preferredReadyTime
              ? readyTimeLabel(order, order.preferredReadyTime, { locale, today })
              : t('orders.asap')
          }}
        </span>
      </div>
      <div class="flex flex-col gap-0.5">
        <span class="text-xs text-muted">{{
          accepting ? t('orders.readyAt') : t('orders.currentEstimate')
        }}</span>
        <span class="flex items-center gap-3">
          <span class="font-mono tabular-nums text-[17px] font-bold" data-testid="ready-at">{{
            readyAt ? readyTimeLabel(order, readyAt, { locale, today }) : '-'
          }}</span>
          <button
            v-if="!closed && !editing"
            type="button"
            class="min-h-11 text-sm text-muted underline underline-offset-2"
            @click="startEditing"
          >
            {{ t('common.edit') }}
          </button>
        </span>
      </div>
    </div>

    <form v-if="editing" class="flex gap-2" @submit.prevent="saveExact">
      <input
        v-model="exact"
        type="time"
        required
        :aria-label="t('orders.newEstimatedTime')"
        class="flex-1 min-w-0 h-12 px-3 rounded-[10px] bg-default border border-default font-mono tabular-nums text-base"
      />
      <button type="submit" class="h-12 px-4 rounded-[10px] bg-accented text-sm font-bold">
        {{ t('common.save') }}
      </button>
    </form>

    <PiliSegmented
      v-if="accepting && !requested"
      v-model="minutes"
      :options="presetOptions"
      :height="48"
      surface="ardoise"
      mono
      :label="t('orders.readyIn')"
    />
    <div v-else-if="!accepting && !closed" class="grid grid-cols-3 gap-2">
      <button
        v-for="increment in INCREMENTS"
        :key="increment"
        type="button"
        class="h-12 rounded-[10px] bg-accented active:bg-(--pili-pressed) font-mono tabular-nums text-[15px] font-bold disabled:opacity-60"
        :disabled="busy"
        @click="emit('add', increment)"
      >
        +{{ increment }} min
      </button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Order } from '~/types'
import { brusselsDateISO, formatTimeOnly } from '~/utils/utils'
import { isClosedStatus, readyTimeLabel, requestedReadyTime } from '~/utils/orders'
import { INCREMENTS, acceptancePresets, acceptanceTime, atClock } from '~/utils/readyTime'

/**
 * The ready time of the open order. New order: the time it will be accepted with (a duration, or an exact time), saved
 * when it is accepted. Accepted order: every change is saved at once. A pre-order has no durations: it is ready at the
 * time the customer asked for.
 */
const { order, now, busy = false } = defineProps<{ order: Order; now: Date; busy?: boolean }>()
const emit = defineEmits<{ add: [minutes: number]; set: [time: string] }>()
/** New order: minutes from now. */
const minutes = defineModel<number>('minutes', { required: true })
/** New order: an exact "HH:MM" instead. */
const exactTime = defineModel<string | null>('exactTime', { required: true })

const { t, locale } = useI18n()

const accepting = computed(() => order.status === 'PENDING')
const closed = computed(() => isClosedStatus(order.status))
const requested = computed(() => requestedReadyTime(order, now))
const today = computed(() => brusselsDateISO(now))

const readyAt = computed(() => {
  if (!accepting.value) return order.estimatedReadyTime
  const at = exactTime.value === null ? null : atClock(exactTime.value, requested.value ?? now)
  return (at ?? acceptanceTime(order, minutes.value, now)).toISOString()
})

const presetOptions = computed(() =>
  acceptancePresets(order.type).map((value) => ({ value, label: String(value) })),
)

const editing = ref(false)
const exact = ref('')
const startEditing = () => {
  exact.value = formatTimeOnly(readyAt.value ?? now.toISOString(), 'fr-BE')
  editing.value = true
}
const saveExact = () => {
  editing.value = false
  if (accepting.value) exactTime.value = exact.value
  else emit('set', exact.value)
}
</script>
