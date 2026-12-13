import { describe, expect, it } from 'vite-plus/test'
import {
  barWidth,
  channelKey,
  formatQuantity,
  hourSeries,
  originKey,
  paymentKey,
  peakHour,
  percentOf,
  periodRange,
  platformKey,
} from '~/utils/posStats'

describe('periodRange', () => {
  it('ends yesterday: a day arrives after its Z', () => {
    expect(periodRange('yesterday', '2026-12-13')).toEqual({ from: '2026-12-12', to: '2026-12-12' })
    expect(periodRange('last7', '2026-12-13')).toEqual({ from: '2026-12-06', to: '2026-12-12' })
    expect(periodRange('last30', '2026-12-13')).toEqual({ from: '2026-11-13', to: '2026-12-12' })
  })

  it('takes whole months', () => {
    expect(periodRange('thisMonth', '2026-12-13')).toEqual({ from: '2026-12-01', to: '2026-12-12' })
    expect(periodRange('lastMonth', '2026-12-13')).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(periodRange('lastMonth', '2026-01-05')).toEqual({ from: '2025-12-01', to: '2025-12-31' })
    expect(periodRange('lastMonth', '2028-03-01')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
  })

  it('keeps this month valid on the 1st', () => {
    expect(periodRange('thisMonth', '2026-12-01')).toEqual({ from: '2026-12-01', to: '2026-12-01' })
  })
})

describe('the chart helpers', () => {
  it('fills the empty hours between the first and the last', () => {
    expect(hourSeries([])).toEqual([])
    expect(
      hourSeries([
        { hour: 14, turnoverCents: 500, salesCount: 1 },
        { hour: 11, turnoverCents: 900, salesCount: 2 },
      ]).map((h) => [h.hour, h.salesCount]),
    ).toEqual([
      [11, 2],
      [12, 0],
      [13, 0],
      [14, 1],
    ])
  })

  it('finds the peak hour by tickets, the earlier on a tie', () => {
    expect(peakHour([])).toBeNull()
    expect(peakHour([{ hour: 3, turnoverCents: -100, salesCount: 0 }])).toBeNull()
    expect(
      peakHour([
        { hour: 12, turnoverCents: 100, salesCount: 4 },
        { hour: 19, turnoverCents: 900, salesCount: 4 },
        { hour: 20, turnoverCents: 900, salesCount: 2 },
      ])?.hour,
    ).toBe(12)
  })

  it('sizes bars from the largest positive value', () => {
    expect(barWidth(50, [50, 100])).toBe(50)
    expect(barWidth(100, [50, 100])).toBe(100)
    expect(barWidth(1, [1, 1000])).toBe(2)
    expect(barWidth(-5, [10])).toBe(0)
    expect(barWidth(0, [0, 0])).toBe(0)
  })

  it('computes whole percentages', () => {
    expect(percentOf(1, 3)).toBe(33)
    expect(percentOf(2, 3)).toBe(67)
    expect(percentOf(5, 0)).toBe(0)
  })

  it('formats quantities', () => {
    expect(formatQuantity(4)).toBe('4')
    expect(formatQuantity(0.5, 'en')).toBe('0.5')
  })

  it('names unknown values "other"', () => {
    expect(channelKey('table')).toBe('stats.channels.table')
    expect(channelKey('drive')).toBe('stats.channels.other')
    expect(paymentKey('meal_voucher')).toBe('stats.payments.meal_voucher')
    expect(paymentKey('crypto')).toBe('stats.payments.other')
    expect(platformKey('uber_eats')).toBe('stats.platforms.uber_eats')
    expect(platformKey('just_eat')).toBe('stats.platforms.other')
    expect(originKey('online')).toBe('stats.origins.online')
    expect(originKey('?')).toBe('stats.origins.other')
  })
})

describe('a service that runs past midnight', () => {
  it('puts the hours after midnight at the end of the chart', () => {
    expect(
      hourSeries([
        { hour: 0, turnoverCents: 500, salesCount: 1 },
        { hour: 22, turnoverCents: 900, salesCount: 2 },
      ]).map((h) => h.hour),
    ).toEqual([22, 23, 0])
  })

  it('counts 23:00 as earlier than 00:00 on a tie', () => {
    expect(
      peakHour([
        { hour: 0, turnoverCents: 100, salesCount: 3 },
        { hour: 23, turnoverCents: 100, salesCount: 3 },
      ])?.hour,
    ).toBe(23)
  })
})
