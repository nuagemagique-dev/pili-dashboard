// pages/orders.vue: the board still renders what the extracted order logic computes (columns, mobile cards, late banner,
// payment chips). The logic itself is tested in tests/utils/orders.test.ts; this proves the page is wired to it.
// Run: `vp test run tests/pages/orders.nuxt.test.ts`.
import type * as VueI18NModule from 'vue-i18n'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { createPinia, setActivePinia } from 'pinia'
import { clearNuxtState } from '#imports'
import { makeOrder, makeOrderItem } from '../fixtures/dashboard'
import { makeOrderInfo, makeStatus } from '../fixtures/hubrise'
import { bodyButton, bodySelector, bodyText } from '../helpers/dom'
import { hubriseApi } from '../helpers/hubriseApi'
import { settle } from '../helpers/settle'

const gql = vi.hoisted(() => ({
  orders: [] as unknown[],
  queries: [] as string[],
  subscriptions: [] as string[],
  mobile: false,
  reconnect: () => {},
}))
const gqlFetch = vi.hoisted(() => vi.fn())

mockNuxtImport('useNuxtApp', async (original) => {
  const { withGqlFetch } = await import('../helpers/gqlFetch')
  return () => withGqlFetch(original(), gqlFetch)
})
mockNuxtImport('useGqlQuery', () => (query: string) => {
  gql.queries.push(query)
  return Promise.resolve({
    data: ref({ orders: gql.orders }),
    pending: ref(false),
  })
})
mockNuxtImport('useGqlSubscription', () => (query: string) => {
  gql.subscriptions.push(query)
  return { data: ref<unknown>(null) }
})
mockNuxtImport('onGqlReconnect', () => (listener: () => void) => {
  gql.reconnect = listener
})
mockNuxtImport('useOrderingStatus', () => () => ({
  enabled: ref(true),
  updating: ref(false),
  setEnabled: vi.fn(),
}))
mockNuxtImport('useIsMobile', () => () => ref(gql.mobile))
vi.mock('vue-i18n', async (importOriginal) => {
  const { fakeI18n } = await import('../helpers/i18n')
  return { ...(await importOriginal<typeof VueI18NModule>()), useI18n: fakeI18n }
})

const NOW = new Date('2026-10-04T12:00:00.000Z')
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000).toISOString()

const api = hubriseApi(gqlFetch)

beforeEach(() => {
  setActivePinia(createPinia())
  gqlFetch.mockReset()
  api.install()
  api.clear()
  clearNuxtState('pili-hubrise-status')
  gql.queries.length = 0
  gql.subscriptions.length = 0
  gql.mobile = false
  document.body.innerHTML = ''
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  gql.orders = [
    makeOrder({
      id: 'o-new',
      status: 'PENDING',
      displayCustomerName: 'Fresh Customer',
      createdAt: ago(3),
      items: [makeOrderItem({ totalPrice: '12.50' })],
      totalPrice: '12.50',
    }),
    makeOrder({
      id: 'o-late',
      status: 'PREPARING',
      displayCustomerName: 'Late Customer',
      createdAt: ago(200),
    }),
    makeOrder({
      id: 'o-ready',
      status: 'AWAITING_PICK_UP',
      displayCustomerName: 'Ready Customer',
      createdAt: ago(30),
    }),
  ]
})

afterEach(() => {
  vi.useRealTimers()
})

describe('after a cut in the live connection', () => {
  const missed = () =>
    makeOrder({ id: 'o-missed', status: 'PENDING', displayCustomerName: 'Missed Customer' })
  const mountPage = async () => {
    const Page = (await import('~/pages/orders.vue')).default
    const wrapper = await mountSuspended(Page)
    await settle()
    expect(wrapper.text()).not.toContain('Missed Customer')
    gqlFetch.mockReset()
    gqlFetch.mockResolvedValue({ orders: [missed(), ...gql.orders] })
    return wrapper
  }

  it('shows the order that was missed once the connection is back', async () => {
    const wrapper = await mountPage()
    gql.reconnect()
    await settle()
    expect(wrapper.text()).toContain('Missed Customer')
    expect(wrapper.text()).toContain('Fresh Customer')
  })

  it('loads the list again when the tab returns to the front', async () => {
    const wrapper = await mountPage()
    document.dispatchEvent(new Event('visibilitychange'))
    await settle()
    expect(wrapper.text()).toContain('Missed Customer')
  })

  it('loads the list again at midnight, for the orders whose day has come', async () => {
    vi.useFakeTimers({
      toFake: ['Date', 'setInterval', 'clearInterval'],
      now: new Date('2026-12-30T22:59:50Z'),
    })
    const wrapper = await mountPage()
    vi.advanceTimersByTime(30_000)
    await settle()
    expect(wrapper.text()).toContain('Missed Customer')
  })

  it('keeps the board when the reload fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const wrapper = await mountPage()
    gqlFetch.mockRejectedValue(new Error('down'))
    gql.reconnect()
    await settle()
    expect(warn).toHaveBeenCalled()
    expect(wrapper.text()).toContain('Fresh Customer')
    warn.mockRestore()
  })
})

describe('orders page', () => {
  it('puts every order in its kanban column and counts the late ones', async () => {
    const Page = (await import('~/pages/orders.vue')).default
    const wrapper = await mountSuspended(Page)
    await settle()

    const column = (key: string) => wrapper.get(`[data-column-key="${key}"]`).text()
    expect(column('NEW')).toContain('Fresh Customer')
    expect(column('NEW')).toContain('12,50')
    expect(column('PREPARING')).toContain('Late Customer')
    expect(column('AWAITING_PICK_UP')).toContain('Ready Customer')
    expect(column('OUT_FOR_DELIVERY')).not.toContain('Customer')
    // The 200-minute-old active order raises the stale banner, with the count of late orders.
    const banners = wrapper.findAll('div.bg-warning.text-inverted, button.bg-warning.text-inverted')
    expect(banners.length).toBeGreaterThan(0)
    expect(banners[0]!.find('.font-mono').text()).toBe('1')
  })

  it('shows no stale banner when no active order has waited for more than 2 hours', async () => {
    gql.orders = [makeOrder({ id: 'o-1', status: 'PENDING', createdAt: ago(119) })]
    const Page = (await import('~/pages/orders.vue')).default
    const wrapper = await mountSuspended(Page)
    await settle()
    expect(
      wrapper.findAll('div.bg-warning.text-inverted, button.bg-warning.text-inverted'),
    ).toHaveLength(0)
  })

  it('shows the elapsed time of a card and the cash "to collect" chip', async () => {
    const Page = (await import('~/pages/orders.vue')).default
    const wrapper = await mountSuspended(Page)
    await settle()

    const fresh = wrapper.get('[data-column-key="NEW"]').text()
    expect(fresh).toContain('orders.timeSince.minutes')
    expect(fresh).toContain('orders.toCollect')
  })
})

describe('orders page: the order tracking of the handheld', () => {
  let mounted: { unmount: () => void } | undefined
  afterEach(() => mounted?.unmount())
  const mountBoard = async () => {
    const wrapper = await mountSuspended((await import('~/pages/orders.vue')).default)
    mounted = wrapper
    await settle()
    return wrapper
  }
  const overlay = () => bodySelector('[data-testid="new-order-overlay"]')
  const press = async (text: string) => {
    bodyButton(text)!.click()
    await settle()
  }
  const inputs = () =>
    gqlFetch.mock.calls.flatMap(([, options]) => options?.variables?.input ?? []) as unknown[]
  const echo = () => {
    gqlFetch.mockImplementation((_query, options) =>
      Promise.resolve({
        updateOrder: { id: options?.variables?.id, ...options?.variables?.input },
      }),
    )
  }

  it('a waiting order takes over the screen, and accepting it sends the time picked', async () => {
    await mountBoard()
    expect(overlay()!.textContent).toContain('Fresh Customer')
    echo()
    await press('orders.overlay.accept')
    expect(inputs()).toEqual([
      { status: 'PREPARING', estimatedReadyTime: '2026-10-04T12:30:00.000Z' },
    ])
    expect(overlay()).toBeNull()
  })

  it('refusing it cancels it with the reason', async () => {
    // Another order than the one accepted above: the board remembers who was answered.
    gql.orders = [makeOrder({ id: 'o-refused', status: 'PENDING' })]
    await mountBoard()
    echo()
    await press('orders.overlay.reject')
    await press('orders.cancelReason.out_of_stock')
    vi.setSystemTime(Date.now() + 3000)
    await vi.waitFor(() => {
      expect(bodyButton('orders.overlay.reject')!.disabled).toBe(false)
    }, 3000)
    await press('orders.overlay.reject')
    expect(inputs()).toEqual([{ status: 'CANCELLED', cancellationReason: 'OUT_OF_STOCK' }])
  })

  it('its details open the order; the next new order waits until they are closed', async () => {
    gql.orders = [
      makeOrder({ id: 'o-1', displayCustomerName: 'First Customer', createdAt: ago(5) }),
      makeOrder({ id: 'o-2', displayCustomerName: 'Second Customer', createdAt: ago(1) }),
    ]
    const wrapper = await mountBoard()
    expect(overlay()!.textContent).toContain('First Customer')
    expect(wrapper.findAll('[data-testid="unseen-dot"]')).toHaveLength(2)
    await press('orders.orderDetails')
    expect(overlay()).toBeNull()
    expect(bodyText()).toContain('orders.preferredTime')
    expect(wrapper.findAll('[data-testid="unseen-dot"]')).toHaveLength(1)
  })

  it('the buttons of a kanban card add 5 minutes or move the order on, without opening it', async () => {
    gql.orders = [
      makeOrder({
        id: 'o-1',
        type: 'DELIVERY',
        status: 'PREPARING',
        estimatedReadyTime: '2026-10-04T12:20:00.000Z',
        orderNote: 'No sesame',
      }),
    ]
    const wrapper = await mountBoard()
    const card = wrapper.get('[data-column-key="PREPARING"]')
    expect(card.find('[aria-label="orders.customerNote"]').exists()).toBe(true)
    echo()
    const click = async (text: string) => {
      await card
        .findAll('button')
        .find((b) => b.text().includes(text))!
        .trigger('click')
      await settle()
    }
    await click('+5')
    await click('orders.nextAction.')
    expect(inputs()).toEqual([
      { estimatedReadyTime: '2026-10-04T12:25:00.000Z' },
      { status: 'OUT_FOR_DELIVERY' },
    ])
    expect(bodyText()).not.toContain('orders.preferredTime')
  })
})

describe('orders page: HubRise', () => {
  const available = () => {
    api.answer('HubriseStatus', { hubriseStatus: makeStatus() })
  }
  const ordersQuery = () => gql.queries.find((q) => q.includes('orders {')) ?? ''

  const mountBoard = async () => {
    const Page = (await import('~/pages/orders.vue')).default
    const wrapper = await mountSuspended(Page)
    await settle()
    return wrapper
  }

  it('asks for nothing about HubRise where the server has none, or an older one', async () => {
    await mountBoard() // no answer set for HubriseStatus: the read fails
    expect(ordersQuery()).toContain('orders {')
    expect(ordersQuery()).not.toMatch(/hubrise/iu)
    clearNuxtState('pili-hubrise-status')
    gql.queries.length = 0
    api.answer('HubriseStatus', { hubriseStatus: makeStatus({ available: false }) })
    await mountBoard()
    expect(ordersQuery()).not.toMatch(/hubrise/iu)
  })

  it('asks for the HubRise state in the list and the live subscriptions when HubRise is there', async () => {
    available()
    await mountBoard()
    expect(ordersQuery()).toMatch(/hubrise \{[\s\S]*needsAttention/u)
    const ofOrders = gql.subscriptions.filter((s) => !s.includes('restaurantConfigUpdated'))
    expect(ofOrders).toHaveLength(2)
    for (const subscription of ofOrders) expect(subscription).toContain('hubrise {')
  })

  it('badges the cards with the push state and the reason staff must look; none for an order that never got there', async () => {
    available()
    gql.orders = [
      makeOrder({
        id: 'o-sent',
        status: 'PENDING',
        displayCustomerName: 'Sent Customer',
        hubrise: makeOrderInfo({ pushState: 'sent' }),
      } as never),
      makeOrder({
        id: 'o-stuck',
        status: 'PREPARING',
        displayCustomerName: 'Stuck Customer',
        hubrise: makeOrderInfo({ pushState: 'parked', needsAttention: 'NOT_ACCEPTED' }),
      } as never),
      makeOrder({
        id: 'o-none',
        status: 'AWAITING_PICK_UP',
        displayCustomerName: 'Plain Customer',
      }),
    ]
    const wrapper = await mountBoard()
    const column = (key: string) => wrapper.get(`[data-column-key="${key}"]`)
    expect(column('NEW').text()).toContain('orders.hubrise.push.sent')
    expect(column('PREPARING').text()).toContain('orders.hubrise.push.parked')
    expect(column('PREPARING').text()).toContain('orders.hubrise.needsAttention')
    expect(column('AWAITING_PICK_UP').find('[data-testid="kanban-hubrise"]').exists()).toBe(false)
  })

  it('badges the cards of the phone list too', async () => {
    available()
    gql.mobile = true
    gql.orders = [
      makeOrder({
        id: 'o-1',
        status: 'PENDING',
        hubrise: makeOrderInfo({ pushState: 'pending' }),
      } as never),
    ]
    const wrapper = await mountBoard()
    expect(wrapper.find('[data-hubrise-badge="push"]').text()).toBe('orders.hubrise.push.pending')
  })

  it('turns the next step button of a phone card off while the order is on its way', async () => {
    gql.mobile = true
    gql.orders = [makeOrder({ id: 'o-1', status: 'PENDING' })]
    const wrapper = await mountBoard()
    let answer: (value: unknown) => void = () => {}
    gqlFetch.mockReset()
    gqlFetch.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve
      }),
    )
    const nextStep = () =>
      wrapper.findAll('button').find((b) => b.text().startsWith('orders.nextAction.'))

    const button = nextStep()!.element as HTMLButtonElement
    button.click()
    button.click()
    await settle()
    expect(gqlFetch).toHaveBeenCalledOnce()

    // The order moved to the tab of its new status.
    await wrapper.findAll('[role="radio"]')[1]!.trigger('click')
    expect(nextStep()!.attributes('disabled')).toBeDefined()
    answer({ updateOrder: { id: 'o-1', status: 'PREPARING' } })
    await settle()
    expect(nextStep()!.attributes('disabled')).toBeUndefined()
  })

  describe('the order details', () => {
    const open = async (hubrise: unknown, status = 'PREPARING') => {
      available()
      gql.orders = [
        makeOrder({
          id: 'o-1',
          status,
          displayCustomerName: 'Detail Customer',
          hubrise,
        } as never),
      ]
      const wrapper = await mountBoard()
      await wrapper
        .get('[data-column-key] .cursor-pointer, [data-column-key] [role="button"]')
        .trigger('click')
      await settle()
      return wrapper
    }

    it('shows nothing for an order that never reached HubRise', async () => {
      await open(null)
      expect(bodyText()).toContain('Detail Customer')
      expect(bodySelector('[data-testid="order-hubrise"]')).toBeNull()
    })

    it('shows the HubRise ids, status and total', async () => {
      await open(
        makeOrderInfo({ hubriseOrderId: 'HR-42', remoteStatus: 'accepted', remoteTotal: '12.50' }),
      )
      const details = bodySelector('[data-testid="order-hubrise-details"]')!.textContent
      expect(details).toContain('HR-42')
      expect(details).toContain('accepted')
      expect(details).toContain('12,50')
    })

    it('explains the attention code of the order', async () => {
      await open(makeOrderInfo({ needsAttention: 'TOTAL_MISMATCH' }))
      const card = bodySelector('[data-testid="order-hubrise-attention"]')!
      expect(card.getAttribute('data-attention')).toBe('TOTAL_MISMATCH')
      expect(card.textContent).toContain('orders.hubrise.attention.totalMismatch.title')
      expect(bodySelector('[data-testid="order-hubrise-cancelled-paid"]')).toBeNull()
    })

    it('asks staff to cancel a paid order cancelled at the EPOS, through the usual cancel confirmation', async () => {
      await open(makeOrderInfo({ needsAttention: 'REMOTE_CANCELLED_PAID' }))
      const banner = bodySelector('[data-testid="order-hubrise-cancelled-paid"]')!
      expect(banner.textContent).toContain('orders.hubrise.attention.remoteCancelledPaid.title')
      expect(bodySelector('[data-testid="order-hubrise-attention"]')).toBeNull()
      expect(bodyText()).not.toContain('orders.confirmCancelTitle')
      bodyButton('orders.hubrise.cancelAndRefund')!.click()
      await settle()
      expect(bodyText()).toContain('orders.confirmCancelTitle')
    })

    it('explains the paid cancel only as a card once the order is cancelled here too', async () => {
      await open(makeOrderInfo({ needsAttention: 'REMOTE_CANCELLED_PAID' }), 'CANCELLED')
      expect(bodySelector('[data-testid="order-hubrise-cancelled-paid"]')).toBeNull()
      expect(
        bodySelector('[data-testid="order-hubrise-attention"]')!.getAttribute('data-attention'),
      ).toBe('REMOTE_CANCELLED_PAID')
    })
  })
})
