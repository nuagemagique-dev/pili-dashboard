// DeliverySwitch: stops the deliveries alone; nothing for a takeaway-only restaurant or an API without the setting.
// Run: `vp test run tests/components/DeliverySwitch.nuxt.test.ts`.
import type * as VueI18NModule from 'vue-i18n'
import { beforeEach, expect, it, vi } from 'vite-plus/test'
import { ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { clearNuxtState } from '#imports'
import { settle } from '../helpers/settle'

const gqlFetch = vi.hoisted(() => vi.fn())

mockNuxtImport('useNuxtApp', async (original) => {
  const { withGqlFetch } = await import('../helpers/gqlFetch')
  return () => withGqlFetch(original(), gqlFetch)
})
mockNuxtImport('useGqlSubscription', () => () => ({ data: ref<unknown>(null) }))
vi.mock('vue-i18n', async (importOriginal) => {
  const { fakeI18n } = await import('../helpers/i18n')
  return { ...(await importOriginal<typeof VueI18NModule>()), useI18n: fakeI18n }
})

const mountSwitch = async () => {
  const DeliverySwitch = (await import('~/components/DeliverySwitch.vue')).default
  const wrapper = await mountSuspended(DeliverySwitch)
  await settle()
  return wrapper
}

beforeEach(() => {
  gqlFetch.mockReset()
  clearNuxtState('pili-delivery-enabled')
})

it('stops the deliveries and says that pickup goes on', async () => {
  gqlFetch.mockResolvedValue({ restaurantConfig: { deliveryEnabled: true, deliveryOffered: true } })
  const wrapper = await mountSwitch()
  const toggle = wrapper.get('[role="switch"]')
  expect(toggle.attributes('aria-checked')).toBe('true')

  await toggle.trigger('click')
  await settle()

  expect(gqlFetch).toHaveBeenLastCalledWith(expect.stringContaining('updateDeliveryEnabled'), {
    variables: { enabled: false },
  })
  expect(toggle.attributes('aria-checked')).toBe('false')
  expect(wrapper.text()).toContain('settings.delivery.stopped')
})

it('stays on when the change is refused', async () => {
  gqlFetch.mockResolvedValue({ restaurantConfig: { deliveryEnabled: true, deliveryOffered: true } })
  const wrapper = await mountSwitch()
  gqlFetch.mockRejectedValue(new Error('forbidden'))
  await wrapper.get('[role="switch"]').trigger('click')
  await settle()
  expect(wrapper.get('[role="switch"]').attributes('aria-checked')).toBe('true')
})

it('shows nothing when the API does not know the setting', async () => {
  gqlFetch.mockRejectedValue(new Error('Cannot query field "deliveryEnabled"'))
  const wrapper = await mountSwitch()
  expect(wrapper.find('[role="switch"]').exists()).toBe(false)
})
