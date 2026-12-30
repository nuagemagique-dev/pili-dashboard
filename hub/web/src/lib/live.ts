import { onScopeDispose, ref } from 'vue'

export type Notice = 'order' | 'status' | 'config' | 'product' | 'reload'
const NOTICES: Notice[] = ['order', 'status', 'config', 'product', 'reload']

/** Whether the restaurant is being listened to; false says the figures on screen may be old. */
export const connected = ref(true)

const listeners = new Set<(notice: Notice) => void>()
let source: EventSource | null = null
let listening = ''
let retry: ReturnType<typeof setTimeout> | undefined

const tell = (notice: Notice): void => {
  for (const listener of listeners) listener(notice)
}

const open = (slug: string): void => {
  source = new EventSource(`/r/${slug}/live`)
  source.addEventListener('down', () => {
    connected.value = false
  })
  for (const notice of NOTICES) {
    source.addEventListener(notice, () => {
      if (notice === 'reload') connected.value = true
      tell(notice)
    })
  }
  source.addEventListener('error', () => {
    connected.value = false
    // The browser tries again by itself, except after a refusal.
    if (source?.readyState !== EventSource.CLOSED) return
    clearTimeout(retry)
    retry = setTimeout(() => {
      if (listening === slug) open(slug)
    }, 10_000)
  })
}

/** Listens to one restaurant; '' stops. */
export const listenTo = (slug: string): void => {
  if (slug === listening) return
  listening = slug
  clearTimeout(retry)
  source?.close()
  source = null
  connected.value = true
  if (slug) open(slug)
}

/** Runs `run` on these notices, and on "reload" (anything may have changed), as long as the component lives. */
export const onNotice = (notices: readonly Notice[], run: (notice: Notice) => void): void => {
  const listener = (notice: Notice): void => {
    if (notice === 'reload' || notices.includes(notice)) run(notice)
  }
  listeners.add(listener)
  onScopeDispose(() => listeners.delete(listener))
}
