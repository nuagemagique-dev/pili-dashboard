import { onScopeDispose, ref, shallowRef, watch, type Ref, type ShallowRef } from 'vue'
import { onNotice, type Notice } from '@/lib/live'

const cache = new Map<string, unknown>()
export const forgetAll = (): void => cache.clear()

/** An answer older than this is asked again when the page comes back on screen. */
const STALE_MS = 30_000

export interface Query<T> {
  data: ShallowRef<T | null>
  error: Ref<unknown>
  reload: () => Promise<void>
}

/**
 * The answer to a question, kept up to date: the last answer to the same key shows at once, then the new one. It is
 * asked again on the live notices given and when the page comes back on screen. A failure keeps the last answer.
 */
export const useQuery = <T>(
  key: () => string,
  load: () => Promise<T>,
  notices: readonly Notice[] = [],
): Query<T> => {
  const data = shallowRef<T | null>(null)
  const error = ref<unknown>(null)
  let asked = 0
  let answeredAt = 0

  const reload = async (): Promise<void> => {
    const turn = ++asked
    const wanted = key()
    try {
      const answer = await load()
      cache.set(wanted, answer)
      if (turn !== asked) return
      data.value = answer
      error.value = null
      answeredAt = Date.now()
    } catch (reason) {
      if (turn === asked) error.value = reason
    }
  }

  watch(
    key,
    (wanted) => {
      data.value = (cache.get(wanted) as T | undefined) ?? null
      error.value = null
      void reload()
    },
    { immediate: true },
  )

  // Several notices come together (an order and its status): one question answers them all.
  let soon: ReturnType<typeof setTimeout> | undefined
  onNotice(notices, () => {
    clearTimeout(soon)
    soon = setTimeout(() => void reload(), 250)
  })
  const back = (): void => {
    if (!document.hidden && Date.now() - answeredAt > STALE_MS) void reload()
  }
  document.addEventListener('visibilitychange', back)
  onScopeDispose(() => {
    asked++
    clearTimeout(soon)
    document.removeEventListener('visibilitychange', back)
  })
  return { data, error, reload }
}
