import '@fontsource/noto-sans/latin-400.css'
import '@fontsource/noto-sans/latin-500.css'
import '@fontsource/noto-sans/latin-700.css'
import '@fontsource/jetbrains-mono/latin-400.css'
import '@fontsource/jetbrains-mono/latin-700.css'
import '@/style.css'
import '@/app.css'
import { createApp } from 'vue'
import App from '@/App.vue'
import { onSignedOut } from '@/lib/http'
import { firstLang, isLang, setLang } from '@/lib/i18n'
import { forgetAll } from '@/lib/query'
import { loadMe, me } from '@/lib/session'
import { firstTheme, setTheme } from '@/lib/theme'
import { router } from '@/router'

setTheme(firstTheme())
onSignedOut(() => {
  if (me.value === null) return
  me.value = null
  forgetAll()
  void router.push({ name: 'signin', query: { to: router.currentRoute.value.fullPath } })
})

const start = async (): Promise<void> => {
  const who = await loadMe().catch(() => null)
  await setLang(who && isLang(who.lang) ? who.lang : firstLang())
  createApp(App).use(router).mount('#app')
}

// A page opened before an update asks for files that are gone: load the new page, once.
addEventListener('vite:preloadError', () => {
  const last = Number(sessionStorage.getItem('reloaded'))
  if (Date.now() - last < 60_000) return
  sessionStorage.setItem('reloaded', String(Date.now()))
  location.reload()
})

void start()
