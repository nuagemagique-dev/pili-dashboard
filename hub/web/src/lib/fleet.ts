import type { Restaurant } from '@/lib/session'

/** What one restaurant says of itself now. When it does not answer, `down`, with the last known figures. */
export interface Summary {
  at: number
  down: boolean
  ordering: boolean
  open: boolean
  nextOpeningAt: string | null
  orders: number
  sales: string
  waitingSince: string | null
  waiting: number
  terminalSeen: string | null
  lastZ: string | null
}
export interface FleetRow extends Restaurant {
  summary: Summary | null
}
export type Problem = 'down' | 'waiting' | 'paused'

/** An order is late to answer after this. */
const WAIT_MS = 5 * 60_000

export const problemsOf = ({ summary }: FleetRow, now: number): Problem[] => {
  if (summary === null) return []
  if (summary.down) return ['down']
  const problems: Problem[] = []
  if (summary.waitingSince !== null && now - new Date(summary.waitingSince).getTime() >= WAIT_MS)
    problems.push('waiting')
  if (!summary.ordering) problems.push('paused')
  return problems
}

export type FleetState = 'unknown' | 'down' | 'paused' | 'open' | 'closed'
export const stateOfRow = ({ summary }: FleetRow): FleetState => {
  if (summary === null) return 'unknown'
  if (summary.down) return 'down'
  if (!summary.ordering) return 'paused'
  return summary.open ? 'open' : 'closed'
}

export interface Person {
  id: string
  email: string
  name: string
  lang: string
  super: boolean
  totp: boolean
  restaurants: string[]
  lastSeenAt: number | null
}

export interface Entry {
  id: number
  at: number
  who: string
  action: string
  restaurant: string
  target: string
}
