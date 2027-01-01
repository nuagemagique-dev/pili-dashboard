// The "new order" screen: what was ordered, the time left, accept with a duration, refuse with a reason.
import type * as VueI18NModule from 'vue-i18n'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { makeAddress, makeOrder } from '../fixtures/dashboard'
import { bodyButton, bodySelector, bodyText } from '../helpers/dom'
import { settle } from '../helpers/settle'

vi.mock('vue-i18n', async (importOriginal) => {
  const { fakeI18n } = await import('../helpers/i18n')
  return { ...(await importOriginal<typeof VueI18NModule>()), useI18n: fakeI18n }
})
const Overlay = (await import('~/components/NewOrderOverlay.vue')).default

const NOW = new Date('2026-10-04T12:03:00.000Z')
let mounted: { unmount: () => void } | undefined
const mount = async (order: Parameters<typeof makeOrder>[0] = {}) => {
  const wrapper = await mountSuspended(Overlay, { props: { order: makeOrder(order) } })
  mounted = wrapper
  await settle()
  return wrapper
}
const press = async (text: string) => {
  bodyButton(text)!.click()
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
})
afterEach(() => {
  mounted?.unmount()
  vi.useRealTimers()
})

describe('NewOrderOverlay', () => {
  it('shows the time left and what the kitchen needs to decide', async () => {
    await mount({
      type: 'DELIVERY',
      isOnlinePayment: true,
      displayAddress: 'Rue Saint-Gilles 12, 4000 Liège',
      address: makeAddress(),
      orderNote: 'No sesame',
    })
    const text = bodyText()
    for (const part of [
      '7:00',
      'Ada Lovelace',
      'Rue Saint-Gilles 12',
      '1,5',
      'No sesame',
      'orders.paymentMethod.online',
    ])
      expect(text).toContain(part)
  })

  it('counts from the payment of an online order, not from its checkout', async () => {
    await mount({
      isOnlinePayment: true,
      payment: { status: 'paid', paidAt: '2026-10-04T12:02:00.000Z' },
    })
    expect(bodyText()).toContain('9:00')
  })

  it('accepts with the duration picked, the default of the type otherwise', async () => {
    const wrapper = await mount()
    await press('orders.overlay.accept')
    ;[...document.querySelectorAll<HTMLElement>('[role="radio"]')]
      .find((radio) => radio.textContent.trim() === '50')!
      .click()
    await settle()
    await press('orders.overlay.accept')
    expect(wrapper.emitted('accept')).toEqual([[30], [50]])
  })

  it('has no durations for a pre-order: it is ready when the customer asked', async () => {
    await mount({ preferredReadyTime: '2026-10-04T17:30:00.000Z' })
    expect(bodyText()).toContain('19:30')
    expect(bodySelector('[role="radio"]')).toBeNull()
  })

  it('refuses only with a reason after 3 seconds, and says that a paid order is refunded', async () => {
    const wrapper = await mount({ isOnlinePayment: true })
    await press('orders.overlay.reject')
    expect(bodyText()).toContain('orders.refundNotice')
    // Held back until the customer app that knows them is in the stores (OFFERED_REASONS).
    expect(bodyText()).not.toMatch(/delay_too_long|customer_request/u)
    expect(bodyText()).toContain('orders.cancelReason.duplicate')
    expect(bodyButton('orders.overlay.reject (3)')!.disabled).toBe(true)
    await press('orders.cancelReason.out_of_stock')
    expect(bodyButton('orders.overlay.reject (3)')!.disabled).toBe(true)
    vi.setSystemTime(NOW.getTime() + 3000)
    await vi.waitFor(() => {
      expect(bodyButton('orders.overlay.reject')!.disabled).toBe(false)
    }, 3000)
    await press('orders.overlay.reject')
    expect(wrapper.emitted('reject')).toEqual([['OUT_OF_STOCK']])
  })

  it('goes back from the reasons, and opens the details', async () => {
    const wrapper = await mount()
    await press('orders.overlay.reject')
    await press('orders.back')
    await press('orders.orderDetails')
    expect(wrapper.emitted('details')).toHaveLength(1)
  })
})
