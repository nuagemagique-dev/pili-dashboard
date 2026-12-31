<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { CANCELLATION_REASONS, type CancellationReason } from '~/types'
import { hasText } from '~/utils/guards'
import { toCents } from '~/utils/money'
import { orderExtraRows } from '~/utils/orderExtras'
import {
  canMarkAsPaid,
  cashDetails,
  getAllowedStatuses,
  isClosedStatus,
  itemNames,
  itemOptions,
  itemsSubtotalCents,
  nextActionOf,
  paymentChip,
  readyTimeLabel,
  receivedAt,
  refundableAmount,
  requestedReadyTime,
} from '~/utils/orders'
import { INCREMENTS, acceptancePresets, atClock, defaultAcceptance } from '~/utils/readyTime'
import { brusselsDateISO } from '~/utils/utils'
import { cents, clock, moment, price } from '@/lib/format'
import { lang, t } from '@/lib/i18n'
import {
  accept,
  advance,
  cancel,
  markPaid,
  moveTo,
  refund,
  setReadyAt,
  useOrder,
} from '@/lib/orders'
import { now, readOnly, slug } from '@/lib/session'
import { say } from '@/lib/toast'
import Icon from '@/ui/Icon.vue'
import Sheet from '@/ui/Sheet.vue'
import State from '@/ui/State.vue'

const route = useRoute()
const id = computed(() => String(route.params.id))
const query = useOrder(() => id.value)
const order = computed(() => query.data.value)

const today = computed(() => brusselsDateISO(new Date(now.value)))

const minutes = ref<number | null>(null)
const exact = ref('')
const chosen = computed(() => minutes.value ?? defaultAcceptance(order.value?.type ?? 'PICKUP'))
const wanted = computed(() => (order.value ? requestedReadyTime(order.value, now.value) : null))
const next = computed(() => (order.value ? nextActionOf(order.value) : undefined))
const canFail = computed(
  () =>
    order.value !== null &&
    getAllowedStatuses(order.value.status, order.value.type).includes('FAILED'),
)
const refundable = computed(() => (order.value ? refundableAmount(order.value) : 0))
const chip = computed(() => (order.value ? paymentChip(order.value, t, true) : null))
const cash = computed(() => (order.value ? cashDetails(order.value) : null))
const TONE: Record<string, string> = { warning: 'wait', error: 'err' }
const extras = computed(() =>
  order.value?.orderExtra?.length ? orderExtraRows(order.value, t).filter((x) => x.wanted) : [],
)
const place = computed(() => order.value?.displayAddress ?? '')
const phone = computed(() => order.value?.customer?.phoneNumber ?? '')

const busy = ref(false)
const run = async (what: () => Promise<boolean>, done?: string): Promise<boolean> => {
  busy.value = true
  const ok = await what()
  if (ok) {
    if (done !== undefined) say(done)
    await query.reload()
  }
  busy.value = false
  return ok
}

const timing = ref(false)
const other = ref('')
const shift = async (by: number): Promise<void> => {
  const o = order.value
  if (!o) return
  const from = new Date(o.estimatedReadyTime ?? now.value)
  await setReadyAt(o, new Date(from.getTime() + by * 60_000), query.reload)
}
const openTime = (): void => {
  const at = order.value?.estimatedReadyTime
  other.value = at ? clock(at) : ''
  timing.value = true
}
const setExact = async (): Promise<void> => {
  const o = order.value
  const at = o && atClock(other.value, new Date(o.estimatedReadyTime ?? now.value))
  if (!o || !at) return
  timing.value = false
  await setReadyAt(o, at, query.reload)
}
const cancelling = ref(false)
/** The reason picked: the window then asks to confirm, and its button waits, so a double tap never cancels. */
const why = ref<CancellationReason | null>(null)
const CONFIRM_WAIT = 3
const wait = ref(0)
let waiting: ReturnType<typeof setInterval> | undefined
watch(why, (picked) => {
  clearInterval(waiting)
  if (picked === null) return
  wait.value = CONFIRM_WAIT
  waiting = setInterval(() => {
    wait.value -= 1
    if (wait.value <= 0) clearInterval(waiting)
  }, 1000)
})
onUnmounted(() => clearInterval(waiting))
watch([cancelling, id], () => (why.value = null))
const dropLabel = computed(() =>
  t(order.value?.status === 'PENDING' ? 'orders.refuse' : 'orders.cancelOrder'),
)
const drop = async (): Promise<void> => {
  const o = order.value
  const reason = why.value
  if (!o || !reason || wait.value > 0) return
  if (await run(() => cancel(o, reason), t('orders.isCancelled'))) cancelling.value = false
}
const ending = ref<'fail' | 'refund' | null>(null)
const asking = computed({
  get: () => ending.value !== null,
  set: (on: boolean) => {
    if (!on) ending.value = null
  },
})
const end = async (): Promise<void> => {
  const o = order.value
  if (!o) return
  const ok =
    ending.value === 'fail'
      ? await run(() => moveTo(o, 'FAILED'), t('orders.statusAdvanced'))
      : await run(() => refund(o), t('orders.refund.done'))
  if (ok) ending.value = null
}
</script>

<template>
  <RouterLink class="back" :to="`/r/${slug}/orders`"
    ><Icon name="chevron-left" />{{ t('nav.orders') }}</RouterLink
  >
  <State :query="query" />
  <template v-if="order">
    <div class="head">
      <h1>{{ order.displayCustomerName || t('orders.detailTitle') }}</h1>
      <span class="chip" :class="{ wait: order.status === 'PENDING' }">{{
        t(`orders.status.${order.status.toLowerCase()}`)
      }}</span>
    </div>
    <p class="mute under-title">
      {{ t(order.type === 'DELIVERY' ? 'orders.delivery' : 'orders.pickup') }} ·
      {{ t('orders.receivedAt', { time: moment(receivedAt(order)) }) }}
    </p>

    <div class="two-col">
      <div class="col">
        <section v-if="order.status === 'PENDING'" class="card">
          <header><h2>{{ t('orders.readyWhen') }}</h2></header>
          <p v-if="wanted" class="tile">{{ t('orders.wantedAt', { time: moment(wanted) }) }}</p>
          <div v-else class="minutes" role="radiogroup" :aria-label="t('orders.readyIn')">
            <button
              v-for="m in acceptancePresets(order.type)"
              :key="m"
              type="button"
              role="radio"
              :aria-checked="!exact && m === chosen"
              @click="
                minutes = m;
                exact = ''
              "
            >
              <span class="num">{{ m }}</span> min
            </button>
          </div>
          <label class="field"
            ><span>{{ t('orders.exact') }}</span><input v-model="exact" type="time"
          /></label>
        </section>
        <section v-else-if="!isClosedStatus(order.status)" class="card">
          <header>
            <h2>{{ t('orders.readyAt') }}</h2>
            <button class="btn s" type="button" :disabled="readOnly" @click="openTime">
              {{ t('orders.otherTime') }}
            </button>
          </header>
          <span class="num big">{{
            order.estimatedReadyTime
              ? readyTimeLabel(order, order.estimatedReadyTime, { locale: lang, today })
              : '–'
          }}</span>
          <div class="line gap8">
            <button
              v-for="m in INCREMENTS"
              :key="m"
              class="btn grow"
              type="button"
              :disabled="readOnly"
              @click="shift(m)"
            >
              <span class="num">+{{ m }}</span> min
            </button>
          </div>
        </section>

        <section class="card">
          <header><h2>{{ t('orders.items') }}</h2></header>
          <p v-if="hasText(order.orderNote)" class="note">
            <b>{{ t('orders.customerNote') }}</b>{{ order.orderNote }}
          </p>
          <div class="items">
            <div v-for="(item, i) in order.items" :key="i" class="it">
              <span class="num q">{{ item.quantity }}×</span>
              <span
                ><b
                  ><span v-if="item.product.code" class="num mute"
                    >{{ item.product.code }}&nbsp;</span
                  >{{ itemNames(item).main }}</b
                >
                <span v-if="itemNames(item).zh" class="zh"><br />{{ itemNames(item).zh }}</span>
                <template v-for="choice in itemOptions(item)" :key="choice"
                  ><br /><span class="mute">{{ choice }}</span></template
                ></span
              >
              <span class="num">{{ price(item.totalPrice) }}</span>
            </div>
          </div>
          <p v-if="extras.length" class="t14">
            {{ extras.map((x) => `${x.label} : ${x.value}`).join(' · ') }}
          </p>
          <div class="sum">
            <div class="mute">
              <span>{{ t('orders.subtotal') }}</span
              ><span class="num">{{ cents(itemsSubtotalCents(order)) }}</span>
            </div>
            <div v-if="toCents(order.discountAmount)" class="mute">
              <span
                >{{ t('orders.discount')
                }}<template v-if="order.couponCode"> · {{ order.couponCode }}</template></span
              ><span class="num">−{{ price(order.discountAmount) }}</span>
            </div>
            <div v-if="toCents(order.deliveryFee)" class="mute">
              <span>{{ t('orders.deliveryFeeLabel') }}</span
              ><span class="num">{{ price(order.deliveryFee) }}</span>
            </div>
            <div v-if="toCents(order.transactionFee)" class="mute">
              <span>{{ t('orders.transactionFeeLabel') }}</span
              ><span class="num">{{ price(order.transactionFee) }}</span>
            </div>
            <div class="total">
              <span>{{ t('orders.total') }}</span
              ><span class="num">{{ price(order.totalPrice) }}</span>
            </div>
          </div>
        </section>
      </div>

      <div class="col">
        <section class="card">
          <header><h2>{{ t('orders.customer') }}</h2></header>
          <p v-if="place" class="pre">
            {{ place
            }}<template v-if="hasText(order.addressExtra)"
              ><br /><b>{{ order.addressExtra }}</b></template
            >
          </p>
          <p v-if="phone" class="num">{{ phone }}</p>
          <div class="line wrap gap8">
            <a v-if="phone" class="btn" :href="`tel:${phone.replaceAll(/[^+\d]/gu, '')}`"
              ><Icon name="phone" />{{ t('orders.call') }}</a
            >
            <a
              v-if="order.type === 'DELIVERY' && place"
              class="btn"
              target="_blank"
              rel="noreferrer"
              :href="`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(place)}`"
              ><Icon name="map-pin" />{{ t('orders.directions') }}</a
            >
          </div>
        </section>
        <section class="card">
          <header>
            <h2>{{ t('orders.paymentTitle') }}</h2>
            <span v-if="chip" class="chip" :class="TONE[chip.color] ?? 'ok'">{{ chip.label }}</span>
          </header>
          <p>
            {{
              t(order.isOnlinePayment ? 'orders.paymentMethod.online' : 'orders.paymentMethod.cash')
            }}
          </p>
          <p v-if="cash">
            {{
              t('orders.cashDetails', {
                given: cents(toCents(cash.given)),
                change: cents(toCents(cash.change)),
              })
            }}
          </p>
          <button
            v-if="canMarkAsPaid(order)"
            class="btn"
            type="button"
            :disabled="busy || readOnly"
            @click="run(() => markPaid(order!), t('orders.isPaid'))"
          >
            {{ t('orders.markPaid') }}
          </button>
          <button
            v-if="refundable"
            class="btn"
            type="button"
            :disabled="busy || readOnly"
            @click="ending = 'refund'"
          >
            {{ t('orders.refund.action') }}
          </button>
          <a
            class="btn quiet"
            target="_blank"
            :href="`/r/${slug}/api/v1/orders/${order.id}/invoice`"
            ><Icon name="file-text" />{{ t('orders.invoice') }}</a
          >
        </section>
        <section v-if="order.status !== 'CANCELLED'" class="stack gap8">
          <button
            v-if="canFail"
            class="btn"
            type="button"
            :disabled="readOnly"
            @click="ending = 'fail'"
          >
            {{ t(order.type === 'DELIVERY' ? 'orders.notDelivered' : 'orders.notCollected') }}
          </button>
          <button class="btn bad" type="button" :disabled="readOnly" @click="cancelling = true">
            {{ dropLabel }}
          </button>
        </section>
        <p v-else-if="order.cancellationReason" class="mute">
          {{ t('orders.cancelReason.title') }} :
          {{ t(`orders.cancelReason.${order.cancellationReason.toLowerCase()}`) }}
        </p>
      </div>
    </div>
    <div v-if="next" class="sticky-act">
      <button
        v-if="order.status === 'PENDING'"
        class="btn go big-target"
        type="button"
        :disabled="busy || readOnly"
        @click="run(() => accept(order!, chosen, exact), t('orders.isAccepted'))"
      >
        {{
          exact
            ? t('orders.acceptAt', { time: exact })
            : wanted
              ? t('orders.overlay.accept')
              : t('orders.acceptIn', { minutes: chosen })
        }}
      </button>
      <button
        v-else
        class="btn go big-target"
        type="button"
        :disabled="busy || readOnly"
        @click="run(() => advance(order!))"
      >
        {{ t(`orders.nextAction.${next.toLowerCase()}`) }}
      </button>
    </div>
  </template>

  <Sheet v-model="timing" :title="t('orders.readyAt')">
    <form class="stack" @submit.prevent="setExact">
      <label class="field"
        ><span>{{ t('orders.time') }}</span><input v-model="other" type="time" required
      /></label>
      <button class="btn go">{{ t('save') }}</button>
    </form>
  </Sheet>
  <Sheet v-model="cancelling" :title="why ? dropLabel : t('orders.cancelReason.title')">
    <p v-if="order?.isOnlinePayment && !why" class="mute">{{ t('orders.refundsItself') }}</p>
    <div v-if="!why" class="options">
      <button
        v-for="reason in CANCELLATION_REASONS"
        :key="reason"
        class="btn"
        type="button"
        @click="why = reason"
      >
        {{ t(`orders.cancelReason.${reason.toLowerCase()}`) }}
      </button>
    </div>
    <template v-else>
      <p class="mute">
        {{ t('orders.cancelReason.title') }} : {{ t(`orders.cancelReason.${why.toLowerCase()}`) }}
      </p>
      <p v-if="order && order.isOnlinePayment">
        {{ t('orders.refundAsk', { amount: price(order.totalPrice) }) }}
      </p>
      <button class="btn" type="button" :disabled="busy" @click="why = null">
        {{ t('back') }}
      </button>
      <button class="btn bad" type="button" :disabled="busy || wait > 0" @click="drop">
        {{ wait > 0 ? `${dropLabel} (${wait})` : dropLabel }}
      </button>
    </template>
  </Sheet>
  <Sheet
    v-model="asking"
    :title="t(ending === 'refund' ? 'orders.refund.title' : 'orders.failTitle')"
  >
    <p>
      {{
        ending === 'refund'
          ? t('orders.refundAsk', { amount: price(refundable) })
          : t('orders.failAsk')
      }}
    </p>
    <button class="btn bad" type="button" :disabled="busy" @click="end">
      {{
        ending === 'refund'
          ? t('orders.refund.yes', { amount: price(refundable) })
          : t('orders.failYes')
      }}
    </button>
    <button class="btn" type="button" @click="asking = false">{{ t('back') }}</button>
  </Sheet>
</template>
