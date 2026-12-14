import { onMounted, ref } from 'vue'
import { useNuxtApp } from '#imports'
import {
  type CatalogSyncCategory,
  type CatalogSyncErrorInfo,
  type CatalogSyncLinkResult,
  type CatalogSyncPendingEntry,
  type CatalogSyncStatus,
  type LinkVariables,
  catalogSyncError,
  sortPending,
} from '~/utils/catalogSync'

const STATUS = /* GraphQL */ `
  query CatalogSyncStatus {
    catalogSyncStatus {
      baselineAt
      changesVersion
      lastPosChangeAt
      supersededLast7Days
      vatReviewProductIds
      pending
    }
    catalogSyncPending {
      id
      entity
      localId
      posKey
      name
      reason
      candidates {
        id
        posKey
        name
      }
      createdAt
    }
    productCategories {
      id
      name
      order
      isVisible
      active
      posKey
    }
  }
`

const LINK = /* GraphQL */ `
  mutation LinkCatalogEntity($entity: CatalogEntity!, $id: ID!, $posKey: String!) {
    linkCatalogEntity(entity: $entity, id: $id, posKey: $posKey) {
      changesVersion
      applied
      superseded
      linked
      created
      assigned
      pending
    }
  }
`

const UNLINK = /* GraphQL */ `
  mutation UnlinkCatalogEntity($id: ID!) {
    unlinkCatalogEntity(id: $id)
  }
`

const SET_VISIBILITY = /* GraphQL */ `
  mutation SetProductCategoryVisibility($id: ID!, $isVisible: Boolean!) {
    setProductCategoryVisibility(id: $id, isVisible: $isVisible) {
      id
      name
      order
      isVisible
      active
      posKey
    }
  }
`

interface StatusData {
  catalogSyncStatus: CatalogSyncStatus
  catalogSyncPending: CatalogSyncPendingEntry[]
  productCategories: CatalogSyncCategory[]
}

/**
 * The catalog sync page: the sync status, the entities waiting for a manual link, the categories and their webshop
 * visibility, and the link, unlink and visibility actions. Failures do not reject: `error` holds the message key and
 * the server's reason. `busy` names what runs (`link:<entry id>`, `unlink:<product id>`, `visibility:<category id>`).
 *
 * Call it directly in `<script setup>`; `load` runs when mounted unless `{ immediate: false }`.
 */
export function useCatalogSync(options: { immediate?: boolean } = {}) {
  const { $gqlFetch } = useNuxtApp()
  const status = ref<CatalogSyncStatus | null>(null)
  const pending = ref<CatalogSyncPendingEntry[]>([])
  const categories = ref<CatalogSyncCategory[]>([])
  const loading = ref(false)
  const loadFailed = ref(false)
  const busy = ref<string | null>(null)
  const error = ref<CatalogSyncErrorInfo | null>(null)
  const lastLink = ref<CatalogSyncLinkResult | null>(null)

  const load = async (): Promise<boolean> => {
    loading.value = true
    try {
      const data = await $gqlFetch<StatusData>(STATUS)
      status.value = data.catalogSyncStatus
      pending.value = sortPending(data.catalogSyncPending)
      categories.value = data.productCategories
      loadFailed.value = false
      return true
    } catch {
      loadFailed.value = true
      return false
    } finally {
      loading.value = false
    }
  }

  const run = async <T>(name: string, work: () => Promise<T>): Promise<T | null> => {
    busy.value = name
    error.value = null
    try {
      return await work()
    } catch (failure: unknown) {
      error.value = catalogSyncError(failure)
      return null
    } finally {
      busy.value = null
    }
  }

  /** Links a pending entity, then reads everything again (the link may resolve its children). */
  const link = (entryId: number, variables: LinkVariables): Promise<CatalogSyncLinkResult | null> =>
    run(`link:${entryId}`, async () => {
      const data = await $gqlFetch<{ linkCatalogEntity: CatalogSyncLinkResult }>(LINK, {
        variables: { ...variables },
      })
      lastLink.value = data.linkCatalogEntity
      await load()
      return data.linkCatalogEntity
    })

  /** Takes the POS key off a product (a wrong match): it and its options wait for a manual link again. */
  const unlink = (productId: string): Promise<boolean | null> =>
    run(`unlink:${productId}`, async () => {
      const data = await $gqlFetch<{ unlinkCatalogEntity: boolean }>(UNLINK, {
        variables: { id: productId },
      })
      return data.unlinkCatalogEntity
    })

  const setVisibility = (id: string, isVisible: boolean): Promise<CatalogSyncCategory | null> =>
    run(`visibility:${id}`, async () => {
      const data = await $gqlFetch<{ setProductCategoryVisibility: CatalogSyncCategory }>(
        SET_VISIBILITY,
        { variables: { id, isVisible } },
      )
      const updated = data.setProductCategoryVisibility
      categories.value = categories.value.map((category) =>
        category.id === updated.id ? updated : category,
      )
      return updated
    })

  if (options.immediate !== false) onMounted(load)

  return {
    status,
    pending,
    categories,
    loading,
    loadFailed,
    busy,
    error,
    lastLink,
    load,
    link,
    unlink,
    setVisibility,
  }
}
