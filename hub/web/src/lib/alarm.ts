import { ref, watch } from 'vue'
import type { Order } from '~/types'
import type { Query } from '@/lib/query'
import { t } from '@/lib/i18n'
import { say } from '@/lib/toast'

/** How many orders wait for an answer in the restaurant on screen. */
export const waiting = ref(0)

/** Whether this device rings for a new order: off until somebody asks, per device. */
export const rings = ref(localStorage.getItem('rings') === 'yes')
let audio: AudioContext | null = null

export const setRings = (on: boolean): void => {
  rings.value = on
  localStorage.setItem('rings', on ? 'yes' : 'no')
  if (on) ring()
}

/** Three notes going up. Browsers allow sound only after a first touch of the page. */
const ring = (): void => {
  audio ??= new AudioContext()
  const start = audio.currentTime
  for (const [i, tone] of [660, 880, 1100].entries()) {
    const note = audio.createOscillator()
    const loud = audio.createGain()
    note.frequency.value = tone
    loud.gain.setValueAtTime(0.4, start + i * 0.18)
    loud.gain.exponentialRampToValueAtTime(0.001, start + i * 0.18 + 0.3)
    note.connect(loud).connect(audio.destination)
    note.start(start + i * 0.18)
    note.stop(start + i * 0.18 + 0.3)
  }
}

/** Keeps `waiting` and says when an order comes in, wherever the person is. */
export const watchOrders = (orders: Query<Order[]>): void => {
  let known: Set<string> | null = null
  watch(
    orders.data,
    (list) => {
      if (list === null) return
      const pending = list.filter((order) => order.status === 'PENDING')
      waiting.value = pending.length
      if (known !== null && pending.some((order) => !known?.has(order.id))) {
        say(t('orders.cameIn'))
        if (rings.value) ring()
      }
      known = new Set(list.map((order) => order.id))
    },
    { immediate: true },
  )
}
