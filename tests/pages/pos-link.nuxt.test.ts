// pages/pos-link.vue: the webshop orders panel (loaded on its own, saved through updatePosLinkWebshopSettings), the
// POS keys list (status, last used), the create dialog that shows the key once and forgets it
// when it closes, the revoke flow behind its confirmation, and the admin gate.
// Run: `vp test run tests/pages/pos-link.nuxt.test.ts`.
import type * as VueI18NModule from 'vue-i18n'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { nextTick, ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import type { User } from '~/types'
import type { PosLinkToken } from '~/utils/posLink'
import { makeWebshopSettings } from '../fixtures/posLink'
import { bodyText } from '../helpers/dom'
import { settle } from '../helpers/settle'

const gqlFetch = vi.hoisted(() => vi.fn())
const navigateTo = vi.hoisted(() => vi.fn())

mockNuxtImport('useNuxtApp', async (original) => {
  const { withGqlFetch } = await import('../helpers/gqlFetch')
  return () => withGqlFetch(original(), gqlFetch)
})
mockNuxtImport('navigateTo', () => navigateTo)
mockNuxtImport('useIsMobile', () => () => ref(false))
vi.mock('vue-i18n', async (importOriginal) => {
  const { fakeI18n } = await import('../helpers/i18n')
  return { ...(await importOriginal<typeof VueI18NModule>()), useI18n: fakeI18n }
})

const active: PosLinkToken = {
  id: 't-1',
  label: 'Comptoir',
  createdAt: '2026-11-01T10:00:00Z',
  lastUsedAt: null,
  revokedAt: null,
}
const revoked: PosLinkToken = {
  id: 't-2',
  label: 'Ancien',
  createdAt: '2026-10-01T10:00:00Z',
  lastUsedAt: '2026-10-20T10:00:00Z',
  revokedAt: '2026-10-21T10:00:00Z',
}
const SECRET = 'pili_pos_secret-value'

interface PosLinkPageVm {
  showAdd: boolean
  revokeTarget: PosLinkToken | null
  confirmRevoke: () => Promise<void>
  createToken: (label: string) => Promise<boolean>
  created: { token: string } | null
}

const setUser = (isAdmin: boolean) => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only isAdmin matters to the page
  useAuthStore().setUser({ id: 'u-1', email: 'admin@example.test', isAdmin } as User)
}

// Compiled once at load: the first mount would otherwise eat the test timeout.
const Page = (await import('~/pages/pos-link.vue')).default

const mountPage = async () => {
  const wrapper = await mountSuspended(Page)
  await settle()
  return { wrapper, vm: wrapper.vm as unknown as PosLinkPageVm }
}

const operations = () =>
  gqlFetch.mock.calls.map(([query]) => /(?:query|mutation) (\w+)/u.exec(String(query))?.[1])

let list: PosLinkToken[] = []
let webshopFails = false

beforeEach(() => {
  vi.resetAllMocks()
  setUser(true)
  list = [active, revoked]
  webshopFails = false
  gqlFetch.mockImplementation((query: string, options?: { variables?: { input?: object } }) => {
    if (query.includes('updatePosLinkWebshopSettings')) {
      return Promise.resolve({
        updatePosLinkWebshopSettings: makeWebshopSettings({
          ...options?.variables?.input,
          since: '2026-12-14T10:00:00Z',
        }),
      })
    }
    if (query.includes('posLinkWebshopSettings')) {
      return webshopFails
        ? Promise.reject(new Error('offline'))
        : Promise.resolve({ posLinkWebshopSettings: makeWebshopSettings() })
    }
    if (query.includes('revokePosLinkToken')) {
      list = list.map((tk) => (tk.id === 't-1' ? { ...tk, revokedAt: '2026-11-03T12:00:00Z' } : tk))
      return Promise.resolve({ revokePosLinkToken: true })
    }
    if (query.includes('createPosLinkToken')) {
      const made = { ...active, id: 't-3', label: 'Bar', createdAt: '2026-12-14T08:00:00Z' }
      list = [made, ...list]
      return Promise.resolve({ createPosLinkToken: { token: SECRET, posLinkToken: made } })
    }
    return Promise.resolve({ posLinkTokens: list })
  })
})

describe('POS keys page', () => {
  it('lists each key with its status and last use', async () => {
    const { wrapper } = await mountPage()
    const rows = wrapper.findAll('[data-testid="pos-link-row"]')
    expect(rows).toHaveLength(2)
    expect(rows[0]!.text()).toContain('Comptoir')
    expect(rows[0]!.text()).toContain('posLink.status.active')
    expect(rows[0]!.text()).toContain('posLink.neverUsed')
    expect(rows[0]!.text()).toContain('posLink.revoke.button')
    expect(rows[1]!.text()).toContain('posLink.status.revoked')
    expect(rows[1]!.text()).toContain('posLink.lastUsed')
    expect(rows[1]!.text()).not.toContain('posLink.revoke.button')
    expect(wrapper.text()).not.toContain(SECRET)
    expect(navigateTo).not.toHaveBeenCalled()
  })

  it('shows the empty state', async () => {
    list = []
    const { wrapper } = await mountPage()
    expect(wrapper.text()).toContain('posLink.empty')
  })

  it('asks before revoking, then shows the key revoked', async () => {
    const { wrapper, vm } = await mountPage()
    const revokeButton = wrapper
      .findAll('[data-testid="pos-link-row"] button')
      .find((b) => b.text().includes('posLink.revoke.button'))!
    await revokeButton.trigger('click')
    expect(vm.revokeTarget?.id).toBe('t-1')
    expect(operations()).not.toContain('RevokePosLinkToken')

    await vm.confirmRevoke()
    await settle()
    expect(operations()).toContain('RevokePosLinkToken')
    expect(vm.revokeTarget).toBeNull()
    const rows = wrapper.findAll('[data-testid="pos-link-row"]')
    expect(rows.every((row) => !row.text().includes('posLink.revoke.button'))).toBe(true)
  })

  it('keeps the new key only while the dialog is open', async () => {
    const { wrapper, vm } = await mountPage()
    vm.showAdd = true
    await nextTick()
    expect(await vm.createToken('Bar')).toBe(true)
    await settle()
    expect(vm.created?.token).toBe(SECRET)
    expect(wrapper.findAll('[data-testid="pos-link-row"]')).toHaveLength(3)
    // The dialog (teleported to the body) shows the key and the pos.json addresses, and cannot be closed by accident.
    expect(bodyText()).toContain(SECRET)
    expect(bodyText()).toContain('/pos/v1/exports')
    const modal = wrapper
      .findAllComponents({ name: 'UModal' })
      .find((m) => m.props('open') === true)
    expect(modal?.props('dismissible')).toBe(false)
    expect(modal?.props('close')).toBe(false)

    vm.showAdd = false
    await nextTick()
    await settle()
    expect(vm.created).toBeNull()
    expect(bodyText()).not.toContain(SECRET)
  })

  it('shows the webshop orders panel and saves the switch', async () => {
    const { wrapper } = await mountPage()
    const panel = wrapper.find('[data-testid="pos-link-webshop"]')
    expect(panel.text()).toContain('posLink.webshop.phase.off')
    wrapper.findComponent({ name: 'USwitch' }).vm.$emit('update:modelValue', true)
    await settle()
    expect(operations()).toContain('UpdatePosLinkWebshopSettings')
    expect(wrapper.find('[data-testid="pos-link-webshop-phase"]').text()).toBe(
      'posLink.webshop.phase.attention',
    )
    expect(wrapper.find('[data-testid="pos-link-webshop-since"]').text()).toContain(
      'posLink.webshop.since',
    )
  })

  it('keeps the keys usable when the webshop settings fail to load, and retries', async () => {
    webshopFails = true
    const { wrapper } = await mountPage()
    expect(wrapper.text()).toContain('posLink.webshop.loadFailed')
    expect(wrapper.findAll('[data-testid="pos-link-row"]')).toHaveLength(2)
    webshopFails = false
    await wrapper.find('[data-testid="pos-link-webshop-retry"]').trigger('click')
    await settle()
    expect(wrapper.find('[data-testid="pos-link-webshop"]').exists()).toBe(true)
  })

  it('sends anyone but an admin back to the orders', async () => {
    setUser(false)
    await mountPage()
    expect(navigateTo).toHaveBeenCalledWith(expect.stringContaining('/orders'), { replace: true })
  })
})
