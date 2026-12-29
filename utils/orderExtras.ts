import type { Order } from '~/types'
import type { Translate } from '~/utils/translate'
import { hasText } from '~/utils/guards'

export interface ExtraRow {
  label: string
  value: string
  /** Something to put in the bag (or a sauce that was chosen): shown in bold. */
  wanted: boolean
}

const SAUCES = ['sweet', 'salty', 'both']

/** The sauce the customer picked: the `sauce` entry, or the `sauces` pair of an older order. */
const sauceOf = (extras: Map<string, string[]>): string => {
  const pair = (extras.get('sauces') ?? []).map((option) => option.toLowerCase())
  const picked =
    extras.get('sauce')?.[0]?.toLowerCase() ??
    (pair.includes('sweet') && pair.includes('salty') ? 'both' : pair[0])
  return picked !== undefined && SAUCES.includes(picked) ? picked : 'none'
}

const CONDIMENTS = ['wasabi', 'ginger', 'sauce', 'sauces']

/**
 * What goes in the bag with the order, as on the handheld (OrderExtras.kt: change both together). An order only holds
 * what the customer ticked:
 *  - every shop asks about chopsticks, so that line is always there, "no" included;
 *  - wasabi, ginger and sauce belong together: one of them says the customer was asked about all three. Without any,
 *    nothing goes in the bag, and nothing is said about them (the shop may not offer them);
 *  - cutlery and anything else show when they were ticked.
 */
export const orderExtraRows = (order: Pick<Order, 'orderExtra'>, t: Translate): ExtraRow[] => {
  const extras = new Map(
    (order.orderExtra ?? []).flatMap(({ name, options }) =>
      hasText(name) ? [[name, options ?? []] as [string, string[]]] : [],
    ),
  )
  const askedCondiments = CONDIMENTS.some((name) => extras.has(name))
  const sauce = sauceOf(extras)
  const yesOrNo = askedCondiments ? ['chopsticks', 'wasabi', 'ginger'] : ['chopsticks']
  return [
    ...yesOrNo.map((name) => ({
      label: t(`orders.extras.${name}`),
      value: t(extras.has(name) ? 'orders.extras.yes' : 'orders.extras.no'),
      wanted: extras.has(name),
    })),
    ...(askedCondiments
      ? [
          {
            label: t('orders.extras.sauce'),
            value: t(`orders.extras.sauces.${sauce}`),
            wanted: sauce !== 'none',
          },
        ]
      : []),
    ...[...extras]
      .filter(([name]) => !['chopsticks', ...CONDIMENTS].includes(name))
      .map(([name, options]) => ({
        label: name === 'cutlery' ? t('orders.extras.cutlery') : name,
        value: options.length ? options.join(', ') : t('orders.extras.yes'),
        wanted: true,
      })),
  ]
}
