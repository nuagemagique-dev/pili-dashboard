// useDeliveryStatus: whether deliveries are on, asked apart from the rest of the config so that an API without these
// fields only hides the switch. The GraphQL transport and the subscription are the boundaries.
// Run: `vp test run tests/composables/useDeliveryStatus.nuxt.test.ts`.
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { nextTick, ref } from 'vue'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { clearNuxtState } from '#imports'
import { mountComposable } from '../helpers/mountComposable'
import { settle } from '../helpers/settle'

const gqlFetch = vi.hoisted(() => vi.fn())
const subscription = vi.hoisted(() => ({
  data: null as null | { value: unknown },
  calls: [] as unknown[][],
}))

mockNuxtImport('useNuxtApp', async (original) => {
  const { withGqlFetch } = await import('../helpers/gqlFetch')
  return () => withGqlFetch(original(), gqlFetch)
})
mockNuxtImport('useGqlSubscription', () => (...args: unknown[]) => {
  subscription.calls.push(args)
  return { data: subscription.data }
})

const { useDeliveryStatus } = await import('~/composables/useDeliveryStatus')

const mountStatus = async () => {
  const mounted = mountComposable(() => useDeliveryStatus())
  await settle()
  return mounted
}

beforeEach(() => {
  vi.resetAllMocks()
  subscription.calls.length = 0
  subscription.data = ref<unknown>(undefined)
  clearNuxtState('pili-delivery-enabled') // the composable's own initial value (null) applies
  gqlFetch.mockResolvedValue({ restaurantConfig: { deliveryEnabled: true, deliveryOffered: true } })
})

describe('loading', () => {
  it('loads the current setting when mounted', async () => {
    const { result } = await mountStatus()
    expect(gqlFetch).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('deliveryOffered'))
    expect(result.enabled.value).toBe(true)
  })

  it('stays null (no switch) for a takeaway-only restaurant', async () => {
    gqlFetch.mockResolvedValue({
      restaurantConfig: { deliveryEnabled: true, deliveryOffered: false },
    })
    const { result } = await mountStatus()
    expect(result.enabled.value).toBeNull()
  })

  it('stays null, without an error, when the API does not know the fields yet', async () => {
    gqlFetch.mockRejectedValue(new Error('Cannot query field "deliveryEnabled"'))
    const { result } = await mountStatus()
    expect(result.enabled.value).toBeNull()
  })
})

describe('setEnabled', () => {
  it('sends the new value, then shows it', async () => {
    const { result } = await mountStatus()
    gqlFetch.mockResolvedValue({ updateDeliveryEnabled: { deliveryEnabled: false } })

    await result.setEnabled(false)

    expect(gqlFetch).toHaveBeenLastCalledWith(expect.stringContaining('updateDeliveryEnabled'), {
      variables: { enabled: false },
    })
    expect(result.enabled.value).toBe(false)
    expect(result.updating.value).toBe(false)
  })

  it('keeps the old value and surfaces the error when the request fails', async () => {
    const { result } = await mountStatus()
    gqlFetch.mockRejectedValue(new Error('forbidden'))
    await expect(result.setEnabled(false)).rejects.toThrow('forbidden')
    expect(result.enabled.value).toBe(true)
    expect(result.updating.value).toBe(false)
  })
})

it("follows another device's change", async () => {
  const { result } = await mountStatus()
  subscription.data!.value = {
    restaurantConfigUpdated: { deliveryEnabled: false, deliveryOffered: true },
  }
  await nextTick()
  expect(result.enabled.value).toBe(false)
})
