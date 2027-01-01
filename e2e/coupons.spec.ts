import { expect, test } from './support/test'
import { fillCouponForm } from './support/coupons'
import { message } from './support/messages'

/* The coupons page on a desktop: the table and the create dialog. */

test.describe('coupons (desktop)', () => {
  test.beforeEach(async ({ authenticatedPage: page }) => {
    await page.goto('/fr/coupons')
    await expect(page.getByRole('cell', { name: 'WELCOME10' })).toBeVisible()
  })

  test('a new percentage coupon is created and listed', async ({
    authenticatedPage: page,
    mock,
  }) => {
    await page.getByRole('button', { name: message('coupons.add') }).click()
    const dialog = page.getByRole('dialog')
    await expect(
      dialog.getByRole('heading', { name: message('coupons.createTitle') }),
    ).toBeVisible()
    await fillCouponForm(dialog, { code: 'sakura5', value: '5' })
    await dialog.getByRole('button', { name: message('common.create') }).click()

    await expect(dialog).toHaveCount(0)
    await expect(page.getByRole('cell', { name: 'SAKURA5' })).toBeVisible()
    const [call] = await mock.operations('createCoupon')
    expect(call?.args).toMatchObject({
      input: {
        code: 'SAKURA5',
        discountType: 'PERCENTAGE',
        discountValue: 5,
        isActive: true,
        appOnly: false,
      },
    })
    expect((await mock.state()).coupons.map((coupon) => coupon.code)).toContain('SAKURA5')
  })

  test('a coupon without a value is not sent', async ({ authenticatedPage: page, mock }) => {
    await page.getByRole('button', { name: message('coupons.add') }).click()
    const dialog = page.getByRole('dialog')
    await fillCouponForm(dialog, { code: 'EMPTY', value: '' })
    await dialog.getByRole('button', { name: message('common.create') }).click()

    await expect(dialog).toBeVisible()
    expect(await mock.operations('createCoupon')).toHaveLength(0)
  })

  test('a refused coupon keeps the dialog open and reports the failure', async ({
    authenticatedPage: page,
    mock,
  }) => {
    await mock.failOperation('createCoupon', { code: 'INTERNAL' })
    await page.getByRole('button', { name: message('coupons.add') }).click()
    const dialog = page.getByRole('dialog')
    await fillCouponForm(dialog, { code: 'BROKEN', value: '5' })
    await dialog.getByRole('button', { name: message('common.create') }).click()

    await expect(
      page.getByText(message('coupons.errors.saveFailed'), { exact: true }),
    ).toBeVisible()
    await expect(dialog).toBeVisible()
    await expect(page.getByRole('cell', { name: 'BROKEN' })).toHaveCount(0)
  })

  test('on a short screen the form scrolls and its buttons stay in view', async ({
    authenticatedPage: page,
    mock,
  }) => {
    await page.setViewportSize({ width: 1280, height: 600 })
    await page.getByRole('cell', { name: 'WELCOME10' }).click()
    const dialog = page.getByRole('dialog')
    const save = dialog.getByRole('button', { name: message('common.save') })
    await expect(save).toBeInViewport({ ratio: 1 })

    // The wheel, not scrollIntoView: a script can scroll what a person cannot.
    const lastField = dialog.locator('input[type="datetime-local"]').last()
    await expect(lastField).not.toBeInViewport()
    await dialog.getByText(message('coupons.type'), { exact: true }).hover()
    await page.mouse.wheel(0, 2000)
    await expect(lastField).toBeInViewport({ ratio: 1 })

    await save.click()
    await expect(dialog).toHaveCount(0)
    expect(await mock.operations('updateCoupon')).toHaveLength(1)
  })

  test('a coupon is deleted after a confirmation', async ({ authenticatedPage: page, mock }) => {
    await page.setViewportSize({ width: 1280, height: 600 })
    await page.getByRole('cell', { name: 'WELCOME10' }).click()
    await page.getByTestId('coupon-delete').click()
    const confirm = page.getByRole('dialog').filter({ hasText: message('coupons.deleteAsk') })
    await expect(confirm).toContainText('WELCOME10')
    expect(await mock.operations('deleteCoupon')).toHaveLength(0)

    await mock.failOperation('deleteCoupon', { code: 'INTERNAL' })
    await confirm.getByTestId('coupon-delete-confirm').click()
    await expect(
      page.getByText(message('coupons.errors.deleteFailed'), { exact: true }),
    ).toBeVisible()
    await expect(confirm).toBeVisible()

    await mock.failOperation('deleteCoupon', null)
    await confirm.getByTestId('coupon-delete-confirm').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(page.getByRole('cell', { name: 'WELCOME10' })).toHaveCount(0)
    expect((await mock.state()).coupons.map((coupon) => coupon.code)).not.toContain('WELCOME10')
  })

  test('the status button shows the new status at once', async ({ authenticatedPage: page }) => {
    const row = page.getByRole('row').filter({ hasText: 'WELCOME10' })
    await row.getByRole('button', { name: message('coupons.active'), exact: true }).click()
    await expect(
      row.getByRole('button', { name: message('coupons.inactive'), exact: true }),
    ).toBeVisible()
  })
})
