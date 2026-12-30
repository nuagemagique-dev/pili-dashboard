<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { call, codeOf } from '@/lib/http'
import { t } from '@/lib/i18n'
import { attempt } from '@/lib/toast'
import Qr from '@/ui/Qr.vue'

/** Sets up the code app: a square to scan, or its key to copy, then a first code. */
const emit = defineEmits<{ done: [] }>()
const key = ref<{ secret: string; uri: string } | null>(null)
const code = ref('')
const error = ref('')
const busy = ref(false)

onMounted(() =>
  attempt(async () => {
    key.value = await call('POST', '/api/totp')
  }),
)
const confirm = async (): Promise<void> => {
  busy.value = true
  error.value = ''
  try {
    await call('POST', '/api/totp/confirm', { code: code.value })
    emit('done')
  } catch (reason) {
    error.value = t(codeOf(reason) === 'code_wrong' ? 'error.code_wrong' : 'error.server_error')
    code.value = ''
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <form class="stack" @submit.prevent="confirm">
    <h1>{{ t('totp.title') }}</h1>
    <p class="mute">{{ t('totp.help') }}</p>
    <Qr v-if="key" :text="key.uri" :label="t('totp.square')" />
    <p v-if="key" class="t14">
      <span class="mute">{{ t('totp.key') }}</span><br /><span class="num pre">{{
        key.secret.match(/.{1,4}/gu)?.join(' ')
      }}</span>
    </p>
    <a v-if="key" class="btn quiet" :href="key.uri">{{ t('totp.thisDevice') }}</a>
    <label class="field">
      <span>{{ t('signin.sixDigits') }}</span>
      <input
        v-model="code"
        class="code"
        inputmode="numeric"
        autocomplete="one-time-code"
        maxlength="7"
      />
    </label>
    <p v-if="error" class="err-text" role="alert">{{ error }}</p>
    <button class="btn go" :disabled="busy || code.replaceAll(/\D/gu, '').length < 6">
      {{ t('totp.confirm') }}
    </button>
  </form>
</template>
