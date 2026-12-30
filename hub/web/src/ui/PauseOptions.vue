<script setup lang="ts">
import { t } from '@/lib/i18n'
import { readOnly } from '@/lib/session'
import { pauseOrdering, resumeOrdering, untilTomorrow } from '@/lib/shop'
import { attempt } from '@/lib/toast'
import Icon from '@/ui/Icon.vue'

const emit = defineEmits<{ done: [] }>()
const OPTIONS = [
  { text: 'shop.pause30', until: () => new Date(Date.now() + 30 * 60_000).toISOString() },
  { text: 'shop.pause60', until: () => new Date(Date.now() + 60 * 60_000).toISOString() },
  { text: 'shop.pauseTomorrow', until: () => untilTomorrow() },
  { text: 'shop.pauseOpen', until: () => null },
]
const undo = async (): Promise<void> => {
  if (await attempt(resumeOrdering, t('shop.resumed'))) emit('done')
}
const pause = async (until: string | null): Promise<void> => {
  if (
    await attempt(
      () => pauseOrdering(until),
      t('shop.isPaused'),
      () => void undo(),
    )
  )
    emit('done')
}
</script>

<template>
  <div class="options">
    <p class="t14 mute">{{ t('shop.pauseHelp') }}</p>
    <button
      v-for="option in OPTIONS"
      :key="option.text"
      class="btn"
      type="button"
      :disabled="readOnly"
      @click="pause(option.until())"
    >
      <Icon name="pause" />{{ t(option.text) }}
    </button>
  </div>
</template>
