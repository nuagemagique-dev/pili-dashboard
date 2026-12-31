import { onScopeDispose } from 'vue'

/** How long a finger rests on an item before it lifts it: a shorter touch taps or scrolls, as anywhere else. */
export const LONG_PRESS_MS = 300
/** A finger that moved further than this before then is scrolling. */
const SLOP_PX = 10

export interface TouchDragHandlers<T> {
  onStart: (item: T) => void
  onMove: (x: number, y: number) => void
  onDrop: (item: T, x: number, y: number) => void
  /** The drag is over, dropped or not. */
  onEnd: () => void
}

/**
 * Drag and drop with a finger: a long press lifts the item. Before that the page scrolls and the tap opens the item.
 * Bind `touchStart` to the item's `touchstart`.
 */
export function useTouchDrag<T>({ onStart, onMove, onDrop, onEnd }: TouchDragHandlers<T>) {
  let timer: ReturnType<typeof setTimeout> | undefined
  let from = { x: 0, y: 0 }
  let lifted: { item: T } | null = null

  const stop = () => {
    clearTimeout(timer)
    document.removeEventListener('touchmove', move)
    document.removeEventListener('touchend', end)
    document.removeEventListener('touchcancel', stop)
    document.removeEventListener('contextmenu', noMenu)
    if (!lifted) return
    lifted = null
    onEnd()
  }

  const move = (event: TouchEvent) => {
    const [touch] = event.touches
    if (!touch) return
    if (lifted) {
      event.preventDefault()
      onMove(touch.clientX, touch.clientY)
    } else if (Math.hypot(touch.clientX - from.x, touch.clientY - from.y) > SLOP_PX) stop()
  }

  const end = (event: TouchEvent) => {
    const [touch] = event.changedTouches
    if (lifted && touch) {
      // No click follows: releasing the item does not open it.
      if (event.cancelable) event.preventDefault()
      onDrop(lifted.item, touch.clientX, touch.clientY)
    }
    stop()
  }

  const noMenu = (event: Event) => {
    event.preventDefault()
  }

  const touchStart = (event: TouchEvent, item: T) => {
    stop()
    const [touch] = event.touches
    // A second finger zooms or scrolls.
    if (!touch || event.touches.length > 1) return
    from = { x: touch.clientX, y: touch.clientY }
    timer = setTimeout(() => {
      lifted = { item }
      navigator.vibrate?.(30)
      onStart(item)
    }, LONG_PRESS_MS)
    // Not passive: a lifted item keeps the page from scrolling.
    document.addEventListener('touchmove', move, { passive: false })
    document.addEventListener('touchend', end, { passive: false })
    document.addEventListener('touchcancel', stop)
    document.addEventListener('contextmenu', noMenu)
  }

  onScopeDispose(stop)
  return { touchStart }
}
