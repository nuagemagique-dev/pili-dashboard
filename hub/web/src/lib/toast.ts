import { ref } from 'vue'
import { codeOf } from '@/lib/http'
import { t } from '@/lib/i18n'

export interface Toast {
  id: number
  text: string
  bad: boolean
  undo?: () => void
}

export const toasts = ref<Toast[]>([])
let last = 0

export const dismiss = (id: number): void => {
  toasts.value = toasts.value.filter((toast) => toast.id !== id)
}

const SHOWN_MS = 6000
export const say = (text: string, undo?: () => void, bad = false): void => {
  const id = ++last
  toasts.value = [...toasts.value.slice(-2), { id, text, bad, ...(undo ? { undo } : {}) }]
  setTimeout(() => dismiss(id), SHOWN_MS)
}

const KNOWN = ['offline', 'restaurant_down', 'read_only', 'too_many', 'too_large', 'signed_out']
/** What went wrong, for a person. */
export const reason = (error: unknown): string => {
  const code = codeOf(error)
  return t(KNOWN.includes(code) ? `error.${code}` : 'error.server_error')
}

/** Does something and says so; on failure says why and gives false. */
export const attempt = async (
  run: () => Promise<unknown>,
  done?: string | (() => string),
  undo?: () => void,
): Promise<boolean> => {
  try {
    await run()
  } catch (error) {
    say(reason(error), undefined, true)
    return false
  }
  if (done !== undefined) say(typeof done === 'string' ? done : done(), undo)
  return true
}
