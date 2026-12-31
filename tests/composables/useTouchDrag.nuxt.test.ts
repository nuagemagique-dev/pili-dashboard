// useTouchDrag: a long press lifts an item, a shorter touch stays a tap or a scroll. The touch events of the document
// are the boundary.
// Run: `vp test run tests/composables/useTouchDrag.nuxt.test.ts`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import { LONG_PRESS_MS, useTouchDrag } from '~/composables/useTouchDrag'
import { mountComposable } from '../helpers/mountComposable'

type Point = [x: number, y: number]

const touchEvent = (type: string, ...points: Point[]) => {
  const touches = points.map(([clientX, clientY]) => ({ clientX, clientY }))
  return Object.assign(new Event(type, { cancelable: true }), {
    touches: type === 'touchend' ? [] : touches,
    changedTouches: touches,
  }) as unknown as TouchEvent
}
/** Sends the event to the document; true when the page kept the browser from scrolling or clicking. */
const send = (type: string, ...points: Point[]): boolean =>
  !document.dispatchEvent(touchEvent(type, ...points))

const setup = () => {
  const handlers = { onStart: vi.fn(), onMove: vi.fn(), onDrop: vi.fn(), onEnd: vi.fn() }
  const { result, unmount } = mountComposable(() => useTouchDrag<string>(handlers))
  const press = (...points: Point[]) => {
    result.touchStart(touchEvent('touchstart', ...points), 'card')
  }
  return { ...handlers, press, unmount }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('useTouchDrag', () => {
  it('lifts the item after a long press, follows the finger and drops it', () => {
    const { press, onStart, onMove, onDrop, onEnd } = setup()
    press([10, 10])
    vi.advanceTimersByTime(LONG_PRESS_MS)
    expect(onStart).toHaveBeenCalledExactlyOnceWith('card')

    expect(send('touchmove', [200, 30])).toBe(true)
    expect(onMove).toHaveBeenCalledExactlyOnceWith(200, 30)

    // Prevented: no click follows, so the item does not open.
    expect(send('touchend', [210, 30])).toBe(true)
    expect(onDrop).toHaveBeenCalledExactlyOnceWith('card', 210, 30)
    expect(onEnd).toHaveBeenCalledOnce()
  })

  it('leaves a tap alone', () => {
    const { press, onStart, onDrop } = setup()
    press([10, 10])
    vi.advanceTimersByTime(LONG_PRESS_MS - 1)
    expect(send('touchend', [10, 10])).toBe(false)
    vi.advanceTimersByTime(LONG_PRESS_MS)
    expect(onStart).not.toHaveBeenCalled()
    expect(onDrop).not.toHaveBeenCalled()
  })

  it('leaves a swipe to the browser, so the page scrolls', () => {
    const { press, onStart } = setup()
    press([10, 100])
    expect(send('touchmove', [10, 60])).toBe(false)
    vi.advanceTimersByTime(LONG_PRESS_MS)
    expect(send('touchmove', [10, 20])).toBe(false)
    expect(onStart).not.toHaveBeenCalled()
  })

  it('still lifts under a finger that trembles', () => {
    const { press, onStart } = setup()
    press([10, 10])
    send('touchmove', [14, 13])
    vi.advanceTimersByTime(LONG_PRESS_MS)
    expect(onStart).toHaveBeenCalledOnce()
  })

  it('drops nothing when the browser takes the touch away', () => {
    const { press, onDrop, onEnd } = setup()
    press([10, 10])
    vi.advanceTimersByTime(LONG_PRESS_MS)
    send('touchcancel', [300, 10])
    expect(onDrop).not.toHaveBeenCalled()
    expect(onEnd).toHaveBeenCalledOnce()
  })

  it('ignores a touch with two fingers', () => {
    const { press, onStart } = setup()
    press([10, 10], [90, 90])
    vi.advanceTimersByTime(LONG_PRESS_MS)
    expect(onStart).not.toHaveBeenCalled()
  })

  it('stops when the page is left', () => {
    const { press, onStart, unmount } = setup()
    press([10, 10])
    unmount()
    vi.advanceTimersByTime(LONG_PRESS_MS)
    expect(onStart).not.toHaveBeenCalled()
  })
})
