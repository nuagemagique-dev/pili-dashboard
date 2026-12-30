import { tag } from '@/lib/i18n'

const made = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>()
const number = (options: Intl.NumberFormatOptions): Intl.NumberFormat => {
  const key = `n${tag()}${JSON.stringify(options)}`
  const format = made.get(key) ?? new Intl.NumberFormat(tag(), options)
  made.set(key, format)
  return format as Intl.NumberFormat
}
const date = (options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat => {
  const key = `d${tag()}${JSON.stringify(options)}`
  const format = made.get(key) ?? new Intl.DateTimeFormat(tag(), options)
  made.set(key, format)
  return format as Intl.DateTimeFormat
}

const minus = (text: string): string => text.replace('-', '−')

/** "27,50 €" */
export const cents = (value: number): string =>
  minus(number({ style: 'currency', currency: 'EUR' }).format(value / 100))
/** "28 €" */
export const euros = (value: number): string =>
  minus(
    number({ style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(
      Math.round(value / 100),
    ),
  )
/** "27,50", for a table whose head already says €. */
export const plain = (value: number): string =>
  minus(number({ minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value / 100))
/** An amount as the API writes it ("27.50"). */
export const price = (value: string | number | null | undefined): string =>
  cents(Math.round(Number(value ?? 0) * 100))
export const count = (value: number, digits = 0): string =>
  number({ maximumFractionDigits: digits }).format(value)
export const percent = (part: number, whole: number): string =>
  number({ style: 'percent', maximumFractionDigits: 0 }).format(whole === 0 ? 0 : part / whole)
/** "+12 %", with a sign, never a colour. */
export const change = (now: number, before: number): string =>
  minus(
    number({ style: 'percent', maximumFractionDigits: 0, signDisplay: 'exceptZero' }).format(
      before === 0 ? 0 : now / before - 1,
    ),
  )
export const arrow = (now: number, before: number): string => (now >= before ? '▲' : '▼')

const brussels = 'Europe/Brussels'
/** "14:20" on the restaurant's clock. */
export const clock = (at: string | number | Date): string =>
  date({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: brussels }).format(
    new Date(at),
  )
/** "jeu. 31 déc. 14:20", or the time alone today. */
export const moment = (at: string | number | Date, now = new Date()): string => {
  const dayOf = (d: Date): string => d.toLocaleDateString('en-CA', { timeZone: brussels })
  const when = new Date(at)
  if (dayOf(when) === dayOf(now)) return clock(when)
  const day = date({ weekday: 'short', day: 'numeric', month: 'short', timeZone: brussels })
  return `${day.format(when)} ${clock(when)}`
}
/** The parts below take a calendar day, "YYYY-MM-DD". */
const noon = (day: string): Date => new Date(`${day.slice(0, 10)}T12:00:00Z`)
export const dayLong = (day: string): string =>
  date({ weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(noon(day))
export const dayShort = (day: string): string =>
  date({ weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(noon(day))
export const dayMonth = (day: string): string =>
  date({ day: 'numeric', month: 'short', timeZone: 'UTC' }).format(noon(day))
export const dayFull = (day: string): string =>
  date({ day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(noon(day))
/** The name of a weekday, 1 Monday to 7 Sunday. */
export const weekday = (n: number, width: 'long' | 'short' = 'long'): string =>
  date({ weekday: width, timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 4 + n)))

/** "il y a 6 min" */
export const ago = (at: string | number, now = Date.now()): string => {
  const minutes = Math.round((new Date(at).getTime() - now) / 60_000)
  const relative = new Intl.RelativeTimeFormat(tag(), { numeric: 'auto', style: 'short' })
  if (minutes > -60) return relative.format(Math.min(0, minutes), 'minute')
  if (minutes > -48 * 60) return relative.format(Math.round(minutes / 60), 'hour')
  return relative.format(Math.round(minutes / 1440), 'day')
}
