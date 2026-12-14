// pages/catalog-sync.vue: the sync status, the VAT review link, the entities waiting for a manual link (a candidate
// or a key typed by hand, behind a confirmation), the categories' webshop visibility, and the admin gate.
// Run: `vp test run tests/pages/catalog-sync.nuxt.test.ts`.
import type * as VueI18NModule from 'vue-i18n'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { User } from '~/types'
import { makePending, makeSyncCategory, makeSyncStatus } from '../fixtures/catalogSync'
import { gqlFailure } from '../fixtures/hubrise'
import { bodyButton, bodySelector, bodyText } from '../helpers/dom'
import { hubriseApi } from '../helpers/hubriseApi'
import { settle } from '../helpers/settle'

const gqlFetch = vi.hoisted(() => vi.fn())
const navigateTo = vi.hoisted(() => vi.fn())
const toastAdd = vi.hoisted(() => vi.fn())

mockNuxtImport('useNuxtApp', async (original) => {
  const { withGqlFetch } = await import('../helpers/gqlFetch')
  return () => withGqlFetch(original(), gqlFetch)
})
mockNuxtImport('navigateTo', () => navigateTo)
mockNuxtImport('useToast', () => () => ({ add: toastAdd }))
mockNuxtImport('useIsMobile', () => () => ref(false))
vi.mock('vue-i18n', async (importOriginal) => {
  const { fakeI18n } = await import('../helpers/i18n')
  return { ...(await importOriginal<typeof VueI18NModule>()), useI18n: fakeI18n }
})

const api = hubriseApi(gqlFetch)

const setUser = (isAdmin: boolean) => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only isAdmin matters to the page
  useAuthStore().setUser({ id: 'u-1', email: 'admin@example.test', isAdmin } as User)
}

// Compiled once at load: the first mount would otherwise eat the test timeout.
const Page = (await import('~/pages/catalog-sync.vue')).default

const mountPage = async () => {
  const wrapper = await mountSuspended(Page)
  await settle()
  return wrapper
}

const data = (over: Record<string, unknown> = {}) => ({
  catalogSyncStatus: makeSyncStatus({ pending: 2 }),
  catalogSyncPending: [
    makePending(),
    makePending({
      id: 2,
      entity: 'GROUP',
      localId: 'grp-1',
      name: 'Sauces',
      candidates: [],
    }),
    makePending({
      id: 3,
      entity: 'OPTION',
      localId: null,
      posKey: 'pos-g1|pos-o2',
      name: 'Wasabi',
      candidates: [],
    }),
  ],
  productCategories: [
    makeSyncCategory({ id: 'cat-1', name: 'Sushi' }),
    makeSyncCategory({ id: 'cat-2', name: 'Boissons POS', isVisible: false, posKey: 'pos-c9' }),
  ],
  ...over,
})

beforeEach(() => {
  vi.resetAllMocks()
  setUser(true)
  api.install()
  api.clear()
  api.answer('CatalogSyncStatus', data())
})

describe('admin gate', () => {
  it('sends a staff member who is not an admin back to the orders', async () => {
    setUser(false)
    await mountPage()
    expect(navigateTo).toHaveBeenCalledWith(expect.stringContaining('/orders'), { replace: true })
  })
})

describe('status', () => {
  it('says the sync waits for the first export of the POS', async () => {
    api.answer(
      'CatalogSyncStatus',
      data({
        catalogSyncStatus: makeSyncStatus({ baselineAt: null, lastPosChangeAt: null }),
        catalogSyncPending: [],
      }),
    )
    const wrapper = await mountPage()
    const status = wrapper.find('[data-testid="catalog-sync-status"]').text()
    expect(status).toContain('catalogSync.status.phase.beforeFirstSync')
    expect(status).toContain('catalogSync.status.hint.beforeFirstSync')
    expect(status).toContain('catalogSync.never')
    expect(wrapper.text()).toContain('catalogSync.pending.empty')
  })

  it('counts what waits for a link', async () => {
    const wrapper = await mountPage()
    expect(wrapper.text()).toContain('catalogSync.status.phase.pending')
    expect(wrapper.find('[data-testid="catalog-sync-pending-count"]').text()).toBe('2')
  })

  it('links the products whose VAT letters were guessed to the products page', async () => {
    api.answer(
      'CatalogSyncStatus',
      data({
        catalogSyncStatus: makeSyncStatus({ vatReviewProductIds: ['p1', 'p2'] }),
      }),
    )
    const wrapper = await mountPage()
    const link = wrapper.find('[data-testid="catalog-sync-vat-review"]')
    expect(link.text()).toContain('catalogSync.vatReview.title{"count":2}#2')
    expect(link.attributes('href')).toMatch(/\/products$/u)
  })

  it('shows no VAT review without guessed letters', async () => {
    const wrapper = await mountPage()
    expect(wrapper.find('[data-testid="catalog-sync-vat-review"]').exists()).toBe(false)
  })

  it('tells when the status cannot be read, and reads it again', async () => {
    api.answer('CatalogSyncStatus', api.failWith(gqlFailure('FORBIDDEN')))
    const wrapper = await mountPage()
    expect(wrapper.text()).toContain('catalogSync.loadFailed')
    api.answer('CatalogSyncStatus', data())
    await wrapper
      .findAll('button')
      .find((b) => b.text() === 'catalogSync.retry')!
      .trigger('click')
    await settle()
    expect(wrapper.find('[data-testid="catalog-sync-status"]').exists()).toBe(true)
  })
})

describe('manual links', () => {
  it('links a dashboard product to the POS item it picked, after a confirmation', async () => {
    api.answer('LinkCatalogEntity', {
      linkCatalogEntity: {
        changesVersion: 1850,
        applied: 4,
        superseded: 0,
        linked: 1,
        created: 0,
        assigned: 0,
        pending: 1,
      },
    })
    const wrapper = await mountPage()
    const entry = wrapper.find('[data-entry="1"]')
    expect(entry.text()).toContain('catalogSync.pending.side.dashboard')
    expect(entry.text()).toContain('several POS entries match this name or code')
    await entry.find('[data-candidate="0"]').trigger('click')
    await settle()
    expect(bodyText()).toContain(
      'catalogSync.confirm.message{"name":"Ramen","other":"Ramen tonkotsu"}',
    )
    expect(api.calls('LinkCatalogEntity')).toEqual([])
    bodySelector('[data-testid="catalog-sync-confirm"]')!.click()
    await settle()
    expect(api.calls('LinkCatalogEntity')).toEqual([
      { entity: 'ITEM', id: 'prod-1', posKey: 'pos-i12' },
    ])
    expect(toastAdd).toHaveBeenCalledWith({
      title: 'catalogSync.linked{"pending":1}#1',
      color: 'success',
    })
    expect(api.calls('CatalogSyncStatus')).toHaveLength(2)
  })

  it('cancels a link', async () => {
    const wrapper = await mountPage()
    await wrapper.find('[data-entry="1"] [data-candidate="0"]').trigger('click')
    await settle()
    bodyButton('common.cancel')!.click()
    await settle()
    expect(bodySelector('[data-testid="catalog-sync-confirm"]')).toBeNull()
    expect(api.calls('LinkCatalogEntity')).toEqual([])
  })

  it('links a dashboard row without a candidate to a POS key typed by hand', async () => {
    api.answer(
      'LinkCatalogEntity',
      api.failWith([
        {
          message: 'failed to link: pos-g7 is not in the latest export',
          extensions: { code: 'USER_ERROR' },
        },
      ]),
    )
    const wrapper = await mountPage()
    const entry = wrapper.find('[data-entry="2"]')
    const submit = entry.find('button[type="submit"]')
    expect(submit.attributes('disabled')).toBeDefined()
    await entry.find('[data-type-key="2"]').setValue(' pos-g7 ')
    await settle()
    await entry.find('form').trigger('submit')
    await settle()
    bodySelector('[data-testid="catalog-sync-confirm"]')!.click()
    await settle()
    expect(api.calls('LinkCatalogEntity')).toEqual([
      { entity: 'GROUP', id: 'grp-1', posKey: 'pos-g7' },
    ])
    expect(wrapper.text()).toContain('catalogSync.errors.refused')
    expect(wrapper.text()).toContain('pos-g7 is not in the latest export')
    expect(toastAdd).not.toHaveBeenCalled()
  })

  it('says a POS entity has no match to offer', async () => {
    const wrapper = await mountPage()
    const entry = wrapper.find('[data-entry="3"]')
    expect(entry.text()).toContain('catalogSync.pending.side.pos')
    expect(entry.text()).toContain('pos-g1|pos-o2')
    expect(entry.text()).toContain('catalogSync.pending.noCandidate')
  })
})

describe('categories', () => {
  it('lists the hidden ones first and shows one on the webshop', async () => {
    api.answer('SetProductCategoryVisibility', {
      setProductCategoryVisibility: makeSyncCategory({
        id: 'cat-2',
        name: 'Boissons POS',
        posKey: 'pos-c9',
      }),
    })
    const wrapper = await mountPage()
    const rows = wrapper.findAll('[data-category]')
    expect(rows.map((row) => row.attributes('data-category'))).toEqual(['cat-2', 'cat-1'])
    expect(rows[0]!.text()).toContain('catalogSync.categories.hidden')
    expect(rows[0]!.text()).toContain('pos-c9')
    await rows[0]!.find('button[role="switch"]').trigger('click')
    await settle()
    expect(api.calls('SetProductCategoryVisibility')).toEqual([{ id: 'cat-2', isVisible: true }])
    expect(wrapper.find('[data-category="cat-2"]').text()).toContain(
      'catalogSync.categories.visible',
    )
  })
})
