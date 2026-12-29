import type { Order, OrderType } from '~/types'
import { brusselsDateISO, brusselsDateTimeLocalToISO } from '~/utils/utils'
import { requestedReadyTime } from '~/utils/orders'

/*
 * The ready times staff can pick, the same as on the handheld (ReadyTimePresets.kt): change both together.
 *  - accepting: minutes from now, by type of order;
 *  - once accepted: minutes added to the estimate.
 */

const range = (from: number, to: number): number[] =>
  Array.from({ length: (to - from) / 10 + 1 }, (_, index) => from + index * 10)

const ACCEPTANCE: Record<OrderType, { minutes: number[]; default: number }> = {
  DELIVERY: { minutes: range(30, 90), default: 40 },
  PICKUP: { minutes: range(20, 60), default: 30 },
}

export const acceptancePresets = (type: OrderType): number[] => ACCEPTANCE[type].minutes
export const defaultAcceptance = (type: OrderType): number => ACCEPTANCE[type].default

/** Minutes added to the estimate of an accepted order; the first one is the button of the card. */
export const INCREMENTS = [5, 10, 15]

/** When an order accepted now is ready: at the time the customer asked for, else `minutes` from now. */
export const acceptanceTime = (order: Order, minutes: number, now: Date): Date =>
  requestedReadyTime(order, now) ?? new Date(now.getTime() + minutes * 60_000)

/** "19:35" (Brussels) on the Brussels day of `reference`, as an instant; null when it is not a time. */
export const atClock = (time: string, reference: Date): Date | null => {
  const iso = brusselsDateTimeLocalToISO(`${brusselsDateISO(reference)}T${time}`)
  return iso === null ? null : new Date(iso)
}

// ─── Time left to accept a new order ────────────────────────────────────────────

/** The platforms cancel an order left without an answer for 10 minutes. */
const ACCEPT_WINDOW_S = 10 * 60

export interface AcceptCountdown {
  /** "7:42", never below "0:00". */
  text: string
  tone: 'neutral' | 'warning' | 'error'
  /** Under a minute: dimmed every other second. */
  dimmed: boolean
}

export const acceptCountdown = (receivedAt: string, now: Date): AcceptCountdown => {
  const elapsed = Math.floor((now.getTime() - new Date(receivedAt).getTime()) / 1000)
  const left = Math.max(0, ACCEPT_WINDOW_S - elapsed)
  return {
    text: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`,
    tone: left <= 120 ? 'error' : left <= 300 ? 'warning' : 'neutral',
    dimmed: left < 60 && left % 2 === 1,
  }
}
