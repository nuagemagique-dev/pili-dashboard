// components/posLink/WebshopPanel.vue: the switch that sends the webshop orders to the POS, its phase and date,
// the warning for orders held for a fee with no POS item, and the charge key form (the key each fee gets now,
// only the changed keys saved, the keys the server refuses blocked).
// Run: `vp test run tests/components/PosLinkWebshopPanel.nuxt.test.ts`.
import type * as VueI18NModule from 'vue-i18n'
import { describe, expect, it, vi } from 'vite-plus/test'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import WebshopPanel from '~/components/posLink/WebshopPanel.vue'
import type { PosLinkWebshopSettings } from '~/utils/posLink'
import { makeWebshopSettings } from '../fixtures/posLink'

vi.mock('vue-i18n', async (importOriginal) => {
  const { fakeI18n } = await import('../helpers/i18n')
  return { ...(await importOriginal<typeof VueI18NModule>()), useI18n: fakeI18n }
})

const mountPanel = (
  settings: PosLinkWebshopSettings = makeWebshopSettings(),
  extra: { saving?: boolean; error?: string } = {},
) => mountSuspended(WebshopPanel, { props: { settings, ...extra } })

const input = (wrapper: Awaited<ReturnType<typeof mountPanel>>, field: string) =>
  wrapper.find(`input[data-field="${field}"]`)

describe('PosLinkWebshopPanel', () => {
  it('is off by default and says what turning it on sends', async () => {
    const wrapper = await mountPanel()
    expect(wrapper.find('[data-testid="pos-link-webshop-phase"]').text()).toBe(
      'posLink.webshop.phase.off',
    )
    expect(wrapper.find('[data-testid="pos-link-webshop-since"]').text()).toBe(
      'posLink.webshop.offHint',
    )
    expect(wrapper.find('[data-testid="pos-link-webshop-unkeyed"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="pos-link-webshop-save"]').exists()).toBe(false)
  })

  it('emits the switch alone', async () => {
    const wrapper = await mountPanel()
    wrapper.findComponent({ name: 'USwitch' }).vm.$emit('update:modelValue', true)
    expect(wrapper.emitted('save')).toEqual([[{ enabled: true }]])
  })

  it('shows since when it is on, and the orders held for review', async () => {
    const wrapper = await mountPanel(
      makeWebshopSettings({
        enabled: true,
        since: '2026-12-01T09:00:00Z',
        effectivePaymentFeeChargeKey: 'FEE',
        ordersWithUnkeyedCharges: 3,
      }),
      { error: 'posLink.webshop.errors.relayConflict' },
    )
    expect(wrapper.find('[data-testid="pos-link-webshop-phase"]').text()).toBe(
      'posLink.webshop.phase.attention',
    )
    expect(wrapper.find('[data-testid="pos-link-webshop-since"]').text()).toContain(
      'posLink.webshop.since',
    )
    expect(wrapper.find('[data-testid="pos-link-webshop-unkeyed"]').text()).toContain('"count":3')
    expect(wrapper.find('[role="alert"]').text()).toBe('posLink.webshop.errors.relayConflict')
  })

  it('says which key each fee gets now', async () => {
    const wrapper = await mountPanel()
    expect(wrapper.find('[data-effective="deliveryChargeKey"]').text()).toBe(
      'posLink.webshop.charges.effective{"key":"LIVRAISON"}',
    )
    expect(wrapper.find('[data-effective="paymentFeeChargeKey"]').text()).toBe(
      'posLink.webshop.charges.noEffective',
    )
    expect(wrapper.find('[data-effective="otherChargeKey"]').text()).toBe(
      'posLink.webshop.charges.otherChargeKey.hint',
    )
  })

  it('saves the changed keys only', async () => {
    const wrapper = await mountPanel(makeWebshopSettings({ otherChargeKey: 'AUTRE' }))
    await input(wrapper, 'paymentFeeChargeKey').setValue(' FEE ')
    await input(wrapper, 'otherChargeKey').setValue('')
    await wrapper.find('[data-testid="pos-link-webshop-save"]').trigger('click')
    expect(wrapper.emitted('save')).toEqual([[{ paymentFeeChargeKey: 'FEE', otherChargeKey: '' }]])
  })

  it('blocks a key the server would refuse', async () => {
    const wrapper = await mountPanel()
    await input(wrapper, 'deliveryChargeKey').setValue('a\u0000b')
    expect(wrapper.text()).toContain('posLink.webshop.errors.keyInvalid')
    const save = wrapper.find('[data-testid="pos-link-webshop-save"]')
    expect(save.attributes('disabled')).toBeDefined()
    await save.trigger('click')
    expect(wrapper.emitted('save')).toBeUndefined()
  })

  it('follows the server for the keys not touched', async () => {
    const wrapper = await mountPanel()
    await input(wrapper, 'paymentFeeChargeKey').setValue('MINE')
    await wrapper.setProps({
      settings: makeWebshopSettings({ deliveryChargeKey: 'DEL', paymentFeeChargeKey: 'OTHER' }),
      saving: true,
    })
    expect((input(wrapper, 'deliveryChargeKey').element as HTMLInputElement).value).toBe('DEL')
    expect((input(wrapper, 'paymentFeeChargeKey').element as HTMLInputElement).value).toBe('MINE')
    await wrapper.setProps({ saving: false })
    expect(wrapper.find('[data-testid="pos-link-webshop-save"]').exists()).toBe(true)
  })
})
