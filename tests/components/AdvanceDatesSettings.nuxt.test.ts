// components/AdvanceDatesSettings.vue: lists the dates open to orders in advance, adds, changes and removes them.
// Run: `vp test run tests/components/AdvanceDatesSettings.nuxt.test.ts`.
import type * as VueI18NModule from 'vue-i18n'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { settle } from '../helpers/settle'
import AdvanceDatesSettings from '~/components/AdvanceDatesSettings.vue'
import { advanceOpeningDate, isValidAdvanceDays } from '~/utils/advanceDates'

const gqlFetch = vi.hoisted(() => vi.fn())
mockNuxtImport('useNuxtApp', async (original) => {
  const { withGqlFetch } = await import('../helpers/gqlFetch')
  return () => withGqlFetch(original(), gqlFetch)
})
mockNuxtImport('useIsMobile', () => () => ref(false))
vi.mock('vue-i18n', async (importOriginal) => {
  const { fakeI18n } = await import('../helpers/i18n')
  return { ...(await importOriginal<typeof VueI18NModule>()), useI18n: fakeI18n }
})

const eve = { date: '2026-12-31', daysInAdvance: 3, note: 'Réveillon' }
const sent = (name: string) =>
  gqlFetch.mock.calls
    .filter(([query]) => String(query).includes(`mutation ${name}`))
    .map(([, options]) => (options as { variables: unknown }).variables)
const field = (type: string) =>
  document.querySelector<HTMLInputElement>(`form input[type=${type}]`)!
const fill = (type: string, value: string) => {
  field(type).value = value
  field(type).dispatchEvent(new Event('input'))
}
const submit = async () => {
  document.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
  await settle()
}

describe('AdvanceDatesSettings', () => {
  let wrapper: Awaited<ReturnType<typeof mountSuspended>>
  beforeEach(async () => {
    gqlFetch.mockReset()
    gqlFetch.mockResolvedValue({ advanceOrderDates: [eve] })
    wrapper = await mountSuspended(AdvanceDatesSettings)
    await settle()
  })
  afterEach(() => {
    wrapper.unmount()
    vi.unstubAllGlobals()
  })

  it('shows each date with the day its orders open', () => {
    expect(wrapper.text()).toContain('jeudi 31 décembre 2026')
    expect(wrapper.text()).toContain('lundi 28 décembre 2026')
    expect(wrapper.text()).toContain('Réveillon')
  })

  it('adds a date', async () => {
    await wrapper.get('[data-testid=advance-date-add]').trigger('click')
    await settle()
    fill('date', '2027-02-14')
    fill('number', '7')
    await submit()
    expect(sent('UpsertAdvanceOrderDate')).toEqual([
      { input: { date: '2027-02-14', daysInAdvance: 7, note: null } },
    ])
  })

  it('sends nothing for a number of days the API refuses', async () => {
    await wrapper.get('[data-testid=advance-date-add]').trigger('click')
    await settle()
    for (const days of ['0', '61', '1.5', '']) {
      fill('number', days)
      await submit()
    }
    expect(sent('UpsertAdvanceOrderDate')).toEqual([])
  })

  it('changes the days of a date, not the date itself', async () => {
    await wrapper.get('li button').trigger('click')
    await settle()
    expect(field('date').disabled).toBe(true)
    fill('number', '5')
    await submit()
    expect(sent('UpsertAdvanceOrderDate')).toEqual([{ input: { ...eve, daysInAdvance: 5 } }])
  })

  it('removes a date once confirmed', async () => {
    const remove = () => wrapper.findAll('li button')[1]!.trigger('click')
    vi.stubGlobal('confirm', () => false)
    await remove()
    expect(sent('DeleteAdvanceOrderDate')).toEqual([])
    vi.stubGlobal('confirm', () => true)
    await remove()
    await settle()
    expect(sent('DeleteAdvanceOrderDate')).toEqual([{ date: '2026-12-31' }])
  })
})

it('counts the opening day across a month and a year', () => {
  expect(advanceOpeningDate('2027-01-02', 3)).toBe('2026-12-30')
  expect(advanceOpeningDate('2027-02-14', 14)).toBe('2027-01-31')
  expect(isValidAdvanceDays(1) && isValidAdvanceDays(60)).toBe(true)
})
