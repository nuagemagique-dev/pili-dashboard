import type { Translate } from '~/utils/translate'
import type { Order, OrderStatus, OrderType } from '~/types'
import { brusselsDateISO, formatDayShort, formatPrice, formatTimeOnly } from '~/utils/utils'
import { centsToEuros, toCents } from '~/utils/money'
import { hasText, isRecord } from '~/utils/guards'

/*
 * Pure order logic of the orders board (pages/orders.vue) and the mobile order page: allowed status moves, elapsed
 * time and lateness, payment chips, the discount breakdown, the kanban columns / mobile tabs and the drag & drop rules.
 * Nothing here reads the clock or the i18n instance: the caller passes `now` and `t`.
 */

export type UiColor = 'success' | 'error' | 'primary' | 'secondary' | 'info' | 'warning' | 'neutral'

// ─── Status machine ─────────────────────────────────────────────────────────────

// Define allowed transitions based on current status and delivery option
export const getAllowedStatuses = (
  current: OrderStatus,
  deliveryOption: OrderType,
): OrderStatus[] => {
  let allowed: OrderStatus[] = []
  switch (current) {
    case 'PENDING':
      // Accepting a pending order goes straight to the kitchen (there is no intermediate status)
      allowed = ['PREPARING']
      break
    case 'PREPARING':
      // A delivery leaves with the courier as soon as it is ready, as on the handheld.
      allowed = [deliveryOption === 'DELIVERY' ? 'OUT_FOR_DELIVERY' : 'AWAITING_PICK_UP']
      break
    case 'AWAITING_PICK_UP':
      if (deliveryOption === 'DELIVERY') {
        allowed = ['OUT_FOR_DELIVERY']
      } else if (deliveryOption === 'PICKUP') {
        allowed = ['PICKED_UP', 'FAILED']
      }
      break
    case 'OUT_FOR_DELIVERY':
      allowed = ['DELIVERED', 'FAILED']
      break
    case 'DELIVERED':
    case 'PICKED_UP':
    case 'FAILED':
    case 'CANCELLED':
      allowed = []
      break
  }
  if (current !== 'CANCELLED') {
    allowed.push('CANCELLED')
  }
  return allowed
}

// Chip tone per order status (Pili: PENDING amber, PREPARING neutral, ready/done green, cancelled red)
export const ORDER_STATUS_CHIP_TONE: Record<
  string,
  'warning' | 'danger' | 'success' | 'info' | 'neutral'
> = {
  PENDING: 'warning',
  PREPARING: 'neutral',
  AWAITING_PICK_UP: 'success',
  OUT_FOR_DELIVERY: 'info',
  DELIVERED: 'success',
  PICKED_UP: 'success',
  CANCELLED: 'danger',
  FAILED: 'danger',
}

export const isActiveStatus = (status: OrderStatus): boolean =>
  ['PENDING', 'PREPARING'].includes(status)

/** Nothing left to do for the kitchen or the courier. */
export const isClosedStatus = (status: OrderStatus): boolean =>
  ['DELIVERED', 'PICKED_UP', 'CANCELLED', 'FAILED'].includes(status)

/** The status the one-tap "next" button moves an order to (the first allowed one that is not cancel / failed). */
export const nextActionOf = (order: Order): OrderStatus | undefined =>
  getAllowedStatuses(order.status, order.type).find((s) => s !== 'CANCELLED' && s !== 'FAILED')

/**
 * i18n key of the button that moves an order from `current` to `target`. Accepting a pending order reads "Confirm"
 * (it goes straight to PREPARING); every other move is labelled with the target status.
 */
export const statusActionLabelKey = (current: OrderStatus, target: OrderStatus): string =>
  current === 'PENDING' && target === 'PREPARING'
    ? 'orders.nextAction.preparing'
    : `orders.status.${target.toLowerCase()}`

export const getStatusIcon = (status: OrderStatus): string => {
  const statusIcons: Record<string, string> = {
    PENDING: 'i-lucide-clock',
    PREPARING: 'i-lucide-chef-hat',
    AWAITING_PICK_UP: 'i-lucide-hourglass',
    OUT_FOR_DELIVERY: 'i-lucide-bike',
    DELIVERED: 'i-lucide-package-check',
    PICKED_UP: 'i-lucide-circle-check-big',
    FAILED: 'i-lucide-circle-alert',
    CANCELLED: 'i-lucide-circle-x',
  }
  return statusIcons[status] ?? 'i-lucide-circle-help'
}

export const getStatusColor = (status: OrderStatus): UiColor => {
  const colors: Record<string, UiColor> = {
    PENDING: 'warning',
    PREPARING: 'neutral',
    AWAITING_PICK_UP: 'success',
    OUT_FOR_DELIVERY: 'info',
    DELIVERED: 'success',
    PICKED_UP: 'success',
    FAILED: 'error',
    CANCELLED: 'error',
  }
  return colors[status] ?? 'neutral'
}

// ─── Elapsed time and lateness ──────────────────────────────────────────────────

const MINUTE_MS = 60_000
/** An active order waiting longer than this is "late" (banner, red border, late chip). */
export const LATE_AFTER_MS = 2 * 60 * MINUTE_MS
/** Minutes after which the elapsed time turns amber, then red. */
export const WARNING_AFTER_MIN = 5
export const ERROR_AFTER_MIN = 15
const timeOf = (now: Date | number): number => (typeof now === 'number' ? now : now.getTime())

/** The ready time the customer asked for, while it is still ahead; null for "as soon as possible" or a past time. */
export const requestedReadyTime = (order: Order, now: Date | number): Date | null => {
  if (!hasText(order.preferredReadyTime)) return null
  const requested = new Date(order.preferredReadyTime)
  return requested.getTime() > timeOf(now) ? requested : null
}

const dayOf = (iso: string): string => brusselsDateISO(new Date(iso))

/** For whom a time is written: their language, and the day it is for them (Brussels YYYY-MM-DD). */
export interface Reader {
  locale: string
  today: string
}

/**
 * A ready time of the order: "18:30", or "jeu. 31/12 18:30" when it is for another day than the one it was placed on,
 * so that an order placed ahead is never taken for one of today. On that day it is an order like any other:
 * the time alone.
 */
export const readyTimeLabel = (order: Order, iso: string, { locale, today }: Reader): string => {
  const time = formatTimeOnly(iso, locale)
  if (time === '--:--' || dayOf(iso) === today || dayOf(iso) === dayOf(order.createdAt)) return time
  return `${formatDayShort(iso, locale)} ${time}`
}

/** Placed ahead for a day after `today` (Brussels YYYY-MM-DD): nothing to do for it yet. */
export const isForLaterDay = (order: Order, today: string): boolean => {
  const readyAt = order.estimatedReadyTime ?? order.preferredReadyTime
  return !isClosedStatus(order.status) && hasText(readyAt) && dayOf(readyAt) > today
}

/** The orders of today first, then those placed ahead for later days, the nearest day first. */
const laterDaysLast = (orders: Order[], today: string): Order[] => {
  const readyAt = (o: Order) => new Date((o.estimatedReadyTime ?? o.preferredReadyTime)!).getTime()
  const later = orders.filter((o) => isForLaterDay(o, today))
  return [
    ...orders.filter((o) => !isForLaterDay(o, today)),
    ...later.sort((a, b) => readyAt(a) - readyAt(b)),
  ]
}

/** Since when (ms) an order keeps its customer waiting: a pre-order only from the time the customer asked for. */
export const waitingSince = (order: Order): number => {
  const created = new Date(order.createdAt).getTime()
  if (!hasText(order.preferredReadyTime)) return created
  return Math.max(created, new Date(order.preferredReadyTime).getTime() || created)
}

/**
 * Elapsed time since the order came in ("il y a 12 min" / "il y a 3h"), and the colour class of how long its customer
 * has been waiting (green < 5 min, amber < 15 min, red beyond). A creation date in the future counts as 0 minutes.
 */
export const getTimeSince = (
  order: Order,
  now: Date | number,
  t: Translate,
): { text: string; color: string } => {
  const minutesSince = (ms: number) => Math.max(0, Math.floor((timeOf(now) - ms) / MINUTE_MS))
  const age = minutesSince(new Date(order.createdAt).getTime())
  const waiting = minutesSince(waitingSince(order))

  const text =
    age < 60
      ? t('orders.timeSince.minutes', { count: age })
      : t('orders.timeSince.hours', { count: Math.floor(age / 60) })
  const color =
    waiting < WARNING_AFTER_MIN
      ? 'text-success'
      : waiting < ERROR_AFTER_MIN
        ? 'text-warning'
        : 'text-error'

  return { text, color }
}

/** Late = active order whose customer has been waiting for more than 2 hours. */
export const isLateOrder = (order: Order, now: Date | number): boolean =>
  isActiveStatus(order.status) && timeOf(now) - waitingSince(order) > LATE_AFTER_MS

/** The late orders of the list, in list order. */
export const staleOrders = (orders: Order[], now: Date | number): Order[] =>
  orders.filter((order) => isLateOrder(order, now))

/** The late order that has waited longest (null when none is late). */
export const oldestLateOrder = (orders: Order[], now: Date | number): Order | null =>
  [...staleOrders(orders, now)].sort((a, b) => waitingSince(a) - waitingSince(b))[0] ?? null

/** Whole hours the customer has waited (for the "late since N hours" alert). */
export const hoursWaited = (order: Order, now: Date | number): number =>
  Math.floor((timeOf(now) - waitingSince(order)) / 3_600_000)

/** Minutes a new order may wait before its card turns amber, then red. */
const PENDING_WARNING_MIN = 5
const PENDING_ERROR_MIN = 8
/** Minutes before the ready time from which a card is amber. */
const DEADLINE_WARNING_MIN = 5

/** When a new order reached the restaurant (ISO): an online one once it was paid, which can be minutes after checkout. */
export const receivedAt = (order: Order): string => {
  const paidAt = order.isOnlinePayment ? order.payment?.paidAt : null
  return hasText(paidAt) ? paidAt : order.createdAt
}

/** How pressing an order is (the left edge of its card): a new order by its wait, an accepted one by its ready time. */
export const urgencyOf = (
  order: Order,
  now: Date | number,
): 'neutral' | 'success' | 'warning' | 'error' => {
  if (isClosedStatus(order.status)) return 'neutral'
  const minutes = (ms: number) => Math.floor(ms / MINUTE_MS)
  if (order.status === 'PENDING') {
    const waited = minutes(timeOf(now) - new Date(receivedAt(order)).getTime())
    return waited >= PENDING_ERROR_MIN
      ? 'error'
      : waited >= PENDING_WARNING_MIN
        ? 'warning'
        : 'success'
  }
  const readyAt = order.estimatedReadyTime ?? order.preferredReadyTime
  if (!hasText(readyAt)) return 'success'
  const left = minutes(new Date(readyAt).getTime() - timeOf(now))
  return left < 0 ? 'error' : left < DEADLINE_WARNING_MIN ? 'warning' : 'success'
}

// ─── Payment ────────────────────────────────────────────────────────────────────

const paymentStatusOf = (order: Order): string | undefined => order.payment?.status?.toLowerCase()

/** Cancelled, or failed (not delivered, not picked up): no money is collected for it any more. */
const isLost = (order: Order): boolean => order.status === 'CANCELLED' || order.status === 'FAILED'

/** Unpaid cash order still to collect (a cancelled or failed one is not). */
export const isUnpaidCash = (order: Order): boolean =>
  !order.isOnlinePayment && paymentStatusOf(order) !== 'paid' && !isLost(order)

const refundedCents = (order: Order): number => toCents(order.payment?.amountRefunded)

/** What can still be given back of the online payment of a failed order, in euros; 0 when there is nothing to refund. */
export const refundableAmount = (order: Order): number => {
  if (order.status !== 'FAILED' || !order.isOnlinePayment || paymentStatusOf(order) !== 'paid')
    return 0
  const paid = toCents(order.payment?.amount ?? order.totalPrice)
  return centsToEuros(Math.max(0, paid - refundedCents(order)))
}

/** Colour class of the payment icon: red when the payment failed, amber for cash not yet collected. */
export const getPaymentIconClass = (order: Order): string => {
  if (paymentStatusOf(order) === 'failed') return 'text-error'
  if (isUnpaidCash(order)) return 'text-warning'
  return ''
}

export const getPaymentStatusColor = (status: string | undefined): UiColor => {
  if (!hasText(status)) return 'error'
  const colors: Record<string, UiColor> = {
    open: 'warning',
    cancelled: 'neutral',
    canceled: 'neutral',
    pending: 'neutral',
    expired: 'neutral',
    failed: 'error',
    paid: 'success',
  }
  return colors[status.toLowerCase()] ?? 'neutral'
}

/**
 * Payment chip: unpaid cash = amber "to collect", paid online = green, refunded = neutral with the amount.
 * `detail` also returns a chip for paid cash and for every other payment state.
 */
export const paymentChip = (
  order: Order,
  t: Translate,
  detail = false,
): { color: UiColor; label: string } | null => {
  const status = paymentStatusOf(order)
  if (refundedCents(order) > 0) {
    const amount = formatPrice(centsToEuros(refundedCents(order)))
    return { color: 'neutral', label: t('orders.payment.refunded', { amount }) }
  }
  if (status === 'paid') {
    return detail || order.isOnlinePayment
      ? { color: 'success', label: t('orders.payment.status.paid') }
      : null
  }
  if (!order.isOnlinePayment && (!hasText(status) || status === 'open' || status === 'pending')) {
    if (isUnpaidCash(order)) return { color: 'warning', label: t('orders.toCollect') }
    return detail ? { color: 'neutral', label: t('orders.payment.status.notPaid') } : null
  }
  return {
    color: getPaymentStatusColor(order.payment?.status),
    label: t(`orders.payment.status.${status ?? 'notPaid'}`),
  }
}

/** Whether staff can still mark the order as paid. */
export const canMarkAsPaid = (order: Order): boolean =>
  paymentStatusOf(order) !== 'paid' && !isLost(order)

/** What a cash customer pays with and the change to bring, in euros; null when they did not say. */
export const cashDetails = (order: Order): { given: number; change: number } | null => {
  const given = toCents(order.cashPaymentAmount)
  if (order.isOnlinePayment || !given) return null
  return {
    given: centsToEuros(given),
    change: centsToEuros(Math.max(0, given - toCents(order.totalPrice))),
  }
}

// ─── Items and amounts ──────────────────────────────────────────────────────────

/** Item names: French first, Chinese translation below when it exists and differs. */
export const itemNames = (item: Order['items'][number]): { main: string; zh: string } => {
  const translations = item.product.translations ?? []
  const frName = translations.find((tr) => tr.language === 'fr')?.name
  const main = hasText(frName) ? frName : item.product.name
  const zh = translations.find((tr) => tr.language === 'zh')?.name
  return { main, zh: hasText(zh) && zh !== main ? zh : '' }
}

/** The chosen options of a line, one label each ("Œuf ×2" when taken twice). */
export const itemOptions = (item: Order['items'][number]): string[] => {
  const selections = item.selections ?? []
  if (!selections.length) return item.choice ? [item.choice.name] : []
  return selections.map(({ choice, quantity }) =>
    quantity > 1 ? `${choice.name} ×${quantity}` : choice.name,
  )
}

/** Sum of the line totals, in integer cents. */
export const itemsSubtotalCents = (order: Pick<Order, 'items'> | null | undefined): number =>
  (order?.items ?? []).reduce((sum, item) => sum + toCents(item.totalPrice), 0)

/** Whether the order has a discount or a fee to show between the items and the total. */
export const hasBreakdown = (
  order: Pick<Order, 'discountAmount' | 'deliveryFee' | 'transactionFee'> | null | undefined,
): boolean => {
  if (!order) return false
  return [order.discountAmount, order.deliveryFee, order.transactionFee].some(
    (amount) => toCents(amount) > 0,
  )
}

// ─── Mobile card ────────────────────────────────────────────────────────────────

/** "1,8 km" from the restaurant, for a delivery whose distance is known; '' otherwise. */
export const formatDistance = (order: Order, locale: string): string => {
  const meters = order.address?.distance ?? 0
  if (order.type !== 'DELIVERY' || meters <= 0) return ''
  return new Intl.NumberFormat(locale === 'fr' || locale === 'nl' ? `${locale}-BE` : locale, {
    style: 'unit',
    unit: 'kilometer',
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(meters / 1000)
}

/** "19:00 → 19:30": the time asked for and the estimate, when they differ; '' otherwise. */
export const movedReadyTime = (order: Order, reader: Reader): string => {
  const { locale } = reader
  if (!hasText(order.preferredReadyTime) || !hasText(order.estimatedReadyTime)) return ''
  const wanted = formatTimeOnly(order.preferredReadyTime, locale)
  const estimated = formatTimeOnly(order.estimatedReadyTime, locale)
  if (dayOf(order.preferredReadyTime) !== dayOf(order.estimatedReadyTime))
    return `${readyTimeLabel(order, order.preferredReadyTime, reader)} → ${readyTimeLabel(order, order.estimatedReadyTime, reader)}`
  return wanted === estimated
    ? ''
    : `${readyTimeLabel(order, order.preferredReadyTime, reader)} → ${estimated}`
}

/** Second line of a mobile order card: "3 articles · prête vers 19:30 · Rue Saint-Gilles 12 · 1,8 km · Cash". */
export const cardMeta = (order: Order, t: Translate, reader: Reader): string => {
  const moved = movedReadyTime(order, reader)
  const readyAt =
    moved ||
    (hasText(order.estimatedReadyTime)
      ? t('orders.readyAround', {
          time: readyTimeLabel(order, order.estimatedReadyTime, reader),
        })
      : hasText(order.preferredReadyTime)
        ? t('orders.wantedAt', {
            time: readyTimeLabel(order, order.preferredReadyTime, reader),
          })
        : '')
  const street =
    order.type === 'DELIVERY'
      ? order.address
        ? `${order.address.streetName} ${order.address.houseNumber}`.trim()
        : (order.displayAddress ?? '').replace(/,[\s\S]*$/u, '')
      : ''
  return [
    t('orders.articles', { count: order.items.length }, order.items.length),
    readyAt,
    street,
    formatDistance(order, reader.locale),
    t(order.isOnlinePayment ? 'orders.paymentMethod.online' : 'orders.paymentMethod.cash'),
  ]
    .filter(Boolean)
    .join(' · ')
}

// ─── Kanban board and mobile tabs ───────────────────────────────────────────────

export interface KanbanColumnDef {
  key: string
  statuses: OrderStatus[]
  dropStatus: OrderStatus | null
  icon: string
}

export const KANBAN_COLUMN_DEFS: KanbanColumnDef[] = [
  { key: 'NEW', statuses: ['PENDING'], dropStatus: null, icon: 'i-lucide-inbox' },
  { key: 'PREPARING', statuses: ['PREPARING'], dropStatus: 'PREPARING', icon: 'i-lucide-chef-hat' },
  {
    key: 'AWAITING_PICK_UP',
    statuses: ['AWAITING_PICK_UP'],
    dropStatus: 'AWAITING_PICK_UP',
    icon: 'i-lucide-hourglass',
  },
  {
    key: 'OUT_FOR_DELIVERY',
    statuses: ['OUT_FOR_DELIVERY'],
    dropStatus: 'OUT_FOR_DELIVERY',
    icon: 'i-lucide-bike',
  },
  {
    key: 'COMPLETED',
    statuses: ['DELIVERED', 'PICKED_UP', 'CANCELLED', 'FAILED'],
    dropStatus: 'DELIVERED',
    icon: 'i-lucide-circle-check-big',
  },
]

/** Orders of the "completed" views last updated on the given Brussels calendar day. */
const updatedOnDay = (orders: Order[], day: string): Order[] =>
  orders.filter((o) => hasText(o.updatedAt) && brusselsDateISO(new Date(o.updatedAt)) === day)

/** The two days of the board, each a Europe/Brussels YYYY-MM-DD. */
export interface BoardDays {
  /** The day whose orders the "completed" views list. */
  completed: string
  /** Orders placed ahead for a day after this one come last. */
  today: string
}

/** The kanban columns with their label and orders. */
export const buildKanbanColumns = (
  orders: Order[],
  { completed, today }: BoardDays,
  t: Translate,
) =>
  KANBAN_COLUMN_DEFS.map((def) => {
    let filtered = orders.filter((o) => def.statuses.includes(o.status))
    if (def.key === 'COMPLETED') {
      filtered = updatedOnDay(filtered, completed)
    }
    return {
      ...def,
      label:
        def.key === 'COMPLETED'
          ? t('orders.statusShort.completed')
          : def.key === 'NEW'
            ? t('orders.statusShort.new')
            : t(`orders.status.${def.key.toLowerCase()}`),
      orders: laterDaysLast(filtered, today),
    }
  })

/** Whether an order of this status can be dropped on the column: the column accepts drops and is not where it already is. */
export const canDropOnColumn = (status: OrderStatus, column: KanbanColumnDef): boolean =>
  Boolean(column.dropStatus) && !column.statuses.includes(status)

export type DropDecision =
  | { kind: 'ignore' }
  | { kind: 'invalid' }
  | { kind: 'move'; status: OrderStatus }

/**
 * What dropping an order on a column does: nothing (the column takes no drops, or the order is already in it), a
 * refusal (the status machine does not allow that move) or the move to the target status. The completed column
 * resolves the terminal status from the order type (pickup -> PICKED_UP, delivery -> DELIVERED).
 */
export const resolveDrop = (order: Order, column: KanbanColumnDef): DropDecision => {
  if (!column.dropStatus || column.statuses.includes(order.status)) return { kind: 'ignore' }

  let targetStatus = column.dropStatus
  if (column.key === 'COMPLETED') {
    targetStatus = order.type === 'PICKUP' ? 'PICKED_UP' : 'DELIVERED'
  }

  if (!getAllowedStatuses(order.status, order.type).includes(targetStatus)) {
    return { kind: 'invalid' }
  }
  return { kind: 'move', status: targetStatus }
}

export type MobileTab = 'new' | 'kitchen' | 'out' | 'done'

export const MOBILE_TABS: { key: MobileTab; statuses: OrderStatus[] }[] = [
  { key: 'new', statuses: ['PENDING'] },
  { key: 'kitchen', statuses: ['PREPARING'] },
  { key: 'out', statuses: ['AWAITING_PICK_UP', 'OUT_FOR_DELIVERY'] },
  { key: 'done', statuses: ['DELIVERED', 'PICKED_UP', 'CANCELLED', 'FAILED'] },
]

/** The orders of a mobile tab; "done" only lists the orders updated on `completedDate` (Brussels YYYY-MM-DD). */
export const mobileTabOrders = (
  orders: Order[],
  key: MobileTab,
  completedDate: string,
): Order[] => {
  const tab = MOBILE_TABS.find((x) => x.key === key)!
  const list = orders.filter((o) => tab.statuses.includes(o.status))
  return key === 'done' ? updatedOnDay(list, completedDate) : list
}

/**
 * Cards of a mobile tab: oldest first in the active tabs (those placed ahead for later days last), newest
 * first in "done".
 */
export const mobileCards = (
  orders: Order[],
  key: MobileTab,
  { completed, today }: BoardDays,
): Order[] => {
  const byDate = (o: Order) => new Date(o.createdAt).getTime()
  const cards = [...mobileTabOrders(orders, key, completed)].sort((a, b) =>
    key === 'done' ? byDate(b) - byDate(a) : byDate(a) - byDate(b),
  )
  return laterDaysLast(cards, today)
}

// ─── Why an order update failed ─────────────────────────────────────────────────

/** Backend error codes of `updateOrder` with their own message for the staff (the order is left unchanged by all of them). */
const UPDATE_ORDER_ERROR_KEYS: Record<string, string> = {
  // The payment could not be refunded / cancelled at Mollie: nothing was changed, trying again can work.
  PAYMENT_SETTLEMENT_FAILED: 'orders.errors.paymentSettlementFailed',
  // Mollie cannot refund this payment (voucher, expired refund window...): retrying cannot work, refund by hand.
  PAYMENT_NOT_REFUNDABLE: 'orders.errors.paymentNotRefundable',
}

/** The GraphQL errors of a failed request (`$gqlFetch` throws the raw `errors` array, or an object carrying it). */
export const gqlErrorEntries = (error: unknown): unknown[] => {
  if (Array.isArray(error)) return error
  const errors = isRecord(error) ? error.errors : undefined
  return Array.isArray(errors) ? errors : [error]
}

/** The `extensions.code` of every GraphQL error of a failed request. */
export const gqlErrorCodes = (error: unknown): string[] => {
  const codes: string[] = []
  for (const entry of gqlErrorEntries(error)) {
    const code = isRecord(entry) && isRecord(entry.extensions) ? entry.extensions.code : undefined
    if (typeof code === 'string') codes.push(code)
  }
  return codes
}

/**
 * tsb-service refuses to reopen a cancelled order whose payment was refunded or cancelled with a plain USER_ERROR whose
 * message says "... so it cannot be reopened; create a new order instead" (resolver `refuseReopeningSettledOrder`): it
 * has no code of its own, so the message is the only thing that tells this case from any other USER_ERROR.
 */
const isReopenRefusal = (error: unknown): boolean =>
  gqlErrorEntries(error).some((entry) => {
    if (!isRecord(entry)) return false
    const { message, extensions } = entry
    return (
      isRecord(extensions) &&
      extensions.code === 'USER_ERROR' &&
      typeof message === 'string' &&
      /cannot be reopened/iu.test(message)
    )
  })

/**
 * The i18n key of the message to show when `updateOrder` fails: a specific one for a payment that could not be
 * refunded or cancelled, one for reopening a cancelled order whose payment was settled (only when moving a cancelled
 * order to another status AND the backend's USER_ERROR says it cannot be reopened; the UI offers no such move today,
 * `getAllowedStatuses('CANCELLED')` is empty, so this is defensive), the generic "failed to update" for everything else
 * (network, server, any other USER_ERROR...).
 */
export const updateOrderErrorKey = (
  error: unknown,
  context: { currentStatus?: OrderStatus; targetStatus?: OrderStatus } = {},
  fallback = 'orders.errors.updateFailed',
): string => {
  const codes = gqlErrorCodes(error)
  for (const code of codes) {
    const key = UPDATE_ORDER_ERROR_KEYS[code]
    if (hasText(key)) return key
  }
  const reopening =
    context.currentStatus === 'CANCELLED' &&
    context.targetStatus !== undefined &&
    context.targetStatus !== 'CANCELLED'
  if (reopening && isReopenRefusal(error)) return 'orders.errors.refundedNotReopenable'
  return fallback
}
