// pages/stats.vue: the POS sales statistics. Run: `vp test run tests/pages/stats.nuxt.test.ts`.
import type * as VueI18NModule from 'vue-i18n'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { periodRange, type PosSalesStats } from '~/utils/posStats'
import { hubriseApi } from '../helpers/hubriseApi'
import { settle } from '../helpers/settle'

const gqlFetch = vi.hoisted(() => vi.fn())

mockNuxtImport('useNuxtApp', async (original) => {
  const { withGqlFetch } = await import('../helpers/gqlFetch')
  return () => withGqlFetch(original(), gqlFetch)
})
mockNuxtImport('useIsMobile', () => () => ref(false))
vi.mock('vue-i18n', async (importOriginal) => {
  const { fakeI18n } = await import('../helpers/i18n')
  return { ...(await importOriginal<typeof VueI18NModule>()), useI18n: fakeI18n }
})

// Compiled once at load: the first mount would otherwise eat the test timeout.
const Page = (await import('~/pages/stats.vue')).default

const api = hubriseApi(gqlFetch)

const day = (over: Partial<PosSalesStats> = {}): PosSalesStats => ({
  from: '2026-10-08',
  to: '2026-10-08',
  days: 1,
  lastBookingDate: '2026-10-08',
  turnoverCents: 7200,
  vatCents: 583,
  salesCount: 4,
  refundCount: 1,
  refundCents: -1248,
  averageTicketCents: 1800,
  untimedTickets: 0,
  byDay: [
    {
      bookingDate: '2026-10-08',
      turnoverCents: 7200,
      salesCount: 4,
      onlineCents: 4500,
      offlineCents: 2700,
    },
  ],
  byChannel: [
    { channel: 'delivery', origin: 'online', turnoverCents: 3000, salesCount: 1 },
    { channel: 'table', origin: 'offline', turnoverCents: 2700, salesCount: 1 },
  ],
  byOrigin: [
    { origin: 'offline', turnoverCents: 2700, salesCount: 2 },
    { origin: 'online', turnoverCents: 4500, salesCount: 2 },
  ],
  byHour: [
    { hour: 13, turnoverCents: 2700, salesCount: 1 },
    { hour: 21, turnoverCents: 4500, salesCount: 2 },
  ],
  topProducts: [
    {
      productCode: 'A2',
      productName: 'Maki saumon',
      department: 'Makis',
      quantity: 4,
      turnoverCents: 5700,
    },
  ],
  byPayment: [{ method: 'app', amountCents: 3000 }],
  platforms: [{ source: 'deliveroo', orderCount: 1, amountCents: 3000 }],
  ...over,
})

// The page opens on yesterday and shows only the answer for the range it asked.
const mountStats = async (stats: PosSalesStats) => {
  api.answer('PosSalesStats', { posSalesStats: { ...stats, ...periodRange('yesterday') } })
  const wrapper = await mountSuspended(Page)
  await settle()
  await settle()
  return wrapper
}

beforeEach(() => {
  vi.resetAllMocks()
  api.install()
  api.clear()
})

describe('the statistics page', () => {
  it('asks for yesterday first', async () => {
    await mountStats(day())
    const [call] = api.calls('PosSalesStats')
    expect(call?.from).toBe(call?.to)
    expect(call?.topLimit).toBe(10)
  })

  it('shows the turnover, the online and offline split, the peak hour and the best seller', async () => {
    const text = (await mountStats(day())).text()
    expect(text).toContain('72,00')
    expect(text).toContain('stats.origins.online')
    expect(text).toContain('stats.origins.offline')
    expect(text).toContain('63 %')
    expect(text).toContain('38 %')
    expect(text).toContain('stats.peak')
    expect(text).toContain('Maki saumon')
    expect(text).toContain('stats.platforms.deliveroo')
    expect(text).not.toContain('stats.empty.title')
  })

  it('never draws a bar in the colour of the card it lies on', async () => {
    const wrapper = await mountStats(day())
    // --ui-bg-muted and --ui-bg-elevated (the card) are the same colour.
    expect(wrapper.findAll('.bg-muted')).toHaveLength(0)
    expect(wrapper.findAll('.bg-info')).toHaveLength(2)
    expect(wrapper.findAll('[role="listitem"] .bg-brume-700')).toHaveLength(8)
  })

  it('says when nothing was received', async () => {
    const text = (
      await mountStats(day({ days: 0, lastBookingDate: null, byDay: [], byChannel: [] }))
    ).text()
    expect(text).toContain('stats.empty.title')
    expect(text).toContain('stats.empty.never')
    expect(text).not.toContain('stats.sections.origin')
  })

  it('asks again when the period changes', async () => {
    const wrapper = await mountStats(day())
    const last30 = wrapper
      .findAll('button[role="radio"]')
      .find((b) => b.text() === 'stats.periods.last30')
    expect(last30).toBeDefined()
    await last30?.trigger('click')
    await settle()
    const calls = api.calls('PosSalesStats')
    expect(calls.length).toBeGreaterThan(1)
    expect(calls.at(-1)?.from).not.toBe(calls.at(-1)?.to)
    // The answer still in hand is yesterday's: it must not show under the new dates.
    expect(wrapper.text()).not.toContain('Maki saumon')
  })
})
