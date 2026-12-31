import type { Locator, Page } from '@playwright/test'
import { expect, test } from './support/test'
import { message } from './support/messages'

/* The orders board on a desktop: the kanban columns and the slideover that changes an order. */

const column = (page: Page, key: string): Locator => page.locator(`[data-column-key="${key}"]`)

const openCard = async (page: Page, key: string, customer: string): Promise<Locator> => {
  await column(page, key).getByText(customer).click()
  const slideover = page.getByRole('dialog')
  await expect(slideover.getByRole('heading', { name: customer })).toBeVisible()
  return slideover
}

const overlay = (page: Page): Locator => page.getByTestId('new-order-overlay')

test.describe('orders board (desktop)', () => {
  test.beforeEach(async ({ authenticatedPage: page }) => {
    await page.goto('/fr/orders')
    await expect(column(page, 'NEW').getByText('Alice Martin')).toBeVisible()
    // The two orders still to accept take over the screen in turn: looking at one puts it away.
    for (let waiting = 2; waiting > 0; waiting -= 1) {
      await overlay(page)
        .getByRole('button', { name: message('orders.orderDetails') })
        .click()
      await expect(overlay(page)).toHaveCount(0)
      await page.keyboard.press('Escape')
    }
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('every order is in the column of its status', async ({ authenticatedPage: page }) => {
    await expect(column(page, 'NEW').getByText('Bob Dupont')).toBeVisible()
    await expect(column(page, 'PREPARING').getByText('Chloe Lambert')).toBeVisible()
    await expect(column(page, 'AWAITING_PICK_UP').getByText('David Renard')).toBeVisible()
    await expect(
      column(page, 'OUT_FOR_DELIVERY').getByText(message('orders.noOrders')),
    ).toBeVisible()
    await expect(column(page, 'COMPLETED').getByText(message('orders.noOrders'))).toBeVisible()
  })

  test('an order that arrives while the board is open shows up in the new column', async ({
    authenticatedPage: page,
    mock,
  }) => {
    await mock.waitForSubscription('orderCreated')
    await mock.newOrder({
      id: 'order-live',
      status: 'PENDING',
      type: 'PICKUP',
      customer: 'Emma Live',
      minutesAgo: 0,
      lines: [{ product: 'prod-cola', quantity: 1 }],
    })
    await expect(column(page, 'NEW').getByText('Emma Live')).toBeVisible()
    await expect(overlay(page).getByText('Emma Live')).toBeVisible()
  })

  test('a paid delivery that fails: staff choose to refund the customer', async ({
    authenticatedPage: page,
    mock,
  }) => {
    await mock.waitForSubscription('orderCreated')
    await mock.newOrder({
      id: 'order-out',
      status: 'OUT_FOR_DELIVERY',
      type: 'DELIVERY',
      customer: 'Emma Live',
      minutesAgo: 30,
      online: true,
      paid: true,
      lines: [{ product: 'prod-cola', quantity: 1 }],
    })
    const slideover = await openCard(page, 'OUT_FOR_DELIVERY', 'Emma Live')
    await slideover.getByText(message('orders.otherActions')).click()
    await slideover.getByRole('button', { name: message('orders.status.failed') }).click()
    await slideover.getByRole('button', { name: message('common.save') }).click()

    await page.getByTestId('refund-confirm').click()
    await expect(page.getByTestId('refund-confirm')).toHaveCount(0)
    expect((await mock.operations('refundOrder')).map(({ args }) => args)).toEqual([
      { id: 'order-out' },
    ])
    await expect(page.getByTestId('order-refund')).toHaveCount(0)
  })

  test('a new order takes over the screen and is accepted with the time picked', async ({
    authenticatedPage: page,
    mock,
  }) => {
    await mock.waitForSubscription('orderCreated')
    await mock.newOrder({
      id: 'order-live',
      status: 'PENDING',
      type: 'PICKUP',
      customer: 'Emma Live',
      minutesAgo: 0,
      lines: [{ product: 'prod-cola', quantity: 1 }],
    })
    await overlay(page).getByRole('radio', { name: '50' }).click()
    const before = Date.now()
    await overlay(page)
      .getByRole('button', { name: message('orders.overlay.accept') })
      .click()

    await expect(overlay(page)).toHaveCount(0)
    await expect(column(page, 'PREPARING').getByText('Emma Live')).toBeVisible()
    // The card moves before the server answers.
    await expect.poll(async () => (await mock.operations('updateOrder')).length).toBe(1)
    const [call] = await mock.operations('updateOrder')
    expect(call?.args).toMatchObject({ id: 'order-live', input: { status: 'PREPARING' } })
    const { estimatedReadyTime } = call!.args.input as { estimatedReadyTime: string }
    const minutes = (Date.parse(estimatedReadyTime) - before) / 60_000
    expect(minutes).toBeGreaterThan(48.9)
    expect(minutes).toBeLessThan(50.5)
  })

  test('a card adds 5 minutes to the order, and the toast takes them back', async ({
    authenticatedPage: page,
    mock,
  }) => {
    await column(page, 'PREPARING').getByRole('button', { name: '+5 min' }).click()
    await page.getByRole('button', { name: message('common.undo'), exact: true }).click()

    await expect.poll(async () => (await mock.operations('updateOrder')).length).toBe(2)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('the slideover shows the items, the total and the payment of the order', async ({
    authenticatedPage: page,
  }) => {
    const slideover = await openCard(page, 'NEW', 'Bob Dupont')
    await expect(slideover.getByText('Sushi thon')).toBeVisible()
    await expect(slideover.getByText('Cola')).toBeVisible()
    // 2 x 5,00 + 2 x 2,50 + 2,50 delivery fee
    await expect(slideover.getByText('17,50')).toBeVisible()
    await expect(slideover.getByText(message('orders.paymentMethod.online'))).toBeVisible()
  })

  test('starting the preparation sends updateOrder and moves the order', async ({
    authenticatedPage: page,
    mock,
  }) => {
    const slideover = await openCard(page, 'NEW', 'Alice Martin')
    await slideover.getByRole('button', { name: message('orders.nextAction.preparing') }).click()

    await expect(column(page, 'PREPARING').getByText('Alice Martin')).toBeVisible()
    await expect(column(page, 'NEW').getByText('Alice Martin')).toHaveCount(0)
    const calls = await mock.operations('updateOrder')
    expect(calls).toHaveLength(1)
    expect(calls[0]?.args).toMatchObject({ id: 'order-pending', input: { status: 'PREPARING' } })
  })

  test('marking an order ready moves it to the pick-up column', async ({
    authenticatedPage: page,
    mock,
  }) => {
    const slideover = await openCard(page, 'PREPARING', 'Chloe Lambert')
    await slideover.getByRole('button', { name: message('orders.status.awaiting_pick_up') }).click()

    await expect(column(page, 'AWAITING_PICK_UP').getByText('Chloe Lambert')).toBeVisible()
    const calls = await mock.operations('updateOrder')
    expect(calls[0]?.args).toMatchObject({
      id: 'order-preparing',
      input: { status: 'AWAITING_PICK_UP' },
    })
  })

  test('completing a pick-up order moves it to the completed column', async ({
    authenticatedPage: page,
    mock,
  }) => {
    const slideover = await openCard(page, 'AWAITING_PICK_UP', 'David Renard')
    await slideover.getByRole('button', { name: message('orders.status.picked_up') }).click()

    await expect(column(page, 'COMPLETED').getByText('David Renard')).toBeVisible()
    const calls = await mock.operations('updateOrder')
    expect(calls[0]?.args).toMatchObject({ id: 'order-ready', input: { status: 'PICKED_UP' } })
  })

  test('cancelling asks for a confirmation and only then sends the cancellation', async ({
    authenticatedPage: page,
    mock,
  }) => {
    const slideover = await openCard(page, 'NEW', 'Alice Martin')
    await slideover.getByText(message('orders.otherActions')).click()
    await slideover.getByRole('button', { name: message('orders.status.cancelled') }).click()
    await slideover.getByRole('button', { name: message('common.save') }).click()

    // Nothing is sent before the confirmation, which unlocks after a short delay.
    expect(await mock.operations('updateOrder')).toHaveLength(0)
    const dialog = page.getByRole('dialog', { name: message('orders.confirmCancelTitle') })
    await expect(dialog).toBeVisible()
    const confirm = dialog.getByRole('button', { name: message('orders.confirm') })
    await page.getByRole('button', { name: message('orders.cancelReason.out_of_stock') }).click()
    await expect(confirm).toBeEnabled({ timeout: 10_000 })
    await confirm.click()

    await expect(column(page, 'COMPLETED').getByText('Alice Martin')).toBeVisible()
    const calls = await mock.operations('updateOrder')
    expect(calls).toHaveLength(1)
    expect(calls[0]?.args).toMatchObject({
      id: 'order-pending',
      input: { status: 'CANCELLED', cancellationReason: 'OUT_OF_STOCK' },
    })
  })

  test('a refused status change leaves the order where it was and says so', async ({
    authenticatedPage: page,
    mock,
  }) => {
    await mock.failOperation('updateOrder', { code: 'INVALID_STATUS_TRANSITION' })
    const slideover = await openCard(page, 'PREPARING', 'Chloe Lambert')
    await slideover.getByRole('button', { name: message('orders.status.awaiting_pick_up') }).click()

    await expect(
      page.getByText(message('orders.errors.updateFailed'), { exact: true }),
    ).toBeVisible()
    await expect(column(page, 'PREPARING').getByText('Chloe Lambert')).toBeVisible()
    await expect(column(page, 'AWAITING_PICK_UP').getByText('Chloe Lambert')).toHaveCount(0)
  })

  test('a cancellation the payment provider refuses is reported, the order is unchanged', async ({
    authenticatedPage: page,
    mock,
  }) => {
    await mock.failOperation('updateOrder', { code: 'PAYMENT_SETTLEMENT_FAILED' })
    const slideover = await openCard(page, 'NEW', 'Bob Dupont')
    await slideover.getByText(message('orders.otherActions')).click()
    await slideover.getByRole('button', { name: message('orders.status.cancelled') }).click()
    await slideover.getByRole('button', { name: message('common.save') }).click()
    const confirm = page
      .getByRole('dialog', { name: message('orders.confirmCancelTitle') })
      .getByRole('button', { name: message('orders.confirm') })
    await page.getByRole('button', { name: message('orders.cancelReason.out_of_stock') }).click()
    await expect(confirm).toBeEnabled({ timeout: 10_000 })
    await confirm.click()

    await expect(
      page.getByText(message('orders.errors.paymentSettlementFailed'), { exact: true }),
    ).toBeVisible()
    expect(
      (await mock.state()).orders.find((order) => order.id === 'order-pending-delivery')?.status,
    ).toBe('PENDING')
  })

  test('a cash order can be marked as paid', async ({ authenticatedPage: page, mock }) => {
    const slideover = await openCard(page, 'NEW', 'Alice Martin')
    await slideover.getByRole('button', { name: message('orders.payment.markAsPaid') }).click()

    await expect(
      slideover.getByRole('button', { name: message('orders.payment.markAsPaid') }),
    ).toHaveCount(0)
    const calls = await mock.operations('updatePaymentStatus')
    expect(calls[0]?.args).toEqual({ orderId: 'order-pending', status: 'paid' })
  })

  test('an order opened by its address on a wide screen opens in the slideover', async ({
    authenticatedPage: page,
  }) => {
    await page.goto('/fr/orders/order-ready')
    await expect(page).toHaveURL(/\/fr\/orders$/u)
    await expect(
      page.getByRole('dialog').getByRole('heading', { name: 'David Renard' }),
    ).toBeVisible()
  })
})

test.describe('orders board (tablet)', () => {
  test.use({ viewport: { width: 1024, height: 700 }, hasTouch: true })

  /** A real finger: Playwright's own touchscreen only taps. */
  const finger = async (page: Page) => {
    const session = await page.context().newCDPSession(page)
    const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
      session.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
      })
    return {
      down: (x: number, y: number) => send('touchStart', x, y),
      slide: async (from: [number, number], to: [number, number]) => {
        for (let step = 1; step <= 10; step += 1) {
          const at = (axis: 0 | 1) => from[axis] + ((to[axis] - from[axis]) * step) / 10
          await send('touchMove', at(0), at(1))
        }
      },
      up: () => send('touchEnd'),
    }
  }
  const centre = async (target: Locator): Promise<[number, number]> => {
    const box = (await target.boundingBox())!
    return [box.x + box.width / 2, box.y + Math.min(box.height / 2, 100)]
  }

  test.beforeEach(async ({ authenticatedPage: page }) => {
    await page.goto('/fr/orders')
    for (let waiting = 2; waiting > 0; waiting -= 1) {
      await overlay(page)
        .getByRole('button', { name: message('orders.orderDetails') })
        .click()
      await expect(overlay(page)).toHaveCount(0)
      await page.keyboard.press('Escape')
    }
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })

  test('a tap opens the order', async ({ authenticatedPage: page }) => {
    await column(page, 'PREPARING').getByText('Chloe Lambert').tap()
    await expect(page.getByRole('dialog').getByText('Chloe Lambert')).toBeVisible()
  })

  test('a swipe that starts on an order scrolls the board to the last column', async ({
    authenticatedPage: page,
    mock,
  }) => {
    const last = column(page, 'COMPLETED')
    await expect(last).not.toBeInViewport({ ratio: 0.9 })
    const touch = await finger(page)
    for (let swipe = 0; swipe < 3; swipe += 1) {
      const start = await centre(column(page, 'AWAITING_PICK_UP').getByText('David Renard'))
      await touch.down(...start)
      await touch.slide(start, [start[0] - 300, start[1]])
      await touch.up()
    }
    await expect(last).toBeInViewport({ ratio: 0.9 })
    expect(await mock.operations('updateOrder')).toHaveLength(0)
  })

  test('a long press lifts the order, and the next column takes it', async ({
    authenticatedPage: page,
    mock,
  }) => {
    const card = column(page, 'PREPARING').getByText('Chloe Lambert')
    const from = await centre(card)
    const to = await centre(column(page, 'AWAITING_PICK_UP'))
    const touch = await finger(page)
    await touch.down(...from)
    await expect(page.locator('.kanban-drag-source')).toBeVisible()
    await touch.slide(from, to)
    await touch.up()
    await expect(column(page, 'AWAITING_PICK_UP').getByText('Chloe Lambert')).toBeVisible()
    // The board moves the card before the server answered.
    await expect.poll(async () => (await mock.operations('updateOrder')).length).toBe(1)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  })
})
