import { shiftBrusselsDate } from '~/utils/utils'

/** A date customers may order for before the day itself, from `daysInAdvance` days before it. */
export interface AdvanceOrderDate {
  /** "YYYY-MM-DD" */
  date: string
  daysInAdvance: number
  note: string | null
}

/** The API's limit. */
export const MAX_ADVANCE_DAYS = 60

export const isValidAdvanceDays = (days: unknown): days is number =>
  typeof days === 'number' && Number.isInteger(days) && days >= 1 && days <= MAX_ADVANCE_DAYS

/** The day ordering opens: 31 December, 3 days in advance, opens on the 28th. */
export const advanceOpeningDate = (date: string, daysInAdvance: number): string =>
  shiftBrusselsDate(date, -daysInAdvance)
