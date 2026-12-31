<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Order } from '~/types'
import {
  cardMeta,
  isClosedStatus,
  nextActionOf,
  paymentChip,
  receivedAt,
  urgencyOf,
} from '~/utils/orders'
import { brusselsDateISO } from '~/utils/utils'
import { ago, price } from '@/lib/format'
import { lang, t } from '@/lib/i18n'
import { advance } from '@/lib/orders'
import { now, readOnly, slug } from '@/lib/session'

/** One order on the board: who, how much, for when, and its next step. */
const props = defineProps<{ order: Order }>()
const emit = defineEmits<{ changed: [] }>()
const next = computed(() => nextActionOf(props.order))
const today = computed(() => brusselsDateISO(new Date(now.value)))
const chip = computed(() => paymentChip(props.order, t))
const TONE: Record<string, string> = { warning: 'wait', error: 'err' }
const busy = ref(false)
const step = async (): Promise<void> => {
  busy.value = true
  if (await advance(props.order)) emit('changed')
  busy.value = false
}
</script>

<template>
  <article class="card order" :class="urgencyOf(order, now)">
    <RouterLink class="cover who2 clip" :to="`/r/${slug}/orders/${order.id}`">{{
      order.displayCustomerName || t('orders.detailTitle')
    }}</RouterLink>
    <span class="num strong right">{{ price(order.totalPrice) }}</span>
    <span class="full t14 mute"
      >{{ t(order.type === 'DELIVERY' ? 'orders.delivery' : 'orders.pickup') }} ·
      {{ ago(receivedAt(order), now) }}</span
    >
    <span class="full t14">{{ cardMeta(order, t, { locale: lang, today }) }}</span>
    <span class="full line wrap gap8">
      <span v-if="isClosedStatus(order.status)" class="chip">{{
        t(`orders.status.${order.status.toLowerCase()}`)
      }}</span>
      <span v-if="chip" class="chip" :class="TONE[chip.color] ?? 'ok'">{{ chip.label }}</span>
    </span>
    <span v-if="next" class="act">
      <RouterLink
        v-if="order.status === 'PENDING'"
        class="btn go"
        :to="`/r/${slug}/orders/${order.id}`"
        >{{ t('orders.answer') }}</RouterLink
      >
      <button v-else class="btn" type="button" :disabled="busy || readOnly" @click="step">
        {{ t(`orders.nextAction.${next.toLowerCase()}`) }}
      </button>
    </span>
  </article>
</template>
