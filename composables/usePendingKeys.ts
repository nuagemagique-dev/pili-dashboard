import { ref } from 'vue'

/**
 * Tracks actions that run per row (a product switch, an order card): each key is pending on its own, so the end of one
 * action does not free the button of another. A key that is already pending is not run a second time.
 */
export function usePendingKeys() {
  const keys = ref<ReadonlySet<string>>(new Set())

  const isPending = (key: string): boolean => keys.value.has(key)

  /** Runs `work` unless `key` is already pending; resolves to undefined when it was skipped. */
  const run = async <T>(key: string, work: () => Promise<T>): Promise<T | undefined> => {
    if (keys.value.has(key)) return undefined
    keys.value = new Set([...keys.value, key])
    try {
      return await work()
    } finally {
      keys.value = new Set([...keys.value].filter((pending) => pending !== key))
    }
  }

  return { isPending, run }
}
