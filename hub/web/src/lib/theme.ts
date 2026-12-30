import { ref } from 'vue'

export type Theme = 'dark' | 'light'
export const theme = ref<Theme>('dark')

export const setTheme = (next: Theme): void => {
  theme.value = next
  localStorage.setItem('theme', next)
  document.documentElement.dataset.theme = next
  document
    .querySelector('meta[name=theme-color]')
    ?.setAttribute('content', next === 'dark' ? '#0B0D0E' : '#F4F5F2')
}

/** Dark unless the person chose otherwise on this device. */
export const firstTheme = (): Theme =>
  localStorage.getItem('theme') === 'light' ? 'light' : 'dark'
