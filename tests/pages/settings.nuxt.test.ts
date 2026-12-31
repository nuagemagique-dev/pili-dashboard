// pages/settings.vue: the page loads the restaurant config and shows what the extracted settings logic computes
// (the open-days summary, the preparation time), and the mobile save bar saves the dirty sections one after the other.
// The logic itself is tested in tests/utils/settings.test.ts.
// Run: `vp test run tests/pages/settings.nuxt.test.ts`.
import type * as VueI18NModule from 'vue-i18n'
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { nextTick, ref } from 'vue'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { settle } from '../helpers/settle'

const gqlFetch = vi.hoisted(() => vi.fn())
/** The data ref of the page's restaurantConfigUpdated subscription: set it to push a config. */
const live = vi.hoisted(() => ({ config: null as { value: unknown } | null }))

mockNuxtImport('useNuxtApp', async (original) => {
  const { withGqlFetch } = await import('../helpers/gqlFetch')
  return () => withGqlFetch(original(), gqlFetch)
})
mockNuxtImport('useGqlSubscription', () => (document: string) => {
  const data = ref<unknown>(null)
  // The delivery switch has a subscription of its own.
  if (document.includes('restaurantConfigUpdated') && !document.includes('deliveryOffered')) {
    live.config = data
  }
  return { data }
})
mockNuxtImport('useIsMobile', () => () => ref(true))
mockNuxtImport('useTabBar', () => () => ({ hide: vi.fn(), show: vi.fn() }))
vi.mock('vue-i18n', async (importOriginal) => {
  const { fakeI18n } = await import('../helpers/i18n')
  return { ...(await importOriginal<typeof VueI18NModule>()), useI18n: fakeI18n }
})

const configAnswer = (query: string) =>
  query.includes('restaurantConfig')
    ? {
        restaurantConfig: {
          orderingEnabled: true,
          openingHours: {
            monday: day,
            tuesday: day,
            wednesday: day,
            thursday: null,
            friday: day,
            saturday: day,
            sunday: null,
          },
          orderingHours: null,
          preparationMinutes: 45,
        },
      }
    : { scheduleOverrides: [] }

const day = { open: '11:30', close: '14:00', dinnerOpen: '17:30', dinnerClose: '22:00' }

describe('settings page', () => {
  it('loads the config: opening-hours summary and preparation time', async () => {
    gqlFetch.mockImplementation((query: string) =>
      Promise.resolve(
        query.includes('restaurantConfig')
          ? {
              restaurantConfig: {
                orderingEnabled: true,
                openingHours: {
                  monday: day,
                  tuesday: day,
                  wednesday: day,
                  thursday: null,
                  friday: day,
                  saturday: day,
                  sunday: null,
                },
                orderingHours: null,
                preparationMinutes: 45,
              },
            }
          : { scheduleOverrides: [] },
      ),
    )
    const Page = (await import('~/pages/settings.vue')).default
    const wrapper = await mountSuspended(Page)
    await settle()
    await settle()

    const text = wrapper.text()
    expect(text).toContain('settings.mobile.daysOpen{"count":5}#5 · 11:30-14:00 · 17:30-22:00')
    expect(text).toContain('45')
  })

  it('shows no form when the config could not be read, and loads it again on demand', async () => {
    // What the form would show otherwise is a restaurant closed every day, one tap away from being saved.
    gqlFetch.mockImplementation((query: string) =>
      query.includes('restaurantConfig')
        ? Promise.reject(new Error('down'))
        : Promise.resolve(configAnswer(query)),
    )
    const Page = (await import('~/pages/settings.vue')).default
    const wrapper = await mountSuspended(Page)
    await settle()
    expect(wrapper.text()).toContain('settings.loadFailed')
    expect(wrapper.text()).not.toContain('settings.hours.title')

    gqlFetch.mockImplementation((query: string) => Promise.resolve(configAnswer(query)))
    await wrapper.find('[role="alert"] button').trigger('click')
    await settle()
    await settle()
    expect(wrapper.text()).not.toContain('settings.loadFailed')
    expect(wrapper.text()).toContain('settings.hours.title')
  })

  describe('the mobile save bar (saveAll)', () => {
    interface SettingsPageVm {
      preparationMinutes: number
      savingAll: boolean
      saveAll: () => Promise<void>
      preparationDirty: boolean
      openingHoursDirty: boolean
      orderingHoursDirty: boolean
      toggleDay: (key: string, open: boolean) => void
      toggleOrderingDay: (key: string, open: boolean) => void
      orderingEnabled: boolean
      localHours: Record<string, unknown>
      localOrderingHours: Record<string, unknown>
    }

    /** What the server pushes after any settings mutation, this page's own included. */
    const push = async (over: Record<string, unknown> = {}) => {
      const { restaurantConfig } = configAnswer('restaurantConfig')
      live.config!.value = { restaurantConfigUpdated: { ...restaurantConfig, ...over } }
      await settle()
    }

    beforeEach(() => {
      gqlFetch.mockReset()
    })

    const mountDirtyPage = async () => {
      gqlFetch.mockImplementation((query: string) => Promise.resolve(configAnswer(query)))
      const Page = (await import('~/pages/settings.vue')).default
      const wrapper = await mountSuspended(Page)
      await settle()
      await settle()
      const vm = wrapper.vm as unknown as SettingsPageVm
      vm.preparationMinutes = 50
      vm.toggleDay('thursday', true)
      vm.toggleOrderingDay('monday', true)
      await nextTick()
      gqlFetch.mockClear()
      const saveButton = () => wrapper.findAll('button').find((b) => b.text() === 'common.save')
      return { wrapper, vm, saveButton }
    }

    const operations = () =>
      gqlFetch.mock.calls.map(([query]) => /(?:mutation|query)\s+(\w+)/u.exec(query as string)?.[1])

    it('shows the save bar while a section is dirty, and saves preparation, opening hours and ordering hours in that order', async () => {
      const { vm, saveButton } = await mountDirtyPage()
      expect(vm.preparationDirty && vm.openingHoursDirty && vm.orderingHoursDirty).toBe(true)
      const button = saveButton()
      expect(button).toBeDefined()

      gqlFetch.mockResolvedValue({})
      await button!.trigger('click')
      await settle()

      expect(operations()).toEqual([
        'UpdatePreparationMinutes',
        'UpdateOpeningHours',
        'UpdateOrderingHours',
      ])
      expect(gqlFetch.mock.calls[0]![1]).toEqual({ variables: { minutes: 50 } })
      const [, openingOptions] = gqlFetch.mock.calls[1]!
      expect(openingOptions.variables.hours.thursday).toBeTruthy()
      expect(openingOptions.variables.hours.sunday).toBeNull()
      const [, orderingOptions] = gqlFetch.mock.calls[2]!
      expect(orderingOptions.variables.hours.monday).toBeTruthy()
      expect(orderingOptions.variables.hours.tuesday).toBeNull()
      expect(vm.preparationDirty || vm.openingHoursDirty || vm.orderingHoursDirty).toBe(false)
      expect(vm.savingAll).toBe(false)
    })

    it('turns both buttons off while cancel reads the server values again', async () => {
      const { wrapper, vm, saveButton } = await mountDirtyPage()
      let answer: (value: unknown) => void = () => {}
      gqlFetch.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve
        }),
      )
      const cancelButton = () =>
        wrapper.findAll('button').find((b) => b.text() === 'settings.overrides.cancel')
      await cancelButton()!.trigger('click')
      expect(cancelButton()!.attributes('disabled')).toBeDefined()
      expect(saveButton()!.attributes('disabled')).toBeDefined()

      answer(configAnswer('restaurantConfig'))
      await settle()
      expect(vm.savingAll).toBe(false)
      expect(vm.preparationMinutes).toBe(45)
    })

    it('stops at the first failure: the sections after it are not sent and stay dirty', async () => {
      const { vm } = await mountDirtyPage()
      gqlFetch.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('boom'))

      await vm.saveAll()

      expect(operations()).toEqual(['UpdatePreparationMinutes', 'UpdateOpeningHours'])
      expect(vm.preparationDirty).toBe(false)
      expect(vm.openingHoursDirty).toBe(true)
      expect(vm.orderingHoursDirty).toBe(true)
      expect(vm.savingAll).toBe(false)
    })

    it('keeps the unsaved sections when another device changes a setting', async () => {
      const { vm } = await mountDirtyPage()
      await push({ orderingEnabled: false })
      expect(vm.orderingEnabled).toBe(false)
      expect(vm.preparationMinutes).toBe(50)
      expect(vm.localHours.thursday).toBeTruthy()
      expect(vm.localOrderingHours.monday).toBeTruthy()
      expect(vm.preparationDirty && vm.openingHoursDirty && vm.orderingHoursDirty).toBe(true)
    })

    it('saves every section when the push of the first save arrives before its answer', async () => {
      const { vm } = await mountDirtyPage()
      gqlFetch.mockImplementation(async (query: string) => {
        if (query.includes('UpdatePreparationMinutes')) await push({ preparationMinutes: 50 })
        return {}
      })
      await vm.saveAll()
      expect(operations()).toEqual([
        'UpdatePreparationMinutes',
        'UpdateOpeningHours',
        'UpdateOrderingHours',
      ])
      expect(gqlFetch.mock.calls[1]![1].variables.hours.thursday).toBeTruthy()
    })

    it('takes over a pushed config where nothing is being edited, without marking it unsaved', async () => {
      gqlFetch.mockImplementation((query: string) => Promise.resolve(configAnswer(query)))
      const Page = (await import('~/pages/settings.vue')).default
      const vm = (await mountSuspended(Page)).vm as unknown as SettingsPageVm
      await settle()
      await settle()
      await push({ preparationMinutes: 20, openingHours: {}, orderingHours: { monday: day } })
      expect(vm.preparationMinutes).toBe(20)
      expect(vm.localHours.monday).toBeNull()
      expect(vm.localOrderingHours.monday).toEqual(day)
      expect(vm.preparationDirty || vm.openingHoursDirty || vm.orderingHoursDirty).toBe(false)
      await push()
      expect(vm.localOrderingHours.monday).toBeNull()
    })
  })
})
