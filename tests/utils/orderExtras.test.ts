// What goes in the bag: chopsticks, wasabi, ginger, sauce, as the shop and the mobile app send them.
import { describe, expect, it } from 'vite-plus/test'
import type { Order } from '~/types'
import { orderExtraRows } from '~/utils/orderExtras'
import { fakeT } from '../helpers/i18n'

const rows = (orderExtra: unknown) =>
  Object.fromEntries(
    orderExtraRows({ orderExtra } as Pick<Order, 'orderExtra'>, fakeT).map((row) => [
      row.label.replace('orders.extras.', ''),
      row.value.replace('orders.extras.', ''),
    ]),
  )

describe('orderExtraRows', () => {
  it('shows nothing when the customer was not asked', () => {
    expect(rows(null)).toEqual({})
    expect(rows([])).toEqual({})
    expect(rows([{ name: null, options: null }])).toEqual({})
  })

  it('says yes or no for each, and which sauce', () => {
    expect(
      rows([
        { name: 'chopsticks', options: null },
        { name: 'sauce', options: ['sweet'] },
      ]),
    ).toEqual({ chopsticks: 'yes', wasabi: 'no', ginger: 'no', sauce: 'sauces.sweet' })
  })

  it.each([
    [[{ name: 'sauces', options: ['Sweet', 'salty'] }], 'both'],
    [[{ name: 'sauces', options: ['salty'] }], 'salty'],
    [[{ name: 'sauces', options: [] }], 'none'],
    [[{ name: 'sauce', options: ['none'] }], 'none'],
    [[{ name: 'sauce', options: ['ketchup'] }], 'none'],
    [[{ name: 'wasabi', options: [] }], 'none'],
  ])('%j: %s', (extras, sauce) => {
    expect(rows(extras).sauce).toBe(`sauces.${sauce}`)
  })

  it('still shows an extra it does not know', () => {
    expect(
      rows([
        { name: 'napkins', options: null },
        { name: 'cutlery', options: ['fork', 'knife'] },
      ]),
    ).toMatchObject({
      napkins: 'yes',
      cutlery: 'fork, knife',
    })
  })
})
