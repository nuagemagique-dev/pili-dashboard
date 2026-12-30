<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { call, codeOf } from '@/lib/http'
import { LANGS, LANG_NAMES, isLang, lang, setLang, t } from '@/lib/i18n'
import { loadMe, me } from '@/lib/session'
import Enroll from '@/ui/Enroll.vue'
import Logo from '@/ui/Logo.vue'

/** Address, code received by e-mail, then the second factor of those who have one. */
const route = useRoute()
const router = useRouter()
const email = ref('')
const code = ref('')
const sent = ref(false)
const busy = ref(false)
const error = ref('')
const step = computed(() => me.value?.stage ?? (sent.value ? 'code' : 'email'))
watch(step, () => {
  code.value = ''
  error.value = ''
})

const enter = async (): Promise<void> => {
  const who = await loadMe()
  if (who?.stage !== 'full') return
  if (isLang(who.lang) && who.lang !== lang.value) await setLang(who.lang)
  const to = route.query.to
  // Only an address of this site: "//other" would leave it.
  await router.replace(typeof to === 'string' && /^\/(?![/\\])/u.test(to) ? to : '/')
}
const go = async (): Promise<void> => {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    if (step.value === 'email') {
      await call('POST', '/api/signin', { email: email.value.trim(), lang: lang.value })
      sent.value = true
    } else {
      await call('POST', step.value === 'code' ? '/api/signin/code' : '/api/signin/totp', {
        code: code.value,
      })
      await enter()
    }
  } catch (reason) {
    error.value = codeOf(reason)
    code.value = ''
  } finally {
    busy.value = false
  }
}
const restart = async (): Promise<void> => {
  if (me.value) await call('POST', '/api/signout').catch(() => undefined)
  me.value = null
  sent.value = false
}
const KNOWN = ['email_invalid', 'too_many', 'code_expired', 'code_wrong', 'offline', 'signed_out']
const message = computed(() =>
  error.value === ''
    ? ''
    : t(KNOWN.includes(error.value) ? `error.${error.value}` : 'error.server_error'),
)
</script>

<template>
  <main class="gate">
    <div v-if="step === 'enroll'"><Logo /><Enroll @done="enter" /></div>
    <form v-else novalidate @submit.prevent="go">
      <Logo />
      <h1>{{ t(`signin.${step}`) }}</h1>
      <p v-if="step === 'code'" class="mute">{{ t('signin.codeSent', { email: email.trim() }) }}</p>
      <p v-if="step === 'totp'" class="mute">{{ t('signin.totpHelp') }}</p>
      <label v-if="step === 'email'" class="field">
        <span>{{ t('signin.address') }}</span>
        <input
          v-model="email"
          type="email"
          name="email"
          autocomplete="email"
          inputmode="email"
          autocapitalize="none"
          autofocus
          :aria-invalid="message !== ''"
        />
      </label>
      <label v-else class="field">
        <span>{{ t('signin.sixDigits') }}</span>
        <input
          :key="step"
          v-model="code"
          class="code"
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="7"
          autofocus
          :aria-invalid="message !== ''"
        />
      </label>
      <p v-if="message" class="err-text" role="alert">{{ message }}</p>
      <button
        class="btn go"
        :disabled="
          busy || (step === 'email' ? !email.trim() : code.replaceAll(/\D/gu, '').length < 6)
        "
      >
        {{ step === 'email' ? t('signin.send') : t('signin.enter') }}
      </button>
      <button v-if="step !== 'email'" class="btn quiet" type="button" @click="restart">
        {{ t('signin.other') }}
      </button>
      <div v-else class="line wrap">
        <button
          v-for="l in LANGS"
          :key="l"
          class="btn quiet s"
          type="button"
          :aria-pressed="l === lang"
          :lang="l"
          @click="setLang(l)"
        >
          {{ LANG_NAMES[l] }}
        </button>
      </div>
    </form>
  </main>
</template>
