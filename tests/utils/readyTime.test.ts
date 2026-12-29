// The ready times staff can pick (the same as on the handheld) and the countdown of a new order.
import { describe, expect, it } from 'vite-plus/test'
import {
  acceptCountdown,
  acceptancePresets,
  acceptanceTime,
  atClock,
  defaultAcceptance,
} from '~/utils/readyTime'
import { makeOrder } from '../fixtures/dashboard'

const NOW = new Date('2026-10-04T12:00:00.000Z')

describe('acceptance times', () => {
  it('offers the durations of the handheld', () => {
    expect(acceptancePresets('PICKUP')).toEqual([20, 30, 40, 50, 60])
    expect(acceptancePresets('DELIVERY')).toEqual([30, 40, 50, 60, 70, 80, 90])
    for (const type of ['PICKUP', 'DELIVERY'] as const)
      expect(acceptancePresets(type)).toContain(defaultAcceptance(type))
  })

  it('keeps the time a customer asked for, else counts from now', () => {
    const asked = '2026-10-04T18:00:00.000Z'
    expect(acceptanceTime(makeOrder({ preferredReadyTime: asked }), 30, NOW)).toEqual(
      new Date(asked),
    )
    expect(acceptanceTime(makeOrder(), 30, NOW)).toEqual(new Date('2026-10-04T12:30:00.000Z'))
  })

  it('reads a time on the Brussels day of the reference', () => {
    expect(atClock('19:35', NOW)?.toISOString()).toBe('2026-10-04T17:35:00.000Z')
    // 23:00 UTC is already the 5th in Brussels.
    expect(atClock('01:15', new Date('2026-10-04T23:00:00.000Z'))?.toISOString()).toBe(
      '2026-10-04T23:15:00.000Z',
    )
    expect(atClock('soon', NOW)).toBeNull()
  })
})

describe('acceptCountdown', () => {
  it.each([
    [0, '10:00', 'neutral', false],
    [299, '5:01', 'neutral', false],
    [300, '5:00', 'warning', false],
    [480, '2:00', 'error', false],
    [541, '0:59', 'error', true],
    [542, '0:58', 'error', false],
    [5000, '0:00', 'error', false],
  ])('%i seconds after the order: %s', (seconds, text, tone, dimmed) => {
    const now = new Date(NOW.getTime() + seconds * 1000)
    expect(acceptCountdown(NOW.toISOString(), now)).toEqual({ text, tone, dimmed })
  })
})
