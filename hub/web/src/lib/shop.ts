import { brusselsDateISO, brusselsDateTimeLocalToISO, shiftBrusselsDate } from '~/utils/utils'
import type { AdvanceOrderDate } from '~/utils/advanceDates'
import type { OpeningHoursMap, ScheduleOverride } from '~/utils/settings'
import { gql } from '@/lib/gql'
import { useQuery, type Query } from '@/lib/query'
import { slug } from '@/lib/session'

export interface Config {
  orderingEnabled: boolean
  orderingPausedUntil: string | null
  isOrderingCurrentlyOpen: boolean
  nextOpeningAt: string | null
  preparationMinutes: number
  openingHours: OpeningHoursMap
  orderingHours: OpeningHoursMap | null
}

const CONFIG = `orderingEnabled orderingPausedUntil isOrderingCurrentlyOpen nextOpeningAt
  preparationMinutes openingHours orderingHours`

export const useConfig = (): Query<Config> =>
  useQuery(
    () => `config:${slug.value}`,
    async () =>
      (
        await gql<{ restaurantConfig: Config }>(
          /* GraphQL */ `query { restaurantConfig { ${CONFIG} } }`,
        )
      ).restaurantConfig,
    ['config'],
  )

export interface Deliveries {
  /** The restaurant's switch. */
  deliveryEnabled: boolean
  /** False for a takeaway-only restaurant: it has nothing to switch. */
  deliveryOffered: boolean
}
/** Asked apart: a restaurant whose API does not know it yet would refuse the whole of useConfig. */
export const useDeliveries = (): Query<Deliveries> =>
  useQuery(
    () => `deliveries:${slug.value}`,
    async () =>
      (
        await gql<{ restaurantConfig: Deliveries }>(
          /* GraphQL */ 'query { restaurantConfig { deliveryEnabled deliveryOffered } }',
        )
      ).restaurantConfig,
    ['config'],
  )
/** Stops or starts the deliveries alone; pickup goes on. */
export const setDeliveries = (enabled: boolean): Promise<unknown> =>
  gql(
    /* GraphQL */ 'mutation ($on: Boolean!) { updateDeliveryEnabled(enabled: $on) { deliveryEnabled } }',
    { on: enabled },
  )

export const pauseOrdering = (until: string | null): Promise<unknown> =>
  gql(
    /* GraphQL */ 'mutation ($until: DateTime) { pauseOrdering(until: $until) { orderingEnabled } }',
    { until },
  )
export const resumeOrdering = (): Promise<unknown> =>
  gql(/* GraphQL */ 'mutation { updateOrderingEnabled(enabled: true) { orderingEnabled } }')
export const setPreparation = (minutes: number): Promise<unknown> =>
  gql(
    /* GraphQL */ 'mutation ($m: Int!) { updatePreparationMinutes(minutes: $m) { preparationMinutes } }',
    {
      m: minutes,
    },
  )
export const saveHours = (which: 'Opening' | 'Ordering', hours: unknown): Promise<unknown> =>
  gql(
    which === 'Opening'
      ? /* GraphQL */ 'mutation ($h: OpeningHoursInput!) { updateOpeningHours(hours: $h) { updatedAt } }'
      : /* GraphQL */ 'mutation ($h: OpeningHoursInput!) { updateOrderingHours(hours: $h) { updatedAt } }',
    { h: hours },
  )

/** The end of the day for "until tomorrow": the next 05:00 in Brussels, when a new day starts. */
export const untilTomorrow = (now = new Date()): string => {
  const today = brusselsDateISO(now)
  const next = brusselsDateTimeLocalToISO(`${today}T05:00`) ?? ''
  return new Date(next) > now
    ? next
    : (brusselsDateTimeLocalToISO(`${shiftBrusselsDate(today, 1)}T05:00`) ?? next)
}

export interface SpecialDays {
  scheduleOverrides: ScheduleOverride[]
  advanceOrderDates: AdvanceOrderDate[]
}
export const useSpecialDays = (): Query<SpecialDays> =>
  useQuery(
    () => `days:${slug.value}`,
    () => {
      const today = brusselsDateISO()
      return gql<SpecialDays>(
        /* GraphQL */ `
          query ($from: DateTime!, $to: DateTime!) {
            scheduleOverrides(from: $from, to: $to) {
              date
              closed
              note
              updatedAt
              schedule {
                open
                close
                dinnerOpen
                dinnerClose
              }
            }
            advanceOrderDates {
              date
              daysInAdvance
              note
            }
          }
        `,
        { from: `${today}T00:00:00Z`, to: `${shiftBrusselsDate(today, 400)}T00:00:00Z` },
      )
    },
    ['config'],
  )
export const saveOverride = (input: unknown): Promise<unknown> =>
  gql(
    /* GraphQL */ 'mutation ($input: ScheduleOverrideInput!) { upsertScheduleOverride(input: $input) { date } }',
    {
      input,
    },
  )
export const deleteOverride = (date: string): Promise<unknown> =>
  gql(/* GraphQL */ 'mutation ($date: DateTime!) { deleteScheduleOverride(date: $date) }', { date })
export const saveAdvanceDate = (input: AdvanceOrderDate): Promise<unknown> =>
  gql(
    /* GraphQL */ 'mutation ($input: AdvanceOrderDateInput!) { upsertAdvanceOrderDate(input: $input) { date } }',
    {
      input,
    },
  )
export const deleteAdvanceDate = (date: string): Promise<unknown> =>
  gql(/* GraphQL */ 'mutation ($date: String!) { deleteAdvanceOrderDate(date: $date) }', { date })
