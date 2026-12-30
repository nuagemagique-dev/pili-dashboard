import type { Product, ProductChoiceGroup, Translation } from '~/types'
import { gql } from '@/lib/gql'
import { lang, t } from '@/lib/i18n'
import { price as shown } from '@/lib/format'
import { useQuery, type Query } from '@/lib/query'
import { slug } from '@/lib/session'
import { untilTomorrow } from '@/lib/shop'
import { attempt, say } from '@/lib/toast'

export interface MenuProduct extends Product {
  active: boolean
  kind: string
  soldOutAt: string | null
  soldOutUntil: string | null
}
export interface MenuCategory {
  id: string
  name: string
  isVisible: boolean
  active: boolean
  translations: { language: string; name: string }[]
}

const LIST = `id code name price takeawayPrice isAvailable isVisible active kind soldOutAt soldOutUntil
  imageUpdatedAt category { id } translations { language name }`
const TEXTS = '{ locale name }'
const FULL = `${LIST} description pieceCount isHalal isVegetarian isSpicy isLunchOnly isDiscountable isFeatured
  vatEatIn vatTakeaway vatReviewNeeded onPos full: translations { language name description }
  choiceGroups { id productId minSelections maxSelections sortOrder name translations ${TEXTS}
    choices { id productId priceModifier sortOrder isAvailable name translations ${TEXTS} } }`

export interface Menu {
  products: MenuProduct[]
  productCategories: MenuCategory[]
}

/** Everything sold: fees of the POS and retired products left out. */
export const useMenu = (): Query<Menu> =>
  useQuery(
    () => `menu:${slug.value}:${lang.value}`,
    async () => {
      const menu = await gql<Menu>(/* GraphQL */ `query { products { ${LIST} }
        productCategories { id name isVisible active translations { language name } } }`)
      return {
        products: menu.products.filter((p) => p.active && p.kind === 'product'),
        productCategories: menu.productCategories.filter((c) => c.active),
      }
    },
    ['product'],
  )

export interface FullProduct extends Omit<MenuProduct, 'choiceGroups'> {
  full: Translation[]
  choiceGroups: ProductChoiceGroup[]
}
export const askProduct = async (id: string): Promise<FullProduct> =>
  (
    await gql<{ product: FullProduct }>(
      /* GraphQL */ `query ($id: ID!) { product(id: $id) { ${FULL} } }`,
      { id },
    )
  ).product

export const chineseName = (product: {
  name: string
  translations: { language: string; name: string }[]
}): string => {
  const zh = product.translations.find((x) => x.language === 'zh')?.name ?? ''
  return zh === product.name ? '' : zh
}

const flat = (text: string): string => text.normalize('NFD').replaceAll(/\p{M}/gu, '').toLowerCase()
/** Finds a product by its code or by its name in any language, accents aside. */
export const matches = (product: MenuProduct, search: string): boolean => {
  const wanted = flat(search.trim())
  if (wanted === '') return true
  if (flat(product.code ?? '').startsWith(wanted)) return true
  return [product.name, ...product.translations.map((x) => x.name)].some((n) =>
    flat(n).includes(wanted),
  )
}

export type SaleState = 'onSale' | 'soldOut' | 'hidden'
export const stateOf = (product: MenuProduct): SaleState =>
  product.isVisible ? (product.isAvailable ? 'onSale' : 'soldOut') : 'hidden'

export const updateProduct = (id: string, input: Record<string, unknown>): Promise<unknown> =>
  gql(
    /* GraphQL */ 'mutation ($id: ID!, $input: UpdateProductInput!) { updateProduct(id: $id, input: $input) { id } }',
    {
      id,
      input,
    },
  )

/** Puts a product back on sale; the message can undo it, with the end it had. */
export const putBack = async (product: MenuProduct, done: () => void): Promise<void> => {
  const again = async (): Promise<void> => {
    const until = product.soldOutUntil
    if (
      await attempt(() =>
        soldOut(product.id, until !== null && new Date(until) > new Date() ? until : null),
      )
    )
      done()
  }
  if (await attempt(() => updateProduct(product.id, { isAvailable: true }))) {
    done()
    say(t('menu.isBack', { name: product.name }), () => void again())
  }
}
export const soldOut = (id: string, until: string | null): Promise<unknown> =>
  gql(
    /* GraphQL */ 'mutation ($id: ID!, $until: DateTime) { setProductSoldOut(id: $id, until: $until) { id } }',
    {
      id,
      until,
    },
  )
export const stopSelling = async (
  product: MenuProduct,
  until: 'tomorrow' | 'open',
  done: () => void,
): Promise<boolean> => {
  const back = async (): Promise<void> => {
    if (await attempt(() => updateProduct(product.id, { isAvailable: true }))) done()
  }
  const ok = await attempt(() => soldOut(product.id, until === 'tomorrow' ? untilTomorrow() : null))
  if (ok) {
    done()
    say(t('menu.isSoldOut', { name: product.name }), () => void back())
  }
  return ok
}

export const changePrice = async (
  product: MenuProduct,
  next: string,
  done: () => void,
): Promise<boolean> => {
  const undo = async (): Promise<void> => {
    if (await attempt(() => updateProduct(product.id, { price: product.price }))) done()
  }
  const ok = await attempt(() => updateProduct(product.id, { price: next }))
  if (ok) {
    done()
    say(t('menu.priceSaved', { name: product.name, price: shown(next) }), () => void undo())
  }
  return ok
}

/** The VAT letters behind one plain question. */
export const VAT_KINDS = {
  dish: ['B', 'C'],
  soft: ['A', 'C'],
  alcohol: ['A', 'A'],
} as const
export type VatKind = keyof typeof VAT_KINDS | 'other'
export const vatKindOf = (eatIn?: string, takeaway?: string): VatKind =>
  (Object.keys(VAT_KINDS) as (keyof typeof VAT_KINDS)[]).find(
    (kind) => VAT_KINDS[kind][0] === eatIn && VAT_KINDS[kind][1] === takeaway,
  ) ?? 'other'
