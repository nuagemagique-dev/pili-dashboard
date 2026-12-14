// usePosLinkWebshop: the webshop order settings of the POS link (loaded on mount) and their save, with the
// HubRise conflict and the refused keys as i18n keys. The GraphQL transport is the boundary.
// Run: `vp test run tests/composables/usePosLinkWebshop.nuxt.test.ts`.
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { mockNuxtImport } from '@nuxt/test-utils/runtime'
import { makeWebshopSettings } from '../fixtures/posLink'
import { mountComposable } from '../helpers/mountComposable'
import { settle } from '../helpers/settle'

const gqlFetch = vi.hoisted(() => vi.fn())

mockNuxtImport('useNuxtApp', async (original) => {
  const { withGqlFetch } = await import('../helpers/gqlFetch')
  return () => withGqlFetch(original(), gqlFetch)
})

const { usePosLinkWebshop } = await import('~/composables/usePosLinkWebshop')

const gqlError = (code: string) => [{ message: code, extensions: { code } }]

/** Answers each operation by its name, like the backend would. */
const backend = (answers: Record<string, (variables: unknown) => unknown>) => {
  gqlFetch.mockImplementation((query: string, variables: unknown) => {
    const name = /(?:query|mutation) (\w+)/u.exec(query)?.[1] ?? ''
    const answer = answers[name]
    return answer
      ? Promise.resolve().then(() => answer(variables))
      : Promise.reject(new Error(`unexpected ${name}`))
  })
}

const mountWebshop = async () => {
  const mounted = mountComposable(() => usePosLinkWebshop())
  await settle()
  return mounted
}

beforeEach(() => {
  vi.resetAllMocks()
  backend({ PosLinkWebshopSettings: () => ({ posLinkWebshopSettings: makeWebshopSettings() }) })
})

describe('usePosLinkWebshop', () => {
  it('loads the settings when mounted, with every field the panel shows', async () => {
    const { result } = await mountWebshop()
    expect(result.loading.value).toBe(false)
    expect(result.settings.value?.enabled).toBe(false)
    const [query] = gqlFetch.mock.calls[0]!
    for (const field of [
      'since',
      'deliveryChargeKey',
      'paymentFeeChargeKey',
      'otherChargeKey',
      'effectiveDeliveryChargeKey',
      'effectivePaymentFeeChargeKey',
      'ordersWithUnkeyedCharges',
    ]) {
      expect(query).toContain(field)
    }
  })

  it('flags a failed load (an older server) and recovers on refresh', async () => {
    backend({
      PosLinkWebshopSettings: () => {
        throw new Error('Cannot query field')
      },
    })
    const { result } = await mountWebshop()
    expect(result.loadError.value).toBe(true)
    expect(result.settings.value).toBeNull()

    backend({ PosLinkWebshopSettings: () => ({ posLinkWebshopSettings: makeWebshopSettings() }) })
    const retry = result.refresh()
    expect(result.loading.value).toBe(true)
    await retry
    expect(result.loading.value).toBe(false)
    expect(result.loadError.value).toBe(false)
    expect(result.settings.value).not.toBeNull()
  })

  it('keeps the settings when the answer is empty', async () => {
    backend({ PosLinkWebshopSettings: () => null })
    const { result } = await mountWebshop()
    expect(result.settings.value).toBeNull()
    expect(result.loadError.value).toBe(false)
  })

  it('saves only what it is given and takes the server answer', async () => {
    const sent: unknown[] = []
    backend({
      PosLinkWebshopSettings: () => ({ posLinkWebshopSettings: makeWebshopSettings() }),
      UpdatePosLinkWebshopSettings: (variables) => {
        sent.push(variables)
        return {
          updatePosLinkWebshopSettings: makeWebshopSettings({
            enabled: true,
            since: '2026-12-14T10:00:00Z',
          }),
        }
      },
    })
    const { result } = await mountWebshop()
    expect(await result.save({ enabled: true })).toBe(true)
    expect(sent).toEqual([{ variables: { input: { enabled: true } } }])
    expect(result.settings.value?.since).toBe('2026-12-14T10:00:00Z')
    expect(result.saveError.value).toBe('')
  })

  it('names the HubRise conflict and keeps the settings', async () => {
    const { result } = await mountWebshop()
    gqlFetch.mockRejectedValueOnce(gqlError('HUBRISE_RELAY_CONFLICT'))
    expect(await result.save({ enabled: true })).toBe(false)
    expect(result.saveError.value).toBe('posLink.webshop.errors.relayConflict')
    expect(result.settings.value?.enabled).toBe(false)
  })
})
