<template>
  <UModal
    :open="true"
    fullscreen
    :dismissible="false"
    :close="false"
    :title="t('orders.overlay.title')"
    :description="t('orders.overlay.description')"
    :ui="{ body: 'flex justify-center', header: 'justify-center', title: 'text-warning' }"
  >
    <template #body>
      <div class="w-full max-w-lg flex flex-col gap-4" data-testid="new-order-overlay">
        <p class="text-center">
          <span
            class="block font-mono tabular-nums text-7xl font-bold leading-none"
            :class="[COUNTDOWN_CLASS[countdown.tone], countdown.dimmed ? 'opacity-20' : '']"
            >{{ countdown.text }}</span
          >
          <span class="text-muted">{{ t('orders.overlay.toAccept') }}</span>
        </p>

        <div class="p-4 rounded-[14px] bg-elevated border border-default flex flex-col gap-2">
          <div class="flex items-center gap-2">
            <h2 class="flex-1 min-w-0 text-xl font-bold truncate">
              {{ order.displayCustomerName }}
            </h2>
            <PiliChip tone="outline" class="uppercase">
              {{ order.type === 'DELIVERY' ? t('orders.delivery') : t('orders.pickup') }}
            </PiliChip>
          </div>
          <details>
            <summary class="min-h-11 flex items-center justify-between cursor-pointer">
              <span class="underline underline-offset-2">{{
                t('orders.articles', { count: articles }, articles)
              }}</span>
              <span class="font-mono tabular-nums text-xl font-bold">{{
                formatPrice(order.totalPrice)
              }}</span>
            </summary>
            <ul class="max-h-56 overflow-y-auto flex flex-col gap-1.5 text-sm">
              <li
                v-for="(item, index) in order.items"
                :key="`${item.product.id}-${index}`"
                class="flex gap-2"
              >
                <span class="font-mono tabular-nums font-bold">{{ item.quantity }}&times;</span>
                <span class="flex-1 min-w-0">
                  {{ itemNames(item).main }}
                  <span v-if="itemNames(item).zh" class="text-muted">{{ itemNames(item).zh }}</span>
                  <span v-for="option in itemOptions(item)" :key="option" class="block text-muted"
                    >+ {{ option }}</span
                  >
                </span>
                <span class="font-mono tabular-nums">{{ formatPrice(item.totalPrice) }}</span>
              </li>
            </ul>
          </details>
          <p class="text-sm text-muted">
            {{
              order.isOnlinePayment
                ? t('orders.paymentMethod.online')
                : t('orders.paymentMethod.cash')
            }}
          </p>
          <p v-if="order.type === 'DELIVERY' && order.displayAddress" class="text-sm font-bold">
            {{ order.displayAddress }}
            <span v-if="distance" class="font-mono tabular-nums text-muted">{{ distance }}</span>
          </p>
          <p
            v-if="order.orderNote"
            class="py-2 px-3 rounded-lg border border-warning text-sm font-bold text-warning"
          >
            {{ order.orderNote }}
          </p>
        </div>

        <template v-if="!rejecting">
          <div v-if="requested" class="text-center">
            <p class="text-sm text-muted">{{ t('orders.preferredTime') }}</p>
            <p class="font-mono tabular-nums text-3xl font-bold">
              {{
                readyTimeLabel(order, requested.toISOString(), {
                  locale,
                  today: brusselsDateISO(now),
                })
              }}
            </p>
          </div>
          <div v-else>
            <p class="mb-1.5 text-sm text-muted">{{ t('orders.readyIn') }}</p>
            <PiliSegmented
              v-model="minutes"
              :options="presetOptions"
              :height="52"
              surface="ardoise"
              mono
              :label="t('orders.readyIn')"
            />
          </div>
          <div class="flex gap-2">
            <button
              type="button"
              class="h-14 px-5 rounded-xl bg-accented active:bg-(--pili-pressed) text-base font-bold"
              @click="startRejecting"
            >
              {{ t('orders.overlay.reject') }}
            </button>
            <button
              type="button"
              class="flex-1 h-14 rounded-xl bg-primary text-inverted text-lg font-bold"
              @click="emit('accept', minutes)"
            >
              {{ t('orders.overlay.accept') }}
            </button>
          </div>
          <button
            type="button"
            class="self-center min-h-11 px-3 text-sm text-muted underline underline-offset-2"
            @click="emit('details')"
          >
            {{ t('orders.orderDetails') }}
          </button>
        </template>

        <template v-else>
          <p v-if="order.isOnlinePayment" class="text-error font-bold">
            {{ t('orders.refundNotice') }}
          </p>
          <CancelReasonPicker v-model="reason" />
          <div class="grid grid-cols-2 gap-2">
            <button
              type="button"
              class="h-14 rounded-xl bg-accented active:bg-(--pili-pressed) text-base font-bold"
              @click="rejecting = false"
            >
              {{ t('orders.back') }}
            </button>
            <button
              type="button"
              class="h-14 rounded-xl bg-error text-inverted text-base font-bold font-mono tabular-nums disabled:opacity-60"
              :disabled="reason === null || rejectWait > 0"
              @click="reason && emit('reject', reason)"
            >
              {{
                rejectWait > 0
                  ? `${t('orders.overlay.reject')} (${rejectWait})`
                  : t('orders.overlay.reject')
              }}
            </button>
          </div>
        </template>
      </div>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { CancellationReason, Order } from '~/types'
import { brusselsDateISO, formatPrice } from '~/utils/utils'
import {
  formatDistance,
  itemNames,
  itemOptions,
  readyTimeLabel,
  receivedAt,
  requestedReadyTime,
} from '~/utils/orders'
import { acceptCountdown, acceptancePresets, defaultAcceptance } from '~/utils/readyTime'

/**
 * A new order takes over the screen, as on the handheld: the time left to answer, what was ordered, and accept or
 * refuse. Mount it once per order (`:key`). Opening the details also puts it away.
 */
const { order } = defineProps<{ order: Order }>()
const emit = defineEmits<{
  accept: [minutes: number]
  reject: [reason: CancellationReason]
  details: []
}>()

const { t, locale } = useI18n()

const COUNTDOWN_CLASS = { neutral: '', warning: 'text-warning', error: 'text-error' }

const now = ref(new Date())
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  timer = setInterval(() => (now.value = new Date()), 1000)
})
onUnmounted(() => {
  clearInterval(timer)
})
const countdown = computed(() => acceptCountdown(receivedAt(order), now.value))

const articles = computed(() => order.items.reduce((sum, item) => sum + item.quantity, 0))
const distance = computed(() => formatDistance(order, locale.value))
const requested = computed(() => requestedReadyTime(order, now.value))

const minutes = ref(defaultAcceptance(order.type))
const presetOptions = acceptancePresets(order.type).map((value) => ({
  value,
  label: String(value),
}))

const rejecting = ref(false)
const reason = ref<CancellationReason | null>(null)

// Refusing refunds the customer and cannot be undone: the button waits, as when cancelling an accepted order.
const REJECT_DELAY_MS = 3000
const rejectFrom = ref(0)
const rejectWait = computed(() =>
  Math.max(0, Math.ceil((rejectFrom.value - now.value.getTime()) / 1000)),
)
const startRejecting = () => {
  now.value = new Date()
  rejectFrom.value = now.value.getTime() + REJECT_DELAY_MS
  reason.value = null
  rejecting.value = true
}
</script>
