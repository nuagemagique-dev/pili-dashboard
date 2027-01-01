import type { Page } from '@playwright/test'
import { expect, test } from './support/test'
import { message } from './support/messages'

/* The orders list and the order page on a phone (Pixel 5): the staff's main screen on the handheld. */

const tab = (page: Page, key: string) =>
  page.getByRole('radio', { name: new RegExp(message(`orders.tabs.${key}`), 'u') })

const card = (page: Page, customer: string) =>
  page.getByRole('button', { name: new RegExp(customer, 'u') })

const openOrders = async (page: Page) => {
  await page.goto('/fr/orders')
  // The two orders still to accept take over the screen in turn: looking at one puts it away.
  const overlay = page.getByTestId('new-order-overlay')
  for (let waiting = 2; waiting > 0; waiting -= 1) {
    await overlay.getByRole('button', { name: message('orders.orderDetails') }).click()
    await expect(page).toHaveURL(/\/fr\/orders\/order-pending/u)
    await page.goBack()
  }
}

test.describe('orders (phone)', () => {
  test.beforeEach(async ({ authenticatedPage: page }) => {
    await openOrders(page)
    await expect(card(page, 'Alice Martin')).toBeVisible()
  })

  test('the tabs split the orders by stage', async ({ authenticatedPage: page }) => {
    await expect(card(page, 'Bob Dupont')).toBeVisible()
    await expect(card(page, 'Chloe Lambert')).toBeHidden()

    await tab(page, 'kitchen').click()
    await expect(card(page, 'Chloe Lambert')).toBeVisible()
    await expect(card(page, 'Alice Martin')).toBeHidden()

    await tab(page, 'out').click()
    await expect(card(page, 'David Renard')).toBeVisible()
  })

  test('the one-tap button of a card advances the order', async ({
    authenticatedPage: page,
    mock,
  }) => {
    await page
      .getByRole('button', { name: new RegExp(message('orders.nextAction.preparing'), 'u') })
      .first()
      .click()

    await expect.poll(async () => (await mock.operations('updateOrder')).length).toBe(1)
    const [call] = await mock.operations('updateOrder')
    expect(call?.args).toMatchObject({ input: { status: 'PREPARING' } })
    await expect(page.getByText(message('orders.statusAdvanced'), { exact: true })).toBeVisible()
  })

  test('a double tap advances one order, not the next one that takes its place', async ({
    authenticatedPage: page,
    mock,
  }) => {
    const next = page.getByRole('button', {
      name: new RegExp(message('orders.nextAction.preparing'), 'u'),
    })
    await expect(next).toHaveCount(2)
    const box = (await next.first().boundingBox())!

    // The finger does not move, the list does: the second order is under it at the second tap.
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2)

    await expect(page.getByText(message('orders.statusAdvanced'), { exact: true })).toBeVisible()
    await expect(next).toHaveCount(1)
    expect(await mock.operations('updateOrder')).toHaveLength(1)
  })

  test('opening an order shows its page with items, total and the next steps', async ({
    authenticatedPage: page,
  }) => {
    await card(page, 'Bob Dupont').click()

    await expect(page).toHaveURL(/\/fr\/orders\/order-pending-delivery$/u)
    await expect(page.getByRole('heading', { name: 'Bob Dupont' })).toBeVisible()
    await expect(page.getByText('Sushi thon')).toBeVisible()
    await expect(page.getByText('Cola')).toBeVisible()
    await expect(page.getByText('17,50').first()).toBeVisible()
    await expect(
      page.getByRole('button', { name: message('orders.nextAction.preparing') }),
    ).toBeVisible()
  })

  test('the main action of the order page advances it and goes back to the list', async ({
    authenticatedPage: page,
    mock,
  }) => {
    await card(page, 'Alice Martin').click()
    await expect(page).toHaveURL(/\/fr\/orders\/order-pending$/u)
    await page.getByRole('button', { name: message('orders.nextAction.preparing') }).click()

    await expect(page).toHaveURL(/\/fr\/orders$/u)
    const [call] = await mock.operations('updateOrder')
    expect(call?.args).toMatchObject({ id: 'order-pending', input: { status: 'PREPARING' } })
    await tab(page, 'kitchen').click()
    await expect(card(page, 'Alice Martin')).toBeVisible()
  })

  test('a later estimate is saved without changing the status', async ({
    authenticatedPage: page,
    mock,
  }) => {
    await tab(page, 'kitchen').click()
    await card(page, 'Chloe Lambert').click()
    await expect(page).toHaveURL(/\/fr\/orders\/order-preparing$/u)

    await page.getByRole('button', { name: '+15 min' }).click()

    await expect(
      page.getByRole('button', { name: message('common.undo'), exact: true }),
    ).toBeVisible()
    await expect(page).toHaveURL(/\/fr\/orders\/order-preparing$/u)
    const [call] = await mock.operations('updateOrder')
    expect(call?.args).toMatchObject({ id: 'order-preparing' })
    const input = (call?.args.input ?? {}) as Record<string, unknown>
    expect(input.status).toBeUndefined()
    expect(typeof input.estimatedReadyTime).toBe('string')
  })

  test('cancelling needs the confirmation sheet', async ({ authenticatedPage: page, mock }) => {
    await card(page, 'Alice Martin').click()
    await page.getByRole('button', { name: message('orders.cancelOrder') }).click()

    expect(await mock.operations('updateOrder')).toHaveLength(0)
    const confirm = page.getByRole('button', { name: new RegExp(message('orders.confirm'), 'u') })
    await page.getByRole('button', { name: message('orders.cancelReason.out_of_stock') }).click()
    await expect(confirm).toBeEnabled({ timeout: 10_000 })
    await confirm.click()

    await expect(page).toHaveURL(/\/fr\/orders$/u)
    const [call] = await mock.operations('updateOrder')
    expect(call?.args).toMatchObject({
      id: 'order-pending',
      input: { status: 'CANCELLED', cancellationReason: 'OUT_OF_STOCK' },
    })
    await tab(page, 'done').click()
    await expect(card(page, 'Alice Martin')).toBeVisible()
  })

  test('a cash order is marked as paid from its page', async ({
    authenticatedPage: page,
    mock,
  }) => {
    await card(page, 'Alice Martin').click()
    await page.getByRole('button', { name: message('orders.markPaid') }).click()

    await expect(page.getByRole('button', { name: message('orders.markPaid') })).toHaveCount(0)
    const [call] = await mock.operations('updatePaymentStatus')
    expect(call?.args).toEqual({ orderId: 'order-pending', status: 'paid' })
  })

  test('an order that does not exist says so', async ({ authenticatedPage: page }) => {
    await page.goto('/fr/orders/unknown-order')
    await expect(page.getByText(message('orders.notFound'))).toBeVisible()
  })

  test('the page of an order can be reloaded on its own', async ({ authenticatedPage: page }) => {
    await page.goto('/fr/orders/order-ready')
    await expect(page.getByRole('heading', { name: 'David Renard' })).toBeVisible()
    await expect(
      page.getByRole('button', { name: message('orders.status.picked_up') }),
    ).toBeVisible()
  })

  test('deliveries stopped in the settings show in the orders, and come back from there', async ({
    authenticatedPage: page,
    mock,
  }) => {
    await page.goto('/fr/settings')
    const toggle = page.getByRole('switch', { name: message('settings.delivery.title') })
    await expect(toggle).toBeChecked()
    await toggle.click()
    await expect(toggle).not.toBeChecked()

    await openOrders(page)
    const banner = page.getByTestId('delivery-stopped')
    await expect(banner).toBeVisible()
    await banner.getByRole('button').click()
    await expect(banner).toBeHidden()

    const calls = await mock.operations('updateDeliveryEnabled')
    expect(calls.map((call) => call.args)).toEqual([{ enabled: false }, { enabled: true }])
  })
})
