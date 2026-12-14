import { describe, expect, it } from 'vite-plus/test'
import {
  CATALOG_CHOICE_FIELDS,
  CATALOG_PRODUCT_FIELDS,
  canUnlinkProduct,
  catalogProductDocument,
  productCatalogBadges,
  catalogSyncError,
  catalogSyncNavVisible,
  catalogSyncPhase,
  linkVariables,
  manualLinkVariables,
  pendingSide,
  sortCategories,
  sortPending,
} from '~/utils/catalogSync'
import { makePending, makeSyncCategory, makeSyncStatus } from '../fixtures/catalogSync'
import { gqlFailure } from '../fixtures/hubrise'

describe('pending entities', () => {
  const posEntry = makePending({
    localId: null,
    posKey: 'pos-i9',
    candidates: [
      { id: 'prod-7', posKey: null, name: 'Gyoza' },
      { id: null, posKey: null, name: 'Broken' },
    ],
  })

  it('tells which side waits', () => {
    expect(pendingSide(makePending())).toBe('dashboard')
    expect(pendingSide(posEntry)).toBe('pos')
  })

  it('links a dashboard row to the POS key of its candidate', () => {
    const entry = makePending()
    expect(linkVariables(entry, entry.candidates[0]!)).toEqual({
      entity: 'ITEM',
      id: 'prod-1',
      posKey: 'pos-i12',
    })
    expect(linkVariables(entry, { id: 'x', posKey: null, name: 'no key' })).toBeNull()
    expect(linkVariables(entry, { id: null, posKey: '', name: 'empty key' })).toBeNull()
  })

  it('links a POS entity to the dashboard row of its candidate', () => {
    expect(linkVariables(posEntry, posEntry.candidates[0]!)).toEqual({
      entity: 'ITEM',
      id: 'prod-7',
      posKey: 'pos-i9',
    })
    expect(linkVariables(posEntry, posEntry.candidates[1]!)).toBeNull()
  })

  it('takes a POS key typed by hand for a dashboard row only', () => {
    expect(manualLinkVariables(makePending({ entity: 'GROUP' }), ' pos-g4 ')).toEqual({
      entity: 'GROUP',
      id: 'prod-1',
      posKey: 'pos-g4',
    })
    expect(manualLinkVariables(makePending(), '  ')).toBeNull()
    expect(manualLinkVariables(posEntry, 'pos-i1')).toBeNull()
  })

  it('lists the parents first, the oldest first, then by id', () => {
    const sorted = sortPending([
      makePending({ id: 4, entity: 'OPTION' }),
      makePending({ id: 3, entity: 'ITEM', createdAt: '2026-12-12T19:00:00Z' }),
      makePending({ id: 2, entity: 'ITEM' }),
      makePending({ id: 1, entity: 'ITEM' }),
      makePending({ id: 5, entity: 'CATEGORY' }),
      makePending({ id: 6, entity: 'GROUP' }),
    ])
    expect(sorted.map((entry) => entry.id)).toEqual([5, 1, 2, 3, 6, 4])
  })
})

describe('status', () => {
  it('says whether the sync started and whether something waits', () => {
    expect(catalogSyncPhase(makeSyncStatus({ baselineAt: null, pending: 3 }))).toBe(
      'beforeFirstSync',
    )
    expect(catalogSyncPhase(makeSyncStatus({ pending: 2 }))).toBe('pending')
    expect(catalogSyncPhase(makeSyncStatus())).toBe('inSync')
  })
})

describe('categories', () => {
  it('lists the hidden ones first, in menu order, without the retired ones', () => {
    const sorted = sortCategories([
      makeSyncCategory({ id: 'a', order: 2 }),
      makeSyncCategory({ id: 'b', order: 3, isVisible: false }),
      makeSyncCategory({ id: 'c', order: 1 }),
      makeSyncCategory({ id: 'd', order: 0, active: false }),
      makeSyncCategory({ id: 'e', order: 1, isVisible: false }),
    ])
    expect(sorted.map((category) => category.id)).toEqual(['e', 'b', 'c', 'a'])
  })
})

describe('errors', () => {
  it("keeps the server's reason of a refusal", () => {
    expect(
      catalogSyncError([
        { message: 'other', extensions: { code: 'FORBIDDEN' } },
        {
          message: 'failed to link: the POS key pos-i1 is already linked',
          extensions: { code: 'USER_ERROR' },
        },
      ]),
    ).toEqual({
      key: 'catalogSync.errors.refused',
      detail: 'failed to link: the POS key pos-i1 is already linked',
    })
    expect(catalogSyncError([{ extensions: { code: 'USER_ERROR' } }])).toEqual({
      key: 'catalogSync.errors.refused',
      detail: '',
    })
  })

  it('gives the generic message for anything else', () => {
    expect(catalogSyncError(gqlFailure('INTERNAL'))).toEqual({
      key: 'catalogSync.errors.generic',
      detail: '',
    })
    expect(catalogSyncError(new Error('network'))).toEqual({
      key: 'catalogSync.errors.generic',
      detail: '',
    })
  })
})

describe('products and navigation', () => {
  it('unlinks only a product that came from the POS', () => {
    expect(canUnlinkProduct('pos-i1')).toBe(true)
    expect(canUnlinkProduct('d-0b1c')).toBe(false)
    expect(canUnlinkProduct('')).toBe(false)
    expect(canUnlinkProduct(null)).toBe(false)
    expect(canUnlinkProduct(undefined)).toBe(false)
  })

  it('offers the page to admins on a server that answered the HubRise status', () => {
    expect(catalogSyncNavVisible(true, { available: false })).toBe(true)
    expect(catalogSyncNavVisible(true, null)).toBe(false)
    expect(catalogSyncNavVisible(true, undefined)).toBe(false)
    expect(catalogSyncNavVisible(false, { available: true })).toBe(false)
  })
})

describe('product documents', () => {
  const document = `query { products { id ${CATALOG_PRODUCT_FIELDS} choices { id ${CATALOG_CHOICE_FIELDS} } } }`

  it('asks for the catalog sync fields where the HubRise status could be read', () => {
    expect(catalogProductDocument(document, { available: false })).toBe(document)
  })

  it('leaves them out on an older server or for a staff member who is not an admin', () => {
    const stripped = catalogProductDocument(document, null)
    expect(stripped).not.toContain('vatEatIn')
    expect(stripped).not.toContain('posKey')
    expect(stripped).not.toContain('isAvailable')
    expect(stripped).toContain('choices { id')
    expect(catalogProductDocument(document, undefined)).toBe(stripped)
  })
})

describe('product badges', () => {
  it('marks a POS charge, a retired product, VAT to check and a product the POS does not sell', () => {
    expect(productCatalogBadges({})).toEqual([])
    expect(productCatalogBadges({ kind: 'product', active: true, onPos: true })).toEqual([])
    expect(
      productCatalogBadges({ kind: 'charge', active: false, vatReviewNeeded: true, onPos: false }),
    ).toEqual(['charge', 'retired', 'vatReview'])
    expect(productCatalogBadges({ kind: 'product', onPos: false })).toEqual(['notOnPos'])
  })
})
