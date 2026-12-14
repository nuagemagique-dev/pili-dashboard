// Builders for the catalog sync shapes (`~/utils/catalogSync`): complete, valid objects a test overrides.
import type {
  CatalogSyncCategory,
  CatalogSyncPendingEntry,
  CatalogSyncStatus,
} from '~/utils/catalogSync'

export function makeSyncStatus(overrides: Partial<CatalogSyncStatus> = {}): CatalogSyncStatus {
  return {
    baselineAt: '2026-12-12T18:00:00Z',
    changesVersion: 1842,
    lastPosChangeAt: '2026-12-13T09:00:00Z',
    supersededLast7Days: 0,
    vatReviewProductIds: [],
    pending: 0,
    ...overrides,
  }
}

/** A dashboard product waiting for a POS key, with one candidate. */
export function makePending(
  overrides: Partial<CatalogSyncPendingEntry> = {},
): CatalogSyncPendingEntry {
  return {
    id: 1,
    entity: 'ITEM',
    localId: 'prod-1',
    posKey: null,
    name: 'Ramen',
    reason: 'several POS entries match this name or code',
    candidates: [{ id: null, posKey: 'pos-i12', name: 'Ramen tonkotsu' }],
    createdAt: '2026-12-12T18:00:00Z',
    ...overrides,
  }
}

export function makeSyncCategory(
  overrides: Partial<CatalogSyncCategory> = {},
): CatalogSyncCategory {
  return {
    id: 'cat-1',
    name: 'Ramen',
    order: 1,
    isVisible: true,
    active: true,
    posKey: 'pos-c1',
    ...overrides,
  }
}
