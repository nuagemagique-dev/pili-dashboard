import { computed, onUnmounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useGqlMutation, useToast } from '#imports'
import type { CancellationReason, Order, OrderStatus } from '~/types'
import { formatTimeOnly } from '~/utils/utils'
import { acceptanceTime, atClock, defaultAcceptance } from '~/utils/readyTime'
import { ORDER_FIELDS, PAYMENT_FIELDS } from '~/utils/orderFields'
import {
  getAllowedStatuses,
  nextActionOf,
  refundableAmount,
  requestedReadyTime,
  updateOrderErrorKey,
} from '~/utils/orders'
import { usePendingKeys } from '~/composables/usePendingKeys'
import { useOrdersStore } from '~/stores/orders'
import { hasText } from '~/utils/guards'

export type OrderActionKind = 'save' | 'advance' | 'cancel'

// Two taps on the cards closer than this are one double tap.
const DOUBLE_TAP_MS = 600
// How long an added delay can be undone.
const UNDO_MS = 5000

interface UseOrderActionsOptions {
  /** Called after a successful save / status change / cancellation (desktop: close the slideover, mobile: go back). */
  onDone?: (kind: OrderActionKind) => void
}

const UPDATE_ORDER_MUTATION = /* GraphQL */ `
  mutation ($id: ID!, $input: UpdateOrderInput!) {
    updateOrder(id: $id, input: $input) {
      id
      status
      updatedAt
      estimatedReadyTime
      payment {${PAYMENT_FIELDS}}
    }
  }
`

const REFUND_ORDER_MUTATION = /* GraphQL */ `
  mutation ($id: ID!) {
    refundOrder(id: $id) {
      id
      status
      updatedAt
      payment {${PAYMENT_FIELDS}}
    }
  }
`

const UPDATE_PAYMENT_STATUS_MUTATION = /* GraphQL */ `
  mutation ($orderId: ID!, $status: String!) {
    updatePaymentStatus(orderId: $orderId, status: $status) {
      id
      status
    }
  }
`

// A caller goes through orderDocument for a server without HubRise.
export const ORDER_BY_ID_QUERY = /* GraphQL */ `
  query ($id: ID!) {
    order(id: $id) {
      ${ORDER_FIELDS}
    }
  }
`

const isAcceptance = (order: Order, newStatus?: OrderStatus): boolean =>
  order.status === 'PENDING' && newStatus === 'PREPARING'

/** Whether the server's time is the one that was sent (it may write it another way). */
const sameInstant = (a: string | null | undefined, b: string): boolean =>
  hasText(a) && new Date(a).getTime() === new Date(b).getTime()

/** An instant as the API takes it, cut to the minute. */
const toMinuteISO = (at: Date): string =>
  new Date(Math.floor(at.getTime() / 60000) * 60000).toISOString()

/**
 * Order actions shared by the desktop slideover and the mobile detail page:
 * status transitions, estimated ready time, payment and cancellation.
 */
export function useOrderActions(options: UseOrderActionsOptions = {}) {
  const { t, locale } = useI18n()
  const toast = useToast()
  const ordersStore = useOrdersStore()

  const selectedOrder = ref<Order | null>(null)
  // What the open order is accepted with: minutes from now, or an exact "HH:MM".
  const acceptMinutes = ref<number>(0)
  const acceptExactTime = ref<string | null>(null)
  const stagedStatus = ref<OrderStatus | undefined>(undefined)
  const isUpdatingPayment = ref(false)
  const quickActionLoading = ref(false)
  // A save / cancellation is on its way to the server: its buttons are off so it cannot be sent twice.
  const isSaving = ref(false)
  const isCancelling = ref(false)
  const isRefunding = ref(false)
  // One status change at a time on the open order: advance, save and cancel wait for each other.
  const statusBusy = computed(
    () => quickActionLoading.value || isSaving.value || isCancelling.value || isRefunding.value,
  )
  // A failed order that was paid online: staff choose whether the customer gets the money back.
  const showRefundDialog = ref(false)
  // Orders advanced from their card, whose button is off until the server answers.
  const { isPending: isAdvancing, run: runAdvance } = usePendingKeys()
  let lastCardTap = Number.NEGATIVE_INFINITY

  const { mutate: mutationUpdateOrder } = useGqlMutation<{ updateOrder: Order }>(
    UPDATE_ORDER_MUTATION,
  )
  const { mutate: mutationUpdatePaymentStatus } = useGqlMutation<{
    updatePaymentStatus: { id: string; status: string }
  }>(UPDATE_PAYMENT_STATUS_MUTATION)
  const { mutate: mutationRefundOrder } = useGqlMutation<{ refundOrder: Order }>(
    REFUND_ORDER_MUTATION,
  )

  // Statuses
  const availableStatuses = computed(() => {
    if (!selectedOrder.value) return []
    return getAllowedStatuses(selectedOrder.value.status, selectedOrder.value.type)
  })

  // Primary statuses = the 1-2 most logical next actions (NOT cancel)
  const primaryStatuses = computed<OrderStatus[]>(() => {
    if (!selectedOrder.value) return []
    const allowed = getAllowedStatuses(selectedOrder.value.status, selectedOrder.value.type)
    return allowed.filter((s) => s !== 'CANCELLED' && s !== 'FAILED')
  })

  // Secondary statuses = everything else (cancel, failed, edge cases)
  const secondaryStatuses = computed<OrderStatus[]>(() => {
    if (!selectedOrder.value) return []
    const allowed = getAllowedStatuses(selectedOrder.value.status, selectedOrder.value.type)
    return allowed.filter((s) => s === 'CANCELLED' || s === 'FAILED')
  })

  const handleStatusButton = (newStatus: OrderStatus) => {
    if (stagedStatus.value === newStatus) {
      stagedStatus.value = undefined
    } else {
      stagedStatus.value = newStatus
    }
  }

  // Select an order: reset the staged status and the acceptance time
  const selectOrder = (order: Order) => {
    ordersStore.acknowledgeOrder(order.id)
    selectedOrder.value = order
    stagedStatus.value = undefined
    acceptMinutes.value = defaultAcceptance(order.type)
    acceptExactTime.value = null
  }

  // Ready time to send with a status change of the open order: only when it is accepted.
  const readyTimeOnAccept = (order: Order, newStatus?: OrderStatus): string | undefined => {
    if (!isAcceptance(order, newStatus)) return undefined
    const now = new Date()
    const exact =
      acceptExactTime.value === null
        ? null
        : atClock(acceptExactTime.value, requestedReadyTime(order, now) ?? now)
    return toMinuteISO(exact ?? acceptanceTime(order, acceptMinutes.value, now))
  }

  // Input of a status change made straight from the board, without opening the order.
  const boardStatusInput = (
    order: Order,
    status: OrderStatus,
    minutes = defaultAcceptance(order.type),
  ) =>
    isAcceptance(order, status)
      ? { status, estimatedReadyTime: toMinuteISO(acceptanceTime(order, minutes, new Date())) }
      : { status }

  // Saves another ready time for an accepted order, and says whether it was saved.
  const saveReadyTime = async (order: Order, readyAt: string): Promise<boolean> => {
    try {
      const { updateOrder: saved } = await mutationUpdateOrder({
        id: order.id,
        input: { estimatedReadyTime: readyAt },
      })
      ordersStore.updateOrder(saved)
      if (selectedOrder.value?.id === order.id)
        selectedOrder.value = { ...selectedOrder.value, ...saved }
      return true
    } catch (error) {
      if (import.meta.dev) console.error('Failed to update the ready time:', error)
      toast.add({ title: t('orders.errors.updateFailed'), color: 'error' })
      return false
    }
  }

  /** Adds minutes to the estimate at once; the toast can put the previous one back for a few seconds. */
  const addMinutes = (order: Order, minutes: number) =>
    runAdvance(order.id, async () => {
      const previous = order.estimatedReadyTime
      const base = hasText(previous) ? new Date(previous) : new Date()
      const next = toMinuteISO(new Date(base.getTime() + minutes * 60000))
      if (!(await saveReadyTime(order, next))) return
      const undo = {
        label: t('common.undo'),
        onClick: async () => {
          // Only if nobody changed it since.
          const current = ordersStore.orders.find((o) => o.id === order.id)
          if (hasText(previous) && sameInstant(current?.estimatedReadyTime, next))
            await saveReadyTime(order, previous)
        },
      }
      toast.add({
        title: t('orders.newReadyTime', { time: formatTimeOnly(next, locale.value) }),
        color: 'success',
        duration: UNDO_MS,
        // Without a previous estimate there is nothing to put back.
        actions: hasText(previous) ? [undo] : [],
      })
    })

  /** Sets the exact ready time ("HH:MM", on the day of the current estimate). */
  const setReadyTime = (order: Order, time: string) =>
    runAdvance(order.id, async () => {
      const day = hasText(order.estimatedReadyTime)
        ? new Date(order.estimatedReadyTime)
        : new Date()
      const at = atClock(time, day)
      if (at && (await saveReadyTime(order, toMinuteISO(at))))
        toast.add({ title: t('orders.estimateSaved'), color: 'success' })
    })

  /** Applies a saved status change of the open order, and asks about the refund when a paid order just failed. */
  const finishStatusChange = (kind: OrderActionKind, saved: Order) => {
    ordersStore.updateOrder(saved)
    const order = { ...selectedOrder.value!, ...saved }
    if (refundableAmount(order) === 0) {
      options.onDone?.(kind)
      return
    }
    selectedOrder.value = order
    showRefundDialog.value = true
  }

  const openRefundDialog = () => {
    showRefundDialog.value = true
  }

  /** Closes the question without refunding; it stays possible from the order. */
  const dismissRefund = () => {
    if (isRefunding.value) return
    showRefundDialog.value = false
  }

  const confirmRefund = async () => {
    if (!selectedOrder.value || statusBusy.value) return
    isRefunding.value = true
    try {
      const { refundOrder: saved } = await mutationRefundOrder({ id: selectedOrder.value.id })
      ordersStore.updateOrder(saved)
      selectedOrder.value = { ...selectedOrder.value, ...saved }
      showRefundDialog.value = false
      toast.add({ title: t('orders.refund.done'), color: 'success' })
    } catch (error) {
      // Nothing was refunded: the question stays open, to try again.
      toast.add({
        title: t(updateOrderErrorKey(error, {}, 'orders.errors.refundFailed')),
        color: 'error',
      })
    } finally {
      isRefunding.value = false
    }
  }

  // Quick status advance from slideover primary buttons (immediate save)
  const quickStatusAdvance = async (newStatus: OrderStatus) => {
    if (!selectedOrder.value || statusBusy.value) return

    if (newStatus === 'CANCELLED') {
      openCancelDialog()
      return
    }

    quickActionLoading.value = true
    const currentStatus = selectedOrder.value.status

    const estimatedReadyTime = readyTimeOnAccept(selectedOrder.value, newStatus)

    try {
      const res = await mutationUpdateOrder({
        id: selectedOrder.value.id,
        input: { status: newStatus, estimatedReadyTime },
      })
      finishStatusChange('advance', res.updateOrder)
      toast.add({ title: t('orders.statusAdvanced'), color: 'success' })
    } catch (error) {
      toast.add({
        title: t(updateOrderErrorKey(error, { currentStatus, targetStatus: newStatus })),
        color: 'error',
      })
    } finally {
      quickActionLoading.value = false
    }
  }

  // Quick advance from card list (one-tap, picks best next status). An advanced card leaves its tab at once and the next
  // one takes its place under the finger: without the delay, a double tap would advance that other order too.
  // `minutes`: the preparation time picked for a new order.
  const quickAdvanceStatus = async (order: Order, minutes?: number): Promise<void> => {
    const target = nextActionOf(order)
    if (target) await tapCard(order, target, boardStatusInput(order, target, minutes))
  }

  /** Refuses a new order from the "new order" screen. */
  const rejectOrder = (order: Order, reason: CancellationReason): Promise<void> =>
    tapCard(order, 'CANCELLED', { status: 'CANCELLED', cancellationReason: reason })

  const tapCard = async (
    order: Order,
    target: OrderStatus,
    input: Record<string, unknown>,
  ): Promise<void> => {
    const sinceLastTap = Date.now() - lastCardTap
    // A negative gap is a corrected device clock, not a double tap.
    if (sinceLastTap >= 0 && sinceLastTap < DOUBLE_TAP_MS) return
    lastCardTap = Date.now()
    ordersStore.acknowledgeOrder(order.id)
    await runAdvance(order.id, () => sendFromBoard(order, target, input))
  }

  const sendFromBoard = async (
    order: Order,
    target: OrderStatus,
    input: Record<string, unknown>,
  ) => {
    const previousStatus = order.status
    const previousUpdatedAt = order.updatedAt

    // Optimistic update
    ordersStore.updateOrder({ id: order.id, status: target, updatedAt: new Date().toISOString() })

    try {
      const res = await mutationUpdateOrder({ id: order.id, input })
      ordersStore.updateOrder(res.updateOrder)
      toast.add({ title: t('orders.statusAdvanced'), color: 'success' })
    } catch (error) {
      ordersStore.updateOrder({
        id: order.id,
        status: previousStatus,
        updatedAt: previousUpdatedAt,
      })
      toast.add({
        title: t(
          updateOrderErrorKey(error, { currentStatus: previousStatus, targetStatus: target }),
        ),
        color: 'error',
      })
    }
  }

  // Optimistic status change from a kanban drop
  const dropOrderStatus = async (order: Order, targetStatus: OrderStatus) => {
    const previousStatus = order.status
    const previousUpdatedAt = order.updatedAt
    const input = boardStatusInput(order, targetStatus)

    // Optimistic update (include updatedAt for COMPLETED column date filter)
    ordersStore.updateOrder({
      id: order.id,
      status: targetStatus,
      updatedAt: new Date().toISOString(),
    })

    try {
      const res = await mutationUpdateOrder({ id: order.id, input })
      // Apply server response (authoritative updatedAt)
      ordersStore.updateOrder(res.updateOrder)
    } catch (error) {
      // Revert on failure
      ordersStore.updateOrder({
        id: order.id,
        status: previousStatus,
        updatedAt: previousUpdatedAt,
      })
      toast.add({
        title: t(updateOrderErrorKey(error, { currentStatus: previousStatus, targetStatus })),
        color: 'error',
      })
    }
  }

  const updateOrder = async (newStatus?: OrderStatus) => {
    if (!selectedOrder.value || !newStatus || statusBusy.value) return

    if (newStatus === 'CANCELLED') {
      openCancelDialog()
      return
    }

    const estimatedReadyTime = readyTimeOnAccept(selectedOrder.value, newStatus)

    isSaving.value = true
    const currentStatus = selectedOrder.value.status
    try {
      const res = await mutationUpdateOrder({
        id: selectedOrder.value.id,
        input: { status: newStatus, estimatedReadyTime },
      })

      finishStatusChange('save', res.updateOrder)
    } catch (error) {
      if (import.meta.dev) console.error('Update failed:', error)
      toast.add({
        title: t(updateOrderErrorKey(error, { currentStatus, targetStatus: newStatus })),
        color: 'error',
      })
    } finally {
      isSaving.value = false
    }
  }

  // Mark payment as paid
  const markAsPaid = async () => {
    if (!selectedOrder.value || isUpdatingPayment.value) return

    isUpdatingPayment.value = true

    try {
      const res = await mutationUpdatePaymentStatus({
        orderId: selectedOrder.value.id,
        status: 'paid',
      })

      // A cash order has no payment until it is marked as paid: the server's answer is its payment.
      const payment = { ...selectedOrder.value.payment, ...res.updatePaymentStatus }
      selectedOrder.value.payment = payment
      ordersStore.updateOrder({ id: selectedOrder.value.id, payment })
    } catch (error) {
      if (import.meta.dev) console.error('Failed to update payment status:', error)
      toast.add({ title: t('orders.errors.paymentUpdateFailed'), color: 'error' })
    } finally {
      isUpdatingPayment.value = false
    }
  }

  // Cancellation dialog state
  const showCancelDialog = ref(false)
  const cancelDelay = ref(5)
  const cancelReason = ref<CancellationReason | null>(null)
  const confirmDisabled = computed(() => cancelDelay.value > 0 || cancelReason.value === null)
  let cancelTimer: number | undefined = undefined

  const openCancelDialog = () => {
    cancelDelay.value = 3
    cancelReason.value = null
    showCancelDialog.value = true
    cancelTimer = window.setInterval(() => {
      if (cancelDelay.value > 0) {
        cancelDelay.value -= 1
      } else {
        clearInterval(cancelTimer)
        cancelTimer = undefined
      }
    }, 1000)
  }

  const confirmCancellation = async () => {
    if (!selectedOrder.value || statusBusy.value || cancelReason.value === null) return
    isCancelling.value = true
    const currentStatus = selectedOrder.value.status
    try {
      const res = await mutationUpdateOrder({
        id: selectedOrder.value.id,
        input: { status: 'CANCELLED' as OrderStatus, cancellationReason: cancelReason.value },
      })
      ordersStore.updateOrder(res.updateOrder)
      showCancelDialog.value = false
      options.onDone?.('cancel')
      toast.add({ title: t('orders.statusAdvanced'), color: 'success' })
    } catch (error) {
      // The order is unchanged (a refund that fails leaves it as it was): the dialog stays open, to try again.
      toast.add({
        title: t(updateOrderErrorKey(error, { currentStatus, targetStatus: 'CANCELLED' })),
        color: 'error',
      })
    } finally {
      isCancelling.value = false
    }
  }

  const cancelCancellation = () => {
    // Not while the cancellation is on its way: the dialog closes by itself once it is done.
    if (isCancelling.value) return
    showCancelDialog.value = false
    if (cancelTimer !== undefined) {
      clearInterval(cancelTimer)
      cancelTimer = undefined
    }
  }

  onUnmounted(() => {
    if (cancelTimer !== undefined) {
      clearInterval(cancelTimer)
      cancelTimer = undefined
    }
  })

  return {
    selectedOrder,
    acceptMinutes,
    acceptExactTime,
    addMinutes,
    setReadyTime,
    rejectOrder,
    stagedStatus,
    isUpdatingPayment,
    quickActionLoading,
    isSaving,
    isCancelling,
    statusBusy,
    isAdvancing,
    availableStatuses,
    primaryStatuses,
    secondaryStatuses,
    handleStatusButton,
    selectOrder,
    quickStatusAdvance,
    quickAdvanceStatus,
    dropOrderStatus,
    updateOrder,
    markAsPaid,
    showRefundDialog,
    isRefunding,
    openRefundDialog,
    dismissRefund,
    confirmRefund,
    showCancelDialog,
    cancelDelay,
    cancelReason,
    confirmDisabled,
    openCancelDialog,
    confirmCancellation,
    cancelCancellation,
  }
}
