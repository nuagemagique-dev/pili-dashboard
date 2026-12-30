import type { Address } from '~/types'
import { hasText } from '~/utils/guards'

/**
 * Formats an address object into a string.
 * @param address - The address object to format.
 * @returns A formatted address string, or an empty string if the address is null.
 */
export function formatAddress(address: Address | null): string {
  if (!address) return ''
  const { streetName, houseNumber, boxNumber, postcode, municipalityName } = address
  let formatted = `${streetName} ${houseNumber}`
  if (hasText(boxNumber)) {
    formatted += ` / ${boxNumber}`
  }
  formatted += `, ${postcode} – ${municipalityName}`
  return formatted
}

export function getStreetAndDistance(address: Address | null): string {
  if (!address) return ''
  const { streetName, houseNumber, distance } = address
  const km = distance / 1000
  const formattedKm = km.toLocaleString('fr-BE', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })
  return `${streetName} ${houseNumber} (${formattedKm} km)`
}

export const formatDate = (dateString: string, locale = 'fr-BE') =>
  new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : locale === 'nl' ? 'nl-BE' : locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(dateString))

/** Hours and minutes on the restaurant's clock (Brussels), whatever the clock of the device. */
export const formatTimeOnly = (dateString: string, locale = 'fr-BE') => {
  try {
    const date = new Date(dateString)

    // Validate date before formatting
    if (isNaN(date.getTime())) {
      if (import.meta.dev) console.error('Invalid date string:', dateString)
      return '--:--'
    }

    return new Intl.DateTimeFormat(locale === 'zh' ? 'zh-CN' : locale === 'nl' ? 'nl-BE' : locale, {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: 'Europe/Brussels',
    }).format(date)
  } catch (e) {
    if (import.meta.dev) console.error('Date formatting error:', e)
    return '--:--'
  }
}

/** Weekday and date on the restaurant's calendar: "jeu. 31/12". */
export const formatDayShort = (dateString: string, locale = 'fr-BE'): string =>
  new Intl.DateTimeFormat(
    { fr: 'fr-BE', nl: 'nl-BE', zh: 'zh-CN', en: 'en-GB' }[locale] ?? locale,
    { weekday: 'short', day: '2-digit', month: '2-digit', timeZone: 'Europe/Brussels' },
  ).format(new Date(dateString))

export const belPriceFormat = new Intl.NumberFormat('fr-BE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  style: 'currency',
  currency: 'EUR',
})

export const formatPrice = (price: number | string): string => belPriceFormat.format(Number(price))

/**
 * Pads a number to 2 digits.
 */
const pad2 = (n: number): string => n.toString().padStart(2, '0')

// The en-CA locale renders dates as YYYY-MM-DD, which is what we want for ISO date keys.
const brusselsDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Brussels',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/**
 * Returns the calendar date in Europe/Brussels as YYYY-MM-DD.
 * Independent of the runtime timezone: never rely on `toISOString().slice(0,10)`
 * for "today" because that yields the UTC date.
 */
export const brusselsDateISO = (date: Date = new Date()): string =>
  brusselsDateFormatter.format(date)

/**
 * Adds `days` to a YYYY-MM-DD date string using calendar arithmetic
 * (DST-safe, timezone-independent).
 */
export const shiftBrusselsDate = (iso: string, days: number): string => {
  const [y, m, d] = iso.split('-').map(Number)
  const t = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) + days * 86_400_000
  const out = new Date(t)
  return `${out.getUTCFullYear()}-${pad2(out.getUTCMonth() + 1)}-${pad2(out.getUTCDate())}`
}

// Renders the wall-clock components of an instant as seen in Europe/Brussels,
// used to derive the zone's UTC offset at that instant (DST-aware).
const brusselsPartsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Brussels',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

/** Europe/Brussels offset from UTC, in milliseconds, at the given instant. */
const brusselsOffsetMs = (date: Date): number => {
  // formatToParts returns every requested part, so each one is there.
  const map: Partial<Record<Intl.DateTimeFormatPartTypes, number>> = {}
  for (const p of brusselsPartsFormatter.formatToParts(date)) {
    if (p.type !== 'literal') map[p.type] = Number(p.value)
  }
  const part = (type: Intl.DateTimeFormatPartTypes): number => Number(map[type])
  const asUTC = Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  )
  return asUTC - date.getTime()
}

/**
 * Interprets a `<input type="datetime-local">` value ("YYYY-MM-DDTHH:mm") as a
 * Europe/Brussels wall-clock time and returns the corresponding UTC instant as
 * an ISO string. Independent of the browser's timezone: never use
 * `new Date(local).toISOString()`, which interprets the value in the runtime TZ.
 * Returns null for empty/invalid input.
 */
export const brusselsDateTimeLocalToISO = (local: string | null | undefined): string | null => {
  if (!hasText(local)) return null
  const parts = /^(?<y>\d{4})-(?<mo>\d{2})-(?<d>\d{2})T(?<h>\d{2}):(?<mi>\d{2})/u.exec(
    local,
  )?.groups
  if (parts === undefined) return null
  // Treat the wall-clock components as if they were UTC, then subtract the
  // Brussels offset at that instant to recover the true UTC instant.
  const asUTC = Date.UTC(
    Number(parts.y),
    Number(parts.mo) - 1,
    Number(parts.d),
    Number(parts.h),
    Number(parts.mi),
  )
  // The offset depends on the instant and the instant on the offset: read it at the wall-clock time taken as UTC, then
  // correct it with the offset at the instant that gives. One step alone is an hour off for the wall-clock times on the
  // CET side of a DST change (the offset is read after the change). A nonexistent time (the skipped hour of spring)
  // resolves one hour later, the repeated hour of autumn to its second occurrence.
  const guess = asUTC - brusselsOffsetMs(new Date(asUTC))
  return new Date(asUTC - brusselsOffsetMs(new Date(guess))).toISOString()
}

/**
 * Inverse of {@link brusselsDateTimeLocalToISO}: renders a UTC ISO instant as a
 * Europe/Brussels wall-clock "YYYY-MM-DDTHH:mm" string suitable for seeding a
 * `<input type="datetime-local">`, so an open→save round-trip doesn't shift the
 * time. Returns '' for empty/invalid input.
 */
export const isoToBrusselsDateTimeLocal = (iso: string | null | undefined): string => {
  if (!hasText(iso)) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const map: Record<string, string> = {}
  for (const p of brusselsPartsFormatter.formatToParts(date)) {
    if (p.type !== 'literal') map[p.type] = p.value
  }
  return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}`
}
