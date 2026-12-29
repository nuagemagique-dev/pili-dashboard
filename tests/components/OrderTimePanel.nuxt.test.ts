// The ready time of the open order: picked when it is new, changed at once when it is accepted, read-only when closed.
import type * as VueI18NModule from 'vue-i18n'
import { describe, expect, it, vi } from 'vite-plus/test'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { makeOrder } from '../fixtures/dashboard'

vi.mock('vue-i18n', async (importOriginal) => {
  const { fakeI18n } = await import('../helpers/i18n')
  return { ...(await importOriginal<typeof VueI18NModule>()), useI18n: fakeI18n }
})
const Panel = (await import('~/components/OrderTimePanel.vue')).default

const NOW = new Date('2026-10-04T12:00:00.000Z')
const mount = (order: Parameters<typeof makeOrder>[0], exactTime: string | null = null) =>
  mountSuspended(Panel, { props: { order: makeOrder(order), now: NOW, minutes: 30, exactTime } })
type Wrapper = Awaited<ReturnType<typeof mount>>
const button = (wrapper: Wrapper, text: string) =>
  wrapper.findAll('button').find((b) => b.text().includes(text))
const readyAt = (wrapper: Wrapper) => wrapper.get('[data-testid="ready-at"]').text()
const type = async (wrapper: Wrapper, time: string) => {
  await button(wrapper, 'common.edit')!.trigger('click')
  await wrapper.get('input[type="time"]').setValue(time)
  await wrapper.get('form').trigger('submit')
}

describe('OrderTimePanel', () => {
  it('new order: a duration, or an exact time', async () => {
    const wrapper = await mount({})
    expect(readyAt(wrapper)).toBe('14:30')
    await wrapper.findAll('[role="radio"]')[0]!.trigger('click')
    expect(wrapper.emitted('update:minutes')).toEqual([[20]])
    await type(wrapper, '14:47')
    expect(wrapper.emitted('update:exactTime')).toEqual([['14:47']])
    expect(wrapper.emitted('set')).toBeUndefined()
    expect(readyAt(await mount({}, '14:47'))).toBe('14:47')
  })

  it('pre-order: the time asked for, without durations', async () => {
    const wrapper = await mount({ preferredReadyTime: '2026-10-04T17:30:00.000Z' })
    expect(readyAt(wrapper)).toBe('19:30')
    expect(wrapper.find('[role="radio"]').exists()).toBe(false)
  })

  it('accepted order: minutes more, or an exact time, both saved at once', async () => {
    const wrapper = await mount({
      status: 'PREPARING',
      estimatedReadyTime: '2026-10-04T12:20:00.000Z',
    })
    expect(readyAt(wrapper)).toBe('14:20')
    await button(wrapper, '+10')!.trigger('click')
    expect(wrapper.emitted('add')).toEqual([[10]])
    await type(wrapper, '14:55')
    expect(wrapper.emitted('set')).toEqual([['14:55']])
  })

  it('accepted order without an estimate: the clock starts at now', async () => {
    const wrapper = await mount({ status: 'PREPARING' })
    expect(readyAt(wrapper)).toBe('-')
    await button(wrapper, 'common.edit')!.trigger('click')
    expect(wrapper.get<HTMLInputElement>('input').element.value).toBe('14:00')
  })

  it('closed order: nothing to change', async () => {
    expect((await mount({ status: 'DELIVERED' })).findAll('button')).toHaveLength(0)
  })
})
