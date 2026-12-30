// components/ProductDialog.vue: removing a choice or a choice group only stages it; nothing reaches the API before Save,
// so closing the dialog keeps the product as it was. On Save, a group left without choices is deleted instead of being
// saved: the shop prints every required group on the card and an empty one can never be satisfied (see
// utils/choiceGroups.ts). Run: `vp test run tests/components/ProductDialog.nuxt.test.ts`.
import type * as VueI18NModule from 'vue-i18n'
import type { ProductChoice, ProductChoiceGroup } from '~/types'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { makeProduct } from '../fixtures/dashboard'
import { bodyButton, bodySelector, bodyText } from '../helpers/dom'
import { gqlFailure } from '../fixtures/hubrise'
import { settle } from '../helpers/settle'

const h = vi.hoisted(() => ({
  gqlFetch:
    vi.fn<(query: string, options: { variables: Record<string, unknown> }) => Promise<unknown>>(),
}))

mockNuxtImport(
  'useNuxtApp',
  (original) => () =>
    new Proxy(original(), {
      get(target, key, receiver) {
        if (key === '$gqlFetch') return h.gqlFetch
        return Reflect.get(target, key, receiver)
      },
    }),
)
mockNuxtImport('useIsMobile', () => () => ref(false))
vi.mock('vue-i18n', async (importOriginal) => {
  const { fakeI18n } = await import('../helpers/i18n')
  return {
    ...(await importOriginal<typeof VueI18NModule>()),
    useI18n: () => ({ ...fakeI18n(), availableLocales: ['fr', 'en'] }),
  }
})

interface DialogVm {
  removeChoice: (groupIdx: number, choiceIdx: number) => void
  removeChoiceGroup: (groupIdx: number) => void
  saveChanges: () => Promise<void>
  validationErrors: string[]
}

const choice = (id: string, groupId: string, name: string): ProductChoice => ({
  id,
  productId: 'p-1',
  choiceGroupId: groupId,
  priceModifier: '0',
  sortOrder: 0,
  name,
  translations: [{ locale: 'fr', name }],
})

const group = (id: string, name: string, choices: ProductChoice[]): ProductChoiceGroup => ({
  id,
  productId: 'p-1',
  minSelections: 1,
  maxSelections: 1,
  sortOrder: 0,
  name,
  translations: [{ locale: 'fr', name }],
  choices,
})

// A poke bowl: "Base" (riz vinaigré / salade mix) and "Sauce" (one choice).
const pokeBowl = () =>
  makeProduct({
    id: 'p-1',
    name: 'Saumon',
    vatCategory: 'food',
    translations: [{ language: 'fr', name: 'Saumon', description: null }],
    choiceGroups: [
      group('g-base', 'Base', [
        choice('c-rice', 'g-base', 'Riz vinaigré'),
        choice('c-salad', 'g-base', 'Salade mix'),
      ]),
      group('g-sauce', 'Sauce', [choice('c-soy', 'g-sauce', 'Soja sucrée')]),
    ],
  } as never)

const mountDialog = async () => {
  const Dialog = (await import('~/components/ProductDialog.vue')).default
  const wrapper = await mountSuspended(Dialog, { props: { product: pokeBowl(), mode: 'edit' } })
  await settle()
  return { wrapper, vm: wrapper.vm as unknown as DialogVm }
}

/** The mutations sent, as `name(variables)` pairs, in order. */
const sentMutations = () =>
  h.gqlFetch.mock.calls.map(([query, options]) => ({
    name: /\{\s*(\w+)/u.exec(query.slice(query.indexOf('{')))?.[1],
    variables: options.variables,
  }))

beforeEach(() => {
  h.gqlFetch.mockReset()
  h.gqlFetch.mockImplementation((query: string) =>
    Promise.resolve(
      query.includes('createProductChoiceGroup')
        ? { createProductChoiceGroup: { id: 'g-new' } }
        : { ok: true },
    ),
  )
})

describe('ProductDialog: choice groups', () => {
  it('removing choices or a group calls no API until Save', async () => {
    const { vm, wrapper } = await mountDialog()

    vm.removeChoice(1, 0)
    vm.removeChoiceGroup(0)
    await settle()

    expect(h.gqlFetch).not.toHaveBeenCalled()
    wrapper.unmount()
    expect(h.gqlFetch).not.toHaveBeenCalled()
  })

  it('on Save, deletes the removed choice and the group it left empty, and saves only the non-empty group', async () => {
    const { vm, wrapper } = await mountDialog()

    vm.removeChoice(1, 0)
    await vm.saveChanges()

    expect(vm.validationErrors).toEqual([])
    const sent = sentMutations()
    expect(sent.filter((m) => m.name === 'deleteProductChoice')).toEqual([
      { name: 'deleteProductChoice', variables: { id: 'c-soy' } },
    ])
    expect(sent.filter((m) => m.name === 'deleteProductChoiceGroup')).toEqual([
      { name: 'deleteProductChoiceGroup', variables: { id: 'g-sauce' } },
    ])
    const updatedGroups = sent.filter((m) => m.name === 'updateProductChoiceGroup')
    expect(updatedGroups.map((m) => m.variables.id)).toEqual(['g-base'])
    expect(sent.some((m) => m.name === 'createProductChoiceGroup')).toBe(false)
    expect(wrapper.emitted('update')?.[0]?.[0]).toMatchObject({ id: 'p-1' })
  })

  it('on Save, deletes a removed group (its choices go with it through the cascade)', async () => {
    const { vm } = await mountDialog()

    vm.removeChoiceGroup(1)
    await vm.saveChanges()

    const sent = sentMutations()
    expect(sent.filter((m) => m.name === 'deleteProductChoiceGroup')).toEqual([
      { name: 'deleteProductChoiceGroup', variables: { id: 'g-sauce' } },
    ])
    expect(sent.some((m) => m.name === 'deleteProductChoice')).toBe(false)
  })

  it('a failed delete blocks the update, and a retry resumes where it stopped', async () => {
    const { vm, wrapper } = await mountDialog()
    h.gqlFetch.mockRejectedValueOnce(new Error('order_product_choices_product_choice_id_fkey'))

    vm.removeChoice(0, 0)
    await vm.saveChanges()

    expect(vm.validationErrors).toEqual(['validation.choiceSaveFailed'])
    expect(wrapper.emitted('update')).toBeUndefined()

    h.gqlFetch.mockClear()
    await vm.saveChanges()

    const deletes = sentMutations().filter((m) => m.name === 'deleteProductChoice')
    expect(deletes).toEqual([{ name: 'deleteProductChoice', variables: { id: 'c-rice' } }])
    expect(wrapper.emitted('update')).toHaveLength(1)
  })
})

describe('ProductDialog: sold-out options', () => {
  const switches = () => [
    ...document.body.querySelectorAll<HTMLButtonElement>('[data-testid="choice-available"]'),
  ]
  const mountWith = async (extra: object = {}) => {
    document.body.innerHTML = ''
    const product = pokeBowl()
    product.choiceGroups![0]!.choices[0]!.isAvailable = true
    product.choiceGroups![0]!.choices[1]!.isAvailable = true
    const Dialog = (await import('~/components/ProductDialog.vue')).default
    const wrapper = await mountSuspended(Dialog, {
      props: { product: { ...product, ...extra }, mode: 'edit' },
    })
    await settle()
    return wrapper.vm as unknown as DialogVm
  }

  it('the switch marks an option sold out; only the change is sent', async () => {
    const vm = await mountWith()
    // The third option comes from a server that does not say: no switch.
    expect(switches().map((s) => s.getAttribute('aria-checked'))).toEqual(['true', 'true'])
    switches()[0]!.click()
    await settle()
    expect(bodySelector('[data-testid="choice-sold-out"]')).not.toBeNull()

    await vm.saveChanges()
    const sent = () =>
      sentMutations()
        .filter(({ name }) => name === 'updateProductChoice')
        .map(({ variables }) => (variables.input as { isAvailable?: boolean }).isAvailable)
    expect(sent()).toEqual([false, undefined, undefined])
    await vm.saveChanges()
    expect(sent().slice(3)).toEqual([undefined, undefined, undefined])
  })
})

describe('ProductDialog: HubRise', () => {
  const withHubrise = (extra: Record<string, unknown>) =>
    ({ ...pokeBowl(), code: 'R12', ...extra }) as never

  const mountWith = async (extra: Record<string, unknown>) => {
    const Dialog = (await import('~/components/ProductDialog.vue')).default
    const wrapper = await mountSuspended(Dialog, {
      props: { product: withHubrise(extra), mode: 'edit' },
    })
    await settle()
    return wrapper
  }

  /** The inputs of the dialog that are disabled, by their placeholder. */
  const disabledFields = () =>
    [...document.body.querySelectorAll<HTMLInputElement>('input')]
      .filter((input) => input.disabled)
      .map((input) => input.placeholder)

  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('shows nothing about HubRise where the server has none', async () => {
    await mountWith({})
    expect(bodySelector('[data-testid="product-hubrise-managed"]')).toBeNull()
    expect(bodySelector('[data-testid="product-hubrise-publish"]')).toBeNull()
    expect(disabledFields()).toEqual([])
  })

  it('marks a product HubRise owns and locks the fields the server lists', async () => {
    await mountWith({
      hubriseManaged: true,
      hubriseLockedFields: ['price', 'category', 'vatCategory', 'code', 'choiceGroups'],
    })
    expect(bodySelector('[data-testid="product-hubrise-managed"]')!.textContent).toContain(
      'products.hubrise.managed',
    )
    const disabled = disabledFields()
    for (const placeholder of ['products.code', 'products.priceEuro', '1', '0', '0.00']) {
      expect(disabled).toContain(placeholder)
    }
    // The names stay editable: the catalog language is the shop's to correct.
    expect(disabled).not.toContain('common.name')
    expect(
      [...document.body.querySelectorAll('button')]
        .filter((b) => b.disabled)
        .map((b) => b.textContent.trim()),
    ).toEqual(expect.arrayContaining(['products.choices.groupAdd', 'products.choices.add']))
  })

  it('locks only the fields the server lists', async () => {
    await mountWith({ hubriseManaged: true, hubriseLockedFields: ['price'] })
    expect(disabledFields()).toEqual(['products.priceEuro'])
  })

  it('leaves everything editable for a product that is not managed', async () => {
    await mountWith({ hubriseManaged: false, hubriseLockedFields: ['price'] })
    expect(bodySelector('[data-testid="product-hubrise-managed"]')).toBeNull()
    expect(disabledFields()).toEqual([])
  })

  it.each([
    ['PUBLISHED', 'products.hubrise.published'],
    ['PENDING', 'products.hubrise.pending'],
    ['NOT_PUBLISHED', 'products.hubrise.notPublished'],
  ])('shows where the publication stands (%s)', async (state, key) => {
    await mountWith({
      hubrisePublish: { state, publishedAt: '2026-10-24T10:00:00Z', ref: 'R12' },
    })
    const block = bodySelector('[data-testid="product-hubrise-publish"]')!
    expect(block.textContent).toContain(key)
    expect(block.textContent).toContain('products.hubrise.ref{"ref":"R12"}')
    expect(block.textContent).toMatch(/products\.hubrise\.publishedAt\{"time":"[^"]*12:00/u)
    expect(block.querySelector('a')!.getAttribute('href')).toContain('/hubrise')
    expect(disabledFields()).toEqual([])
  })

  it('says a product was never published, and shows no SKU yet', async () => {
    await mountWith({ hubrisePublish: { state: 'NOT_PUBLISHED', publishedAt: null, ref: null } })
    const block = bodySelector('[data-testid="product-hubrise-publish"]')!
    expect(block.textContent).toContain('products.hubrise.neverPublished')
    expect(block.textContent).not.toContain('products.hubrise.ref')
  })

  it('shows nothing when the publication is unknown (null outside PUBLISH)', async () => {
    await mountWith({ hubrisePublish: null })
    expect(bodySelector('[data-testid="product-hubrise-publish"]')).toBeNull()
  })

  it('tells that HubRise owns the option groups when saving them is refused', async () => {
    h.gqlFetch.mockRejectedValue(gqlFailure('HUBRISE_MANAGED'))
    const wrapper = await mountWith({})
    const vm = wrapper.vm as unknown as DialogVm
    vm.removeChoice(0, 0)
    await vm.saveChanges()
    expect(vm.validationErrors).toEqual(['hubrise.errors.managed'])
    expect(wrapper.emitted('update')).toBeUndefined()
    expect(bodyText()).toContain('hubrise.errors.managed')
  })
})

describe('ProductDialog: VAT letters and the POS (catalog sync)', () => {
  const catalogProduct = (extra: Record<string, unknown> = {}) =>
    makeProduct({
      id: 'p-1',
      name: 'Saumon',
      vatCategory: 'food',
      translations: [{ language: 'fr', name: 'Saumon', description: null }],
      choiceGroups: [
        group('g-1', 'Base', [
          { ...choice('c-rice', 'g-1', 'Riz'), isAvailable: false },
          { ...choice('c-salad', 'g-1', 'Salade'), isAvailable: true },
        ]),
      ],
      posKey: 'pos-i12',
      kind: 'product',
      active: true,
      onPos: true,
      sortOrder: 3,
      vatEatIn: 'A',
      vatTakeaway: 'A',
      vatEatInRate: '21',
      vatTakeawayRate: '21',
      vatReviewNeeded: false,
      ...extra,
    } as never)

  const mountCatalog = async (
    props: Record<string, unknown> = { product: catalogProduct(), mode: 'edit' },
  ) => {
    const Dialog = (await import('~/components/ProductDialog.vue')).default
    const wrapper = await mountSuspended(Dialog, { props: { catalogFields: true, ...props } })
    await settle()
    return { wrapper, vm: wrapper.vm as unknown as DialogVm & EditVm }
  }

  interface EditVm {
    editedProduct: Record<string, unknown>
    vatConfirmed: boolean
  }

  const updateInput = (wrapper: Awaited<ReturnType<typeof mountCatalog>>['wrapper']) => {
    const vm = wrapper.vm as unknown as DialogVm
    expect(vm.validationErrors).toEqual([])
    return (wrapper.emitted('update')![0]![0] as unknown as { input: Record<string, unknown> })
      .input
  }

  beforeEach(() => {
    document.body.innerHTML = ''
  })

  it('keeps the legacy VAT category on a server without the letters', async () => {
    const Dialog = (await import('~/components/ProductDialog.vue')).default
    await mountSuspended(Dialog, { props: { product: catalogProduct(), mode: 'edit' } })
    await settle()
    expect(bodySelector('[data-testid="product-vat-letters"]')).toBeNull()
    expect(bodySelector('[data-testid="product-pos"]')).toBeNull()
    expect(bodyText()).toContain('products.vatCategory.label')
  })

  it('shows the two letters, the POS key, the rates and the POS switches', async () => {
    await mountCatalog()
    expect(bodySelector('[data-testid="product-vat-letters"]')).not.toBeNull()
    expect(bodyText()).not.toContain('products.vatCategory.label')
    expect(bodySelector('[data-testid="product-pos-key"]')!.textContent.trim()).toBe('pos-i12')
    expect(bodySelector('[data-testid="product-vat-rates"]')!.textContent).toContain(
      'products.catalog.ratesValue{"eatIn":"21","takeaway":"21"}',
    )
    expect(bodySelector('[data-testid="product-on-pos"]')!.getAttribute('aria-checked')).toBe(
      'true',
    )
    expect(bodySelector('[data-testid="product-vat-review"]')).toBeNull()
  })

  it('marks a sold-out option', async () => {
    await mountCatalog()
    expect(document.body.querySelectorAll('[data-testid="choice-sold-out"]')).toHaveLength(1)
  })

  it('creates food with B eaten in and C taken away, sold on the POS, without the legacy category', async () => {
    const onCreate = vi.fn(() => Promise.resolve(null))
    const { vm } = await mountCatalog({ mode: 'create', onCreate })
    expect(vm.editedProduct).toMatchObject({
      vatEatIn: 'B',
      vatTakeaway: 'C',
      onPos: true,
      sortOrder: 0,
    })
    expect(vm.editedProduct).not.toHaveProperty('vatCategory')
    expect(bodySelector('[data-testid="product-pos-key"]')!.textContent).toContain(
      'products.catalog.noPosKey',
    )
    expect(bodySelector('[data-testid="product-unlink"]')).toBeNull()
  })

  it('sends no letters when only something else changed, so a review is never cleared by accident', async () => {
    const { wrapper, vm } = await mountCatalog({
      product: catalogProduct({ vatReviewNeeded: true }),
      mode: 'edit',
    })
    expect(bodySelector('[data-testid="product-vat-review"]')).not.toBeNull()
    vm.editedProduct.price = '12'
    await vm.saveChanges()
    const input = updateInput(wrapper)
    expect(input).not.toHaveProperty('vatEatIn')
    expect(input).not.toHaveProperty('vatTakeaway')
    expect(input).not.toHaveProperty('vatCategory')
    expect(input).toMatchObject({ onPos: true, sortOrder: 3 })
  })

  it('sends both letters once the owner confirmed them', async () => {
    const { wrapper, vm } = await mountCatalog({
      product: catalogProduct({ vatReviewNeeded: true }),
      mode: 'edit',
    })
    vm.vatConfirmed = true
    await vm.saveChanges()
    expect(updateInput(wrapper)).toMatchObject({ vatEatIn: 'A', vatTakeaway: 'A' })
  })

  it('sends both letters when one changed', async () => {
    const { wrapper, vm } = await mountCatalog()
    vm.editedProduct.vatTakeaway = 'C'
    vm.editedProduct.onPos = false
    await vm.saveChanges()
    expect(updateInput(wrapper)).toMatchObject({ vatEatIn: 'A', vatTakeaway: 'C', onPos: false })
  })

  it('refuses a missing letter and a negative POS order', async () => {
    const { wrapper, vm } = await mountCatalog()
    vm.editedProduct.vatEatIn = ''
    vm.editedProduct.sortOrder = -1
    await vm.saveChanges()
    expect(vm.validationErrors).toEqual(
      expect.arrayContaining(['validation.vatLettersRequired', 'validation.sortOrderInvalid']),
    )
    expect(wrapper.emitted('update')).toBeUndefined()
  })

  it('refuses an emptied POS order instead of sending it', async () => {
    const { wrapper, vm } = await mountCatalog()
    vm.editedProduct.sortOrder = ''
    await vm.saveChanges()
    expect(vm.validationErrors).toContain('validation.sortOrderInvalid')
    expect(wrapper.emitted('update')).toBeUndefined()
  })

  it('unlinks a product that came from the POS after a confirmation', async () => {
    h.gqlFetch.mockImplementation(() => Promise.resolve({ unlinkCatalogEntity: true }))
    const { wrapper } = await mountCatalog()
    bodySelector('[data-testid="product-unlink"]')!.click()
    await settle()
    bodySelector('[data-testid="product-unlink-confirm"]')!.click()
    await settle()
    expect(sentMutations()).toEqual([{ name: 'unlinkCatalogEntity', variables: { id: 'p-1' } }])
    expect(wrapper.emitted('unlinked')).toEqual([['p-1']])
    expect(bodySelector('[data-testid="product-pos-key"]')!.textContent).toContain(
      'products.catalog.noPosKey',
    )
    expect(bodySelector('[data-testid="product-unlink"]')).toBeNull()
  })

  it('says when unlinking failed and keeps the key', async () => {
    h.gqlFetch.mockRejectedValue(gqlFailure('INTERNAL'))
    await mountCatalog()
    bodySelector('[data-testid="product-unlink"]')!.click()
    await settle()
    bodySelector('[data-testid="product-unlink-confirm"]')!.click()
    await settle()
    expect(bodySelector('[data-testid="product-pos-key"]')!.textContent.trim()).toBe('pos-i12')
  })

  it('offers no unlink for a product made in the dashboard', async () => {
    await mountCatalog({ product: catalogProduct({ posKey: 'd-8f2c' }), mode: 'edit' })
    expect(bodySelector('[data-testid="product-unlink"]')).toBeNull()
  })
})

describe('ProductDialog: while a save is on its way', () => {
  const saveButton = () => bodySelector('[data-testid="product-save"]') as HTMLButtonElement
  const closeButtons = () => [
    bodyButton('common.cancel')!,
    bodySelector('[data-slot="close"]') as HTMLButtonElement,
  ]

  it('sends one update for a double click, and turns the form and its buttons off until it is done', async () => {
    let answer: (value: unknown) => void = () => {}
    h.gqlFetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve
        }),
    )
    const { wrapper } = await mountDialog()
    expect(saveButton().disabled).toBe(false)

    saveButton().click()
    saveButton().click()
    await settle()

    // The option groups are saved first: one request is out, not two.
    expect(h.gqlFetch).toHaveBeenCalledOnce()
    expect(saveButton().disabled).toBe(true)
    expect(closeButtons().map((b) => b.disabled)).toEqual([true, true])
    expect(bodySelector('[inert]')).not.toBeNull()

    h.gqlFetch.mockResolvedValue({ createProductChoiceGroup: { id: 'g-new' } })
    answer({ ok: true })
    await settle()
    expect(wrapper.emitted('update')).toHaveLength(1)
    expect(saveButton().disabled).toBe(false)
  })

  it('stays off while the page sends the update', async () => {
    const { wrapper, vm } = await mountDialog()
    await wrapper.setProps({ saving: true })
    expect(saveButton().disabled).toBe(true)
    expect(closeButtons().map((b) => b.disabled)).toEqual([true, true])
    await vm.saveChanges()
    expect(wrapper.emitted('update')).toBeUndefined()

    await wrapper.setProps({ saving: false })
    expect(saveButton().disabled).toBe(false)
  })

  it('is on again after a validation error', async () => {
    const Dialog = (await import('~/components/ProductDialog.vue')).default
    const wrapper = await mountSuspended(Dialog, { props: { mode: 'create' } })
    await settle()
    saveButton().click()
    await settle()
    expect((wrapper.vm as unknown as DialogVm).validationErrors).not.toEqual([])
    expect(saveButton().disabled).toBe(false)
  })
})

describe('ProductDialog: options of a new product', () => {
  interface CreateVm extends DialogVm {
    editedProduct: { categoryId: string; price: string; translations: { name: string }[] }
    editedChoiceGroups: {
      translations: { name: string }[]
      choices: { priceModifier: string; translations: { name: string }[] }[]
    }[]
    addNewChoiceGroup: () => void
    addNewChoice: (groupIdx: number) => void
  }

  const mountCreate = async () => {
    const Dialog = (await import('~/components/ProductDialog.vue')).default
    const onCreate = vi.fn(() => Promise.resolve(makeProduct({ id: 'p-new' })))
    const wrapper = await mountSuspended(Dialog, { props: { mode: 'create', onCreate } })
    await settle()
    const vm = wrapper.vm as unknown as CreateVm
    vm.editedProduct.categoryId = 'c-1'
    vm.editedProduct.price = '10'
    vm.editedProduct.translations[0]!.name = 'Bol'
    vm.addNewChoiceGroup()
    vm.editedChoiceGroups[0]!.translations[0]!.name = 'Base'
    for (const [index, name] of ['Riz', 'Salade'].entries()) {
      vm.addNewChoice(0)
      vm.editedChoiceGroups[0]!.choices[index]!.translations[0]!.name = name
    }
    return { wrapper, vm, onCreate }
  }

  const answer = (query: string) =>
    query.includes('createProductChoiceGroup')
      ? { createProductChoiceGroup: { id: 'g-new' } }
      : { createProductChoice: { id: 'c-new' } }

  it('refuses a negative option price, which would lower the price of the dish', async () => {
    const { vm, onCreate } = await mountCreate()
    vm.editedChoiceGroups[0]!.choices[1]!.priceModifier = '-1,50'
    await vm.saveChanges()
    expect(vm.validationErrors).toEqual(['validation.choicePriceNegative{"index":2}'])
    expect(onCreate).not.toHaveBeenCalled()
  })

  it('saves them on the created product, then tells the page to read the products again', async () => {
    h.gqlFetch.mockImplementation((query: string) => Promise.resolve(answer(query)))
    const { wrapper, vm, onCreate } = await mountCreate()
    await vm.saveChanges()
    await settle()

    expect(onCreate).toHaveBeenCalledOnce()
    expect(sentMutations().map((m) => m.name)).toEqual([
      'createProductChoiceGroup',
      'createProductChoice',
      'createProductChoice',
    ])
    expect(sentMutations()[0]!.variables.input).toMatchObject({ productId: 'p-new' })
    expect(sentMutations()[1]!.variables.input).toMatchObject({
      choiceGroupId: 'g-new',
      translations: [{ locale: 'fr', name: 'Riz' }],
    })
    expect(wrapper.emitted('choices-saved')).toHaveLength(1)
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('after a failure, saving again creates neither the product nor the saved options twice', async () => {
    let failures = 1
    h.gqlFetch.mockImplementation((query: string, options) => {
      const second = JSON.stringify(options.variables).includes('Salade')
      return second && failures-- > 0
        ? Promise.reject(new Error('network'))
        : Promise.resolve(answer(query))
    })
    const { wrapper, vm, onCreate } = await mountCreate()
    await vm.saveChanges()
    await settle()
    expect(vm.validationErrors).toEqual(['validation.choiceSaveFailed'])
    expect(wrapper.emitted('close')).toBeUndefined()

    h.gqlFetch.mockClear()
    await vm.saveChanges()
    await settle()
    expect(onCreate).toHaveBeenCalledOnce()
    expect(sentMutations().map((m) => m.name)).toEqual([
      'updateProductChoiceGroup',
      'updateProductChoice',
      'createProductChoice',
    ])
    expect(wrapper.emitted('close')).toBeTruthy()
  })
})
