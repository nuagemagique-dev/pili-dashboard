<script setup lang="ts">
import type { DaySchedule } from '~/utils/settings'
import { t } from '@/lib/i18n'
import Icon from '@/ui/Icon.vue'

/** The one or two services of a day. */
defineProps<{ name: string; disabled?: boolean }>()
const hours = defineModel<DaySchedule>({ required: true })
const second = (on: boolean): void => {
  hours.value.dinnerOpen = on ? '17:30' : ''
  hours.value.dinnerClose = on ? '22:00' : ''
}
</script>

<template>
  <div class="stack gap8" role="group" :aria-label="name">
    <div class="span">
      <input
        v-model="hours.open"
        type="time"
        :disabled="disabled"
        :aria-label="t('hours.opens')"
        required
      />
      <span class="mute">–</span>
      <input
        v-model="hours.close"
        type="time"
        :disabled="disabled"
        :aria-label="t('hours.closes')"
        required
      />
      <span />
    </div>
    <div v-if="hours.dinnerOpen || hours.dinnerClose" class="span">
      <input
        v-model="hours.dinnerOpen"
        type="time"
        :disabled="disabled"
        :aria-label="t('hours.opens')"
        required
      />
      <span class="mute">–</span>
      <input
        v-model="hours.dinnerClose"
        type="time"
        :disabled="disabled"
        :aria-label="t('hours.closes')"
        required
      />
      <button
        class="tbtn"
        type="button"
        :disabled="disabled"
        :aria-label="t('hours.removeSecond')"
        @click="second(false)"
      >
        <Icon name="x" />
      </button>
    </div>
    <button v-else class="btn quiet s" type="button" :disabled="disabled" @click="second(true)">
      <Icon name="plus" />{{ t('hours.addSecond') }}
    </button>
  </div>
</template>
