import { brusselsDateISO, shiftBrusselsDate } from '~/utils/utils'
import { gql } from '@/lib/gql'

export type Evidence = 'CHANGED' | 'STABLE' | 'TOO_FEW'
export interface OnlineDay {
  day: string
  salesCents: number
  orders: number
  usualCents: number | null
  usualOrders: number | null
}
export interface OnlineHour {
  weekday: number
  hour: number
  orders: number
}
export interface Share {
  key: string
  salesCents: number
  orders: number
}
export interface Sales {
  from: string
  to: string
  firstDay: string | null
  salesCents: number
  orders: number
  usual: {
    salesCents: number
    orders: number
    comparedCents: number
    comparedOrders: number
    evidence: Evidence
  } | null
  byDay: OnlineDay[]
  byHour: OnlineHour[]
  openDays: number[]
  byType: Share[]
  byChannel: Share[]
}
export interface Today {
  salesCents: number
  orders: number
  usualCents: number | null
  usualOrders: number | null
  evidence: Evidence
  ahead: number
}
export interface SoldProduct {
  productId: string
  code: string | null
  name: string
  nameZh: string | null
  category: string
  quantity: number
  salesCents: number
  previousQuantity: number
  evidence: Evidence
}
export interface MenuNumbers {
  products: SoldProduct[]
  options: { choiceId: string; name: string; product: string; quantity: number }[]
  unsold: { productId: string; code: string | null; name: string; nameZh: string | null }[]
}
export interface ServiceNumbers {
  lost: { reason: string; orders: number; cents: number }[]
  acceptMinutes: number | null
  readyMinutes: number | null
  readyMinutesHigh: number | null
  late: number
  measured: number
  postcodes: { postcode: string; orders: number; salesCents: number }[]
}
export interface CustomerNumbers {
  newCustomers: number
  newCents: number
  regulars: number
  regularsCents: number
  cameBack: number
  firstTimers: number
  slipping: number
}
export interface Accounting {
  vat: { rate: string; taxableCents: number; vatCents: number; totalCents: number }[]
  payments: Share[]
  pickupDiscountCents: number
  couponDiscountCents: number
  deliveryFeeCents: number
  transactionFeeCents: number
  refundedCents: number
  coupons: { code: string; orders: number; discountCents: number; newCustomers: number }[]
}

export interface Period {
  from: string
  to: string
}

const ask =
  <T>(query: string) =>
  async ({ from, to }: Period): Promise<T> =>
    (await gql<{ answer: T }>(query, { from, to })).answer

export const askSales = ask<Sales>(/* GraphQL */ `
  query ($from: String!, $to: String!) {
    answer: onlineSales(from: $from, to: $to) {
      from
      to
      firstDay
      salesCents
      orders
      openDays
      usual {
        salesCents
        orders
        comparedCents
        comparedOrders
        evidence
      }
      byDay {
        day
        salesCents
        orders
        usualCents
        usualOrders
      }
      byHour {
        weekday
        hour
        orders
      }
      byType {
        key
        salesCents
        orders
      }
      byChannel {
        key
        salesCents
        orders
      }
    }
  }
`)
export const askMenu = ask<MenuNumbers>(/* GraphQL */ `
  query ($from: String!, $to: String!) {
    answer: onlineMenu(from: $from, to: $to) {
      products {
        productId
        code
        name
        nameZh
        category
        quantity
        salesCents
        previousQuantity
        evidence
      }
      options {
        choiceId
        name
        product
        quantity
      }
      unsold {
        productId
        code
        name
        nameZh
      }
    }
  }
`)
export const askService = ask<ServiceNumbers>(/* GraphQL */ `
  query ($from: String!, $to: String!) {
    answer: onlineService(from: $from, to: $to) {
      lost {
        reason
        orders
        cents
      }
      acceptMinutes
      readyMinutes
      readyMinutesHigh
      late
      measured
      postcodes {
        postcode
        orders
        salesCents
      }
    }
  }
`)
export const askCustomers = ask<CustomerNumbers>(/* GraphQL */ `
  query ($from: String!, $to: String!) {
    answer: onlineCustomers(from: $from, to: $to) {
      newCustomers
      newCents
      regulars
      regularsCents
      cameBack
      firstTimers
      slipping
    }
  }
`)
export const askAccounting = ask<Accounting>(/* GraphQL */ `
  query ($from: String!, $to: String!) {
    answer: onlineAccounting(from: $from, to: $to) {
      vat {
        rate
        taxableCents
        vatCents
        totalCents
      }
      payments {
        key
        salesCents
        orders
      }
      pickupDiscountCents
      couponDiscountCents
      deliveryFeeCents
      transactionFeeCents
      refundedCents
      coupons {
        code
        orders
        discountCents
        newCustomers
      }
    }
  }
`)
export const askToday = async (): Promise<Today> =>
  (
    await gql<{ onlineToday: Today }>(
      /* GraphQL */ 'query { onlineToday { salesCents orders usualCents usualOrders evidence ahead } }',
    )
  ).onlineToday

export const PERIODS = ['yesterday', 'week', 'month4', 'month', 'lastMonth', 'dates'] as const
export type PeriodName = (typeof PERIODS)[number]

const HOUR_MS = 3_600_000
/** The day it is for the figures: a day runs until 05:00. */
export const businessDay = (now = new Date()): string =>
  brusselsDateISO(new Date(now.getTime() - 5 * HOUR_MS))

/** The days of a named period. Those ending yesterday hold only days that are over. */
export const periodOf = (name: PeriodName, today = businessDay()): Period => {
  const yesterday = shiftBrusselsDate(today, -1)
  const firstOfMonth = `${today.slice(0, 7)}-01`
  switch (name) {
    case 'yesterday':
      return { from: yesterday, to: yesterday }
    case 'week':
      return { from: shiftBrusselsDate(today, -7), to: yesterday }
    case 'month':
      return { from: firstOfMonth, to: today }
    case 'lastMonth': {
      const last = shiftBrusselsDate(firstOfMonth, -1)
      return { from: `${last.slice(0, 7)}-01`, to: last }
    }
    default:
      return { from: shiftBrusselsDate(today, -28), to: yesterday }
  }
}

/** A CSV a Belgian spreadsheet opens as it is: semicolons, decimal commas, UTF-8 mark. */
export const csv = (rows: (string | number | null)[][]): string => {
  const cell = (value: string | number | null): string => {
    if (typeof value === 'number') return String(value).replace('.', ',')
    const text = value ?? ''
    // A text starting like a formula would run in a spreadsheet.
    const safe = /^[=+\-@\t\r]/u.test(text) ? `'${text}` : text
    return /[";\n\r]/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe
  }
  return `\uFEFF${rows.map((row) => row.map(cell).join(';')).join('\r\n')}\r\n`
}

export const saveFile = (name: string, content: string): void => {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}
