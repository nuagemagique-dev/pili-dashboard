// useCatalogSync: the catalog sync page's reads and actions. The GraphQL transport is the boundary (a fake API answering
// each operation by its name). Run: `vp test run tests/composables/useCatalogSync.nuxt.test.ts`.
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { makePending, makeSyncCategory, makeSyncStatus } from '../fixtures/catalogSync'
import { gqlFailure } from '../fixtures/hubrise'
import { hubriseApi } from '../helpers/hubriseApi'
import { mountComposable } from '../helpers/mountComposable'
import { settle } from '../helpers/settle'

const gqlFetch = vi.hoisted(() => vi.fn())

mockNuxtImport('useNuxtApp', async (original) => {
  const { withGqlFetch } = await import('../helpers/gqlFetch')
  return () => withGqlFetch(original(), gqlFetch)
})

const { useCatalogSync } = await import('~/composables/useCatalogSync')

const api = hubriseApi(gqlFetch)

const statusData = (over: Record<string, unknown> = {}) => ({
  catalogSyncStatus: makeSyncStatus({ pending: 2 }),
  catalogSyncPending: [
    makePending({ id: 2, entity: 'OPTION' }),
    makePending({ id: 1, entity: 'CATEGORY' }),
  ],
  productCategories: [makeSyncCategory(), makeSyncCategory({ id: 'cat-2', isVisible: false })],
  ...over,
})

const linkResult = {
  changesVersion: 1850,
  applied: 3,
  superseded: 0,
  linked: 2,
  created: 0,
  assigned: 1,
  pending: 0,
}

beforeEach(() => {
  vi.resetAllMocks()
  api.install()
  api.clear()
  api.answer('CatalogSyncStatus', statusData())
})

describe('loading', () => {
  it('reads the status, the pending entities (parents first) and the categories when mounted', async () => {
    const { result } = mountComposable(() => useCatalogSync())
    expect(result.loading.value).toBe(true)
    await settle()
    expect(result.loading.value).toBe(false)
    expect(result.status.value?.pending).toBe(2)
    expect(result.pending.value.map((entry) => entry.id)).toEqual([1, 2])
    expect(result.categories.value).toHaveLength(2)
    expect(result.loadFailed.value).toBe(false)
  })

  it('waits to be asked when not immediate', async () => {
    const { result } = mountComposable(() => useCatalogSync({ immediate: false }))
    await settle()
    expect(api.names()).toEqual([])
    expect(await result.load()).toBe(true)
  })

  it('says the read failed and keeps what it had', async () => {
    const { result } = mountComposable(() => useCatalogSync())
    await settle()
    api.answer('CatalogSyncStatus', api.failWith(gqlFailure('FORBIDDEN')))
    expect(await result.load()).toBe(false)
    expect(result.loadFailed.value).toBe(true)
    expect(result.status.value?.pending).toBe(2)
  })
})

describe('link', () => {
  it('links the pair and reads everything again', async () => {
    api.answer('LinkCatalogEntity', { linkCatalogEntity: linkResult })
    const { result } = mountComposable(() => useCatalogSync())
    await settle()
    api.answer(
      'CatalogSyncStatus',
      statusData({ catalogSyncStatus: makeSyncStatus(), catalogSyncPending: [] }),
    )
    const pending = result.link(1, { entity: 'ITEM', id: 'prod-1', posKey: 'pos-i12' })
    expect(result.busy.value).toBe('link:1')
    expect(await pending).toEqual(linkResult)
    expect(api.calls('LinkCatalogEntity')).toEqual([
      { entity: 'ITEM', id: 'prod-1', posKey: 'pos-i12' },
    ])
    expect(result.lastLink.value).toEqual(linkResult)
    expect(result.pending.value).toEqual([])
    expect(result.busy.value).toBeNull()
  })

  it("keeps the server's reason of a refused link", async () => {
    api.answer(
      'LinkCatalogEntity',
      api.failWith([
        { message: 'failed to link: unknown POS key', extensions: { code: 'USER_ERROR' } },
      ]),
    )
    const { result } = mountComposable(() => useCatalogSync())
    await settle()
    expect(await result.link(1, { entity: 'ITEM', id: 'prod-1', posKey: 'nope' })).toBeNull()
    expect(result.error.value).toEqual({
      key: 'catalogSync.errors.refused',
      detail: 'failed to link: unknown POS key',
    })
    expect(result.busy.value).toBeNull()
  })
})

describe('unlink', () => {
  it('takes the POS key off a product', async () => {
    api.answer('UnlinkCatalogEntity', { unlinkCatalogEntity: true })
    const { result } = mountComposable(() => useCatalogSync({ immediate: false }))
    expect(await result.unlink('prod-1')).toBe(true)
    expect(api.calls('UnlinkCatalogEntity')).toEqual([{ id: 'prod-1' }])
  })

  it('says why it was refused', async () => {
    api.answer('UnlinkCatalogEntity', api.failWith(gqlFailure('INTERNAL')))
    const { result } = mountComposable(() => useCatalogSync({ immediate: false }))
    expect(await result.unlink('prod-1')).toBeNull()
    expect(result.error.value?.key).toBe('catalogSync.errors.generic')
  })
})

describe('category visibility', () => {
  it('shows a category on the webshop and keeps the list in step', async () => {
    api.answer('SetProductCategoryVisibility', (variables: Record<string, unknown>) => ({
      setProductCategoryVisibility: makeSyncCategory({
        id: String(variables.id),
        isVisible: variables.isVisible === true,
      }),
    }))
    const { result } = mountComposable(() => useCatalogSync())
    await settle()
    const updated = await result.setVisibility('cat-2', true)
    expect(updated?.isVisible).toBe(true)
    expect(api.calls('SetProductCategoryVisibility')).toEqual([{ id: 'cat-2', isVisible: true }])
    expect(result.categories.value.map((category) => category.isVisible)).toEqual([true, true])
  })
})
