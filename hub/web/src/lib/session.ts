import { computed, ref } from 'vue'
import { Failure, call } from '@/lib/http'

export interface Restaurant {
  slug: string
  name: string
  shop: string
  api: string
  images: string
}

export interface Me {
  id: string
  email: string
  name: string
  lang: string
  super: boolean
  totp: boolean
  stage: 'full' | 'totp' | 'enroll'
  restaurants: Restaurant[]
  /** The restaurant a super admin may change now, and until when (Unix seconds). */
  edit: string
  editUntil: number
}

export const me = ref<Me | null>(null)
/** The restaurant on screen: the slug of the address. */
export const slug = ref('')

/** The minute, for everything on screen that ages. */
export const now = ref(Date.now())
setInterval(() => {
  now.value = Date.now()
}, 15_000)

export const loadMe = async (): Promise<Me | null> => {
  try {
    me.value = await call<Me>('GET', '/api/me')
  } catch (error) {
    if (!(error instanceof Failure) || error.status !== 401) throw error
    me.value = null
  }
  return me.value
}

export const restaurant = computed(
  () => me.value?.restaurants.find((r) => r.slug === slug.value) ?? null,
)

/** A super admin reads until they ask to change something; the server refuses anything else. */
export const readOnly = computed(
  () =>
    me.value !== null &&
    me.value.super &&
    !(me.value.edit === slug.value && now.value / 1000 < me.value.editUntil),
)
