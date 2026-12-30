<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { call, codeOf } from '@/lib/http'
import { rings, setRings } from '@/lib/alarm'
import { LANGS, LANG_NAMES, lang, setLang, t, type Lang } from '@/lib/i18n'
import { forgetAll } from '@/lib/query'
import { loadMe, me } from '@/lib/session'
import { theme, setTheme, type Theme } from '@/lib/theme'
import { attempt } from '@/lib/toast'
import Choice from '@/ui/Choice.vue'
import Enroll from '@/ui/Enroll.vue'
import Icon from '@/ui/Icon.vue'
import Sheet from '@/ui/Sheet.vue'
import Switch from '@/ui/Switch.vue'

/** What belongs to the person and this device: language, colours, sound, second factor, signing out. */
const router = useRouter()
const language = computed({
  get: () => lang.value,
  set: (next: Lang) => {
    void setLang(next)
    void attempt(() => call('PATCH', '/api/me', { lang: next }))
  },
})
const look = computed({ get: () => theme.value, set: (next: Theme) => setTheme(next) })
const sound = computed({ get: () => rings.value, set: setRings })

const enrolling = ref(false)
const removing = ref(false)
const code = ref('')
const wrong = ref(false)
const enrolled = async (): Promise<void> => {
  enrolling.value = false
  await loadMe()
}
const remove = async (): Promise<void> => {
  wrong.value = false
  try {
    await call('DELETE', '/api/totp', { code: code.value })
    removing.value = false
    await loadMe()
  } catch (error) {
    wrong.value = codeOf(error) === 'code_wrong'
    if (!wrong.value) await attempt(() => Promise.reject(error))
  }
  code.value = ''
}
const signOut = async (): Promise<void> => {
  if (!(await attempt(() => call('POST', '/api/signout')))) return
  me.value = null
  forgetAll()
  await router.push('/signin')
}
</script>

<template>
  <section class="card">
    <header><h2>{{ t('account.title') }}</h2></header>
    <p>
      <b v-if="me?.name">{{ me.name }}<br /></b><span class="mute">{{ me?.email }}</span>
    </p>
    <div class="field">
      <span>{{ t('account.language') }}</span>
      <Choice
        v-model="language"
        :label="t('account.language')"
        :options="LANGS.map((l) => ({ value: l, text: LANG_NAMES[l] }))"
      />
    </div>
    <div class="field">
      <span>{{ t('account.look') }}</span>
      <Choice
        v-model="look"
        look="seg"
        :label="t('account.look')"
        :options="[
          { value: 'dark', text: t('account.dark') },
          { value: 'light', text: t('account.light') },
        ]"
      />
    </div>
    <Switch v-model="sound" :label="t('account.rings')" :note="t('account.ringsHelp')" />
    <div class="line">
      <span class="grow"
        >{{ t('account.totp') }}<br /><span class="t14 mute">{{
          t(me?.totp ? 'account.totpOn' : 'account.totpOff')
        }}</span></span
      >
      <button v-if="!me?.totp" class="btn s" type="button" @click="enrolling = true">
        {{ t('account.turnOn') }}
      </button>
      <button v-else-if="!me.super" class="btn s" type="button" @click="removing = true">
        {{ t('remove') }}
      </button>
    </div>
    <button class="btn" type="button" @click="signOut">
      <Icon name="log-out" />{{ t('account.signOut') }}
    </button>
  </section>
  <Sheet v-model="enrolling" :title="t('account.totp')"><Enroll @done="enrolled" /></Sheet>
  <Sheet v-model="removing" :title="t('account.totpRemove')">
    <form class="stack" @submit.prevent="remove">
      <label class="field"
        ><span>{{ t('signin.sixDigits') }}</span>
        <input
          v-model="code"
          class="code"
          inputmode="numeric"
          autocomplete="one-time-code"
          maxlength="7"
      /></label>
      <p v-if="wrong" class="err-text" role="alert">{{ t('error.code_wrong') }}</p>
      <button class="btn bad">{{ t('remove') }}</button>
    </form>
  </Sheet>
</template>
