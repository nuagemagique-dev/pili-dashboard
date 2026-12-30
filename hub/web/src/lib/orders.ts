import type { CancellationReason, Order, OrderStatus } from '~/types'
import { ORDER_FIELDS } from '~/utils/orderFields'
import { nextActionOf, requestedReadyTime, updateOrderErrorKey } from '~/utils/orders'
import { acceptanceTime, atClock } from '~/utils/readyTime'
import { formatTimeOnly } from '~/utils/utils'
import { gql } from '@/lib/gql'
import { lang, t } from '@/lib/i18n'
import { Failure } from '@/lib/http'
import { useQuery, type Query } from '@/lib/query'
import { slug } from '@/lib/session'
import { reason, say } from '@/lib/toast'

/** The orders in progress and the recent ones. */
export const useOrders = (): Query<Order[]> =>
  useQuery(
    () => `orders:${slug.value}`,
    async () =>
      (await gql<{ orders: Order[] }>(/* GraphQL */ `query { orders { ${ORDER_FIELDS} } }`)).orders,
    ['order', 'status'],
  )

export const useOrder = (id: () => string): Query<Order & { cancellationReason: string | null }> =>
  useQuery(
    () => `order:${slug.value}:${id()}`,
    async () =>
      (
        await gql<{ order: Order & { cancellationReason: string | null } }>(
          /* GraphQL */ `query ($id: ID!) { order(id: $id) { ${ORDER_FIELDS} cancellationReason } }`,
          { id: id() },
        )
      ).order,
    ['status'],
  )

/** An instant as the API takes it, cut to the minute. */
const toMinute = (at: Date): string =>
  new Date(Math.floor(at.getTime() / 60_000) * 60_000).toISOString()

const change = (id: string, input: Record<string, unknown>): Promise<unknown> =>
  gql(
    /* GraphQL */ 'mutation ($id: ID!, $input: UpdateOrderInput!) { updateOrder(id: $id, input: $input) { id } }',
    {
      id,
      input,
    },
  )

/** Runs a change of an order; a refusal is explained and gives false. */
const tried = async (run: () => Promise<unknown>, fallback?: string): Promise<boolean> => {
  try {
    await run()
    return true
  } catch (error) {
    const known = error instanceof Failure && error.errors.length > 0
    say(known ? t(updateOrderErrorKey(error, {}, fallback)) : reason(error), undefined, true)
    return false
  }
}

/** Accepts an order: ready at `exact` ("19:35"), else at the time asked for, else in `minutes`. */
export const accept = (order: Order, minutes: number, exact = ''): Promise<boolean> => {
  const now = new Date()
  const at = exact === '' ? null : atClock(exact, requestedReadyTime(order, now) ?? now)
  return tried(() =>
    change(order.id, {
      status: 'PREPARING',
      estimatedReadyTime: toMinute(at ?? acceptanceTime(order, minutes, now)),
    }),
  )
}

export const moveTo = (order: Order, status: OrderStatus): Promise<boolean> =>
  tried(() => change(order.id, { status }))

/** The next step of an accepted order, from its card. */
export const advance = async (order: Order): Promise<boolean> => {
  const next = nextActionOf(order)
  if (next === undefined || !(await moveTo(order, next))) return false
  say(t('orders.statusAdvanced'))
  return true
}

export const cancel = (order: Order, why: CancellationReason): Promise<boolean> =>
  tried(() => change(order.id, { status: 'CANCELLED', cancellationReason: why }))

/** Moves the ready time of an accepted order; the message can put the previous one back. */
export const setReadyAt = async (order: Order, at: Date, done: () => void): Promise<void> => {
  const next = toMinute(at)
  if (!(await tried(() => change(order.id, { estimatedReadyTime: next })))) return
  done()
  const previous = order.estimatedReadyTime
  const undo = async (): Promise<void> => {
    if (await tried(() => change(order.id, { estimatedReadyTime: previous }))) done()
  }
  say(
    t('orders.newReadyTime', { time: formatTimeOnly(next, lang.value) }),
    previous === null ? undefined : () => void undo(),
  )
}

export const markPaid = (order: Order): Promise<boolean> =>
  tried(
    () =>
      gql(
        /* GraphQL */ 'mutation ($id: ID!) { updatePaymentStatus(orderId: $id, status: "paid") { id } }',
        {
          id: order.id,
        },
      ),
    'orders.errors.paymentUpdateFailed',
  )

export const refund = (order: Order): Promise<boolean> =>
  tried(
    () =>
      gql(/* GraphQL */ 'mutation ($id: ID!) { refundOrder(id: $id) { id } }', { id: order.id }),
    'orders.errors.refundFailed',
  )

export interface PastOrder {
  id: string
  createdAt: string
  status: OrderStatus
  type: 'DELIVERY' | 'PICKUP'
  totalPrice: string
  displayCustomerName: string
}
export const PAST_PAGE = 30
export const pastOrders = async (search: string, page: number): Promise<PastOrder[]> =>
  (
    await gql<{ orderHistory: { orders: PastOrder[] } }>(
      /* GraphQL */ `
        query ($input: OrderHistoryInput) {
          orderHistory(input: $input) {
            orders {
              id
              createdAt
              status
              type
              totalPrice
              displayCustomerName
            }
          }
        }
      `,
      { input: { first: PAST_PAGE, page, ...(search === '' ? {} : { search }) } },
    )
  ).orderHistory.orders
