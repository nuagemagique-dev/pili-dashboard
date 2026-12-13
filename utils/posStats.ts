import { brusselsDateISO, shiftBrusselsDate } from '~/utils/utils'

/*
 * The POS sales statistics (posSalesStats of pili-api, docs/posstats there). They come from the file the POS uploads
 * after each Z report, so the latest day is yesterday at best. Amounts are integer cents, VAT included.
 */

export const POS_SALES_STATS = /* GraphQL */ `
  query PosSalesStats($from: String!, $to: String!, $topLimit: Int) {
    posSalesStats(from: $from, to: $to, topLimit: $topLimit) {
      from
      to
      days
      lastBookingDate
      turnoverCents
      vatCents
      salesCount
      refundCount
      refundCents
      averageTicketCents
      untimedTickets
      byDay {
        bookingDate
        turnoverCents
        salesCount
        onlineCents
        offlineCents
      }
      byChannel {
        channel
        origin
        turnoverCents
        salesCount
      }
      byOrigin {
        origin
        turnoverCents
        salesCount
      }
      byHour {
        hour
        turnoverCents
        salesCount
      }
      topProducts {
        productCode
        productName
        department
        quantity
        turnoverCents
      }
      byPayment {
        method
        amountCents
      }
      platforms {
        source
        orderCount
        amountCents
      }
    }
  }
`

export interface PosSalesDay {
  bookingDate: string
  turnoverCents: number
  salesCount: number
  onlineCents: number
  offlineCents: number
}
export interface PosSalesChannel {
  channel: string
  origin: string
  turnoverCents: number
  salesCount: number
}
export interface PosSalesOrigin {
  origin: string
  turnoverCents: number
  salesCount: number
}
export interface PosSalesHour {
  hour: number
  turnoverCents: number
  salesCount: number
}
export interface PosProductSales {
  productCode: string | null
  productName: string
  department: string | null
  quantity: number
  turnoverCents: number
}
export interface PosPaymentSales {
  method: string
  amountCents: number
}
export interface PosPlatformSales {
  source: string
  orderCount: number
  amountCents: number
}
export interface PosSalesStats {
  from: string
  to: string
  days: number
  lastBookingDate: string | null
  turnoverCents: number
  vatCents: number
  salesCount: number
  refundCount: number
  refundCents: number
  averageTicketCents: number
  untimedTickets: number
  byDay: PosSalesDay[]
  byChannel: PosSalesChannel[]
  byOrigin: PosSalesOrigin[]
  byHour: PosSalesHour[]
  topProducts: PosProductSales[]
  byPayment: PosPaymentSales[]
  platforms: PosPlatformSales[]
}

export type StatsPeriod = 'yesterday' | 'last7' | 'last30' | 'thisMonth' | 'lastMonth'

export const STATS_PERIODS: StatsPeriod[] = [
  'yesterday',
  'last7',
  'last30',
  'thisMonth',
  'lastMonth',
]

/**
 * The booking dates of a period, as seen from `today` (YYYY-MM-DD, Brussels). The data of a day arrives after its Z, so
 * the ranges end yesterday; "this month" on the 1st is the 1st alone (empty until tonight's Z).
 */
export function periodRange(
  period: StatsPeriod,
  today: string = brusselsDateISO(),
): { from: string; to: string } {
  const yesterday = shiftBrusselsDate(today, -1)
  const monthStart = `${today.slice(0, 7)}-01`
  const lastMonthEnd = shiftBrusselsDate(monthStart, -1)
  const ranges: Record<StatsPeriod, { from: string; to: string }> = {
    yesterday: { from: yesterday, to: yesterday },
    last7: { from: shiftBrusselsDate(today, -7), to: yesterday },
    last30: { from: shiftBrusselsDate(today, -30), to: yesterday },
    thisMonth: { from: monthStart, to: yesterday < monthStart ? monthStart : yesterday },
    lastMonth: { from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd },
  }
  return ranges[period]
}

/** The share of `part` in `total`, as a whole percentage (0 when the total is not positive). */
export function percentOf(part: number, total: number): number {
  if (total <= 0) return 0
  return Math.round((part * 100) / total)
}

/** Hours before this one belong to the evening before: a service that runs past midnight stays in one piece. */
export const DAY_STARTS_AT_HOUR = 5

/** The place of an hour on the chart: 05:00 first, 04:00 last. */
export const hourOrder = (hour: number): number => (hour < DAY_STARTS_AT_HOUR ? hour + 24 : hour)

/**
 * The hours to draw, from the first to the last hour that has tickets, with the empty hours in between as zeros (a
 * gap must look like a gap, not vanish). The chart's day starts at 05:00, so 00:30 comes after 23:00. Empty when no
 * ticket has a time.
 */
export function hourSeries(hours: PosSalesHour[]): PosSalesHour[] {
  if (hours.length === 0) return []
  const byHour = new Map(hours.map((h) => [h.hour, h]))
  const first = Math.min(...hours.map((h) => hourOrder(h.hour)))
  const last = Math.max(...hours.map((h) => hourOrder(h.hour)))
  const out: PosSalesHour[] = []
  for (let slot = first; slot <= last; slot++) {
    const hour = slot % 24
    out.push(byHour.get(hour) ?? { hour, turnoverCents: 0, salesCount: 0 })
  }
  return out
}

/** The busiest hour by number of tickets, null without any. Ties go to the earlier hour of the service day. */
export function peakHour(hours: PosSalesHour[]): PosSalesHour | null {
  let best: PosSalesHour | null = null
  for (const h of hours) {
    if (h.salesCount <= 0) continue
    if (
      best === null ||
      h.salesCount > best.salesCount ||
      (h.salesCount === best.salesCount && hourOrder(h.hour) < hourOrder(best.hour))
    )
      best = h
  }
  return best
}

/** Bar length in percent of the largest value (negative values draw as 0). */
export function barWidth(value: number, values: number[]): number {
  const top = Math.max(0, ...values)
  if (top <= 0 || value <= 0) return 0
  return Math.max(2, Math.round((value * 100) / top))
}

/** The i18n key of a ticket channel, a payment method or a platform; unknown values fall back to "other". */
export const channelKey = (channel: string): string =>
  ['table', 'takeaway', 'delivery', 'online'].includes(channel)
    ? `stats.channels.${channel}`
    : 'stats.channels.other'

export const paymentKey = (method: string): string =>
  ['cash', 'card', 'meal_voucher', 'app', 'online'].includes(method)
    ? `stats.payments.${method}`
    : 'stats.payments.other'

export const platformKey = (source: string): string =>
  ['takeaway_com', 'deliveroo', 'uber_eats', 'webshop'].includes(source)
    ? `stats.platforms.${source}`
    : 'stats.platforms.other'

export const originKey = (origin: string): string =>
  origin === 'online' || origin === 'offline' ? `stats.origins.${origin}` : 'stats.origins.other'

/** A quantity sold: whole numbers as such, fractions with up to two decimals. */
export function formatQuantity(quantity: number, locale = 'fr-BE'): string {
  return new Intl.NumberFormat(locale === 'zh' ? 'zh-CN' : locale === 'nl' ? 'nl-BE' : locale, {
    maximumFractionDigits: 2,
  }).format(quantity)
}
