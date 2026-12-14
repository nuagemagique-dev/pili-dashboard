import { isRecord } from '~/utils/guards'
import { gqlErrorCodes, gqlErrorEntries } from '~/utils/orders'

/*
 * The two-way catalog sync between the dashboard menu and the POS (pili-api docs/catalogsync/DESIGN.md): the dashboard
 * tables are the merged catalog, edited on both sides. The POS's first `PUT /catalog` is the first sync; what it could
 * not match on its own waits here for a manual link. Nothing here reads the clock or the i18n instance.
 */

export type CatalogEntity = 'CATEGORY' | 'ITEM' | 'GROUP' | 'OPTION'

export interface CatalogSyncStatus {
  /** When the POS made its first sync; null before it (nothing is synced before). */
  baselineAt: string | null
  changesVersion: number
  lastPosChangeAt: string | null
  /** POS changes that lost to a newer edit in the last 7 days. */
  supersededLast7Days: number
  /** Products whose VAT letters were guessed by the migration: the owner checks them. */
  vatReviewProductIds: string[]
  pending: number
}

/** A dashboard row (`id`) or a POS entity (`posKey`) that could be the other side of a pending entity. */
export interface CatalogSyncCandidate {
  id: string | null
  posKey: string | null
  name: string
}

/** An entity the first sync could not match: a dashboard row (`localId`) or a POS entity (`posKey`). */
export interface CatalogSyncPendingEntry {
  id: number
  entity: CatalogEntity
  localId: string | null
  posKey: string | null
  name: string
  /** Why, in English, from the matcher (no code: shown as it comes). */
  reason: string
  candidates: CatalogSyncCandidate[]
  createdAt: string
}

export interface CatalogSyncLinkResult {
  changesVersion: number
  applied: number
  superseded: number
  linked: number
  created: number
  assigned: number
  pending: number
}

/** A category as the catalog sync page lists it: the webshop visibility and whether the POS knows it. */
export interface CatalogSyncCategory {
  id: string
  name: string
  order: number
  isVisible: boolean
  active: boolean
  posKey: string | null
}

export const CATALOG_ENTITIES: readonly CatalogEntity[] = ['CATEGORY', 'ITEM', 'GROUP', 'OPTION']

/** The variables of `linkCatalogEntity`: always the dashboard id and the POS key. */
export interface LinkVariables {
  entity: CatalogEntity
  id: string
  posKey: string
}

/** Which side of the pair the entry is: a dashboard row waits for a POS key, a POS entity for a dashboard row. */
export const pendingSide = (entry: CatalogSyncPendingEntry): 'dashboard' | 'pos' =>
  entry.localId === null ? 'pos' : 'dashboard'

/**
 * The link a candidate makes, or null when the pair is incomplete: a dashboard row takes the candidate's POS key, a POS
 * entity the candidate's dashboard id.
 */
export const linkVariables = (
  entry: CatalogSyncPendingEntry,
  candidate: CatalogSyncCandidate,
): LinkVariables | null => {
  const id = entry.localId ?? candidate.id
  const posKey = entry.localId === null ? entry.posKey : candidate.posKey
  if (id === null || posKey === null || posKey === '') return null
  return { entity: entry.entity, id, posKey }
}

/** A POS key typed by hand for a dashboard row with no candidate (a key of the latest POS export). */
export const manualLinkVariables = (
  entry: CatalogSyncPendingEntry,
  typed: string,
): LinkVariables | null => {
  const posKey = typed.trim()
  if (entry.localId === null || posKey === '') return null
  return { entity: entry.entity, id: entry.localId, posKey }
}

/** Categories first, then items, groups and options (a child waits with its parent), the oldest first in each. */
export const sortPending = (
  entries: readonly CatalogSyncPendingEntry[],
): CatalogSyncPendingEntry[] =>
  entries.toSorted(
    (a, b) =>
      CATALOG_ENTITIES.indexOf(a.entity) - CATALOG_ENTITIES.indexOf(b.entity) ||
      Date.parse(a.createdAt) - Date.parse(b.createdAt) ||
      a.id - b.id,
  )

export type CatalogSyncPhase = 'beforeFirstSync' | 'pending' | 'inSync'

export const catalogSyncPhase = (status: CatalogSyncStatus): CatalogSyncPhase => {
  if (status.baselineAt === null) return 'beforeFirstSync'
  return status.pending > 0 ? 'pending' : 'inSync'
}

/** The hidden categories first (a category the POS made starts hidden), then the menu order. Retired ones are left out. */
export const sortCategories = (categories: readonly CatalogSyncCategory[]): CatalogSyncCategory[] =>
  categories
    .filter((category) => category.active)
    .toSorted((a, b) => Number(a.isVisible) - Number(b.isVisible) || a.order - b.order)

/** The i18n key and the server's words of a refused catalog sync operation. */
export interface CatalogSyncErrorInfo {
  key: string
  /** The reason pili-api gave (a USER_ERROR message, in English), empty otherwise. */
  detail: string
}

export const catalogSyncError = (error: unknown): CatalogSyncErrorInfo => {
  if (!gqlErrorCodes(error).includes('USER_ERROR')) {
    return { key: 'catalogSync.errors.generic', detail: '' }
  }
  const entry = gqlErrorEntries(error).find(
    (candidate) =>
      isRecord(candidate) &&
      isRecord(candidate.extensions) &&
      candidate.extensions.code === 'USER_ERROR',
  )
  const message = isRecord(entry) && typeof entry.message === 'string' ? entry.message : ''
  return { key: 'catalogSync.errors.refused', detail: message }
}

/** A product made in the dashboard has a `d-` key: unlinking it is refused (there is nothing on the POS to unlink). */
export const canUnlinkProduct = (posKey: string | null | undefined): boolean =>
  typeof posKey === 'string' && posKey !== '' && !posKey.startsWith('d-')

/**
 * The navigation offers the catalog sync page to admins on a server that has it. `hubriseStatus` (admin only) came
 * with the same pili-api release as the catalog sync, so a status that loaded, available or not, says the server has
 * the page's queries; an older server, or a staff member who is not an admin, gets null.
 */
export const catalogSyncNavVisible = (isAdmin: boolean, hubriseStatus: unknown): boolean =>
  isAdmin && hubriseStatus !== null && hubriseStatus !== undefined

/**
 * The catalog sync fields of a product (admin only), asked where the server has them: the POS key, the kind (`product`
 * or `charge`, a POS fee), the VAT letters and their rates, the review flag, the POS switches, whether it is retired.
 */
export const CATALOG_PRODUCT_FIELDS = `
      posKey
      kind
      active
      onPos
      sortOrder
      vatEatIn
      vatTakeaway
      vatEatInRate
      vatTakeawayRate
      vatReviewNeeded
`

/** The sold-out state of an option (set by the POS or the sold-out toggle), asked with the fields above. */
export const CATALOG_CHOICE_FIELDS = `
        isAvailable # sold out on the POS when false
`

/**
 * A product document for this server: an older pili-api (or a staff member who is not an admin) does not know the
 * catalog sync fields and would refuse the whole query. `hubriseStatus` came with them, so it is the signal, as for
 * the navigation (catalogSyncNavVisible).
 */
export const catalogProductDocument = (document: string, hubriseStatus: unknown): string =>
  hubriseStatus === null || hubriseStatus === undefined
    ? document.replaceAll(CATALOG_PRODUCT_FIELDS, '').replaceAll(CATALOG_CHOICE_FIELDS, '')
    : document

export type ProductBadge = 'charge' | 'retired' | 'vatReview' | 'notOnPos'

/** The catalog sync chips of a product row, the most important first. */
export const productCatalogBadges = (product: {
  kind?: string
  active?: boolean
  vatReviewNeeded?: boolean
  onPos?: boolean
}): ProductBadge[] => {
  const badges: ProductBadge[] = []
  if (product.kind === 'charge') badges.push('charge')
  if (product.active === false) badges.push('retired')
  if (product.vatReviewNeeded === true) badges.push('vatReview')
  if (product.onPos === false && product.kind !== 'charge') badges.push('notOnPos')
  return badges
}
