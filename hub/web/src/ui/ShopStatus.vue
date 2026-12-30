<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import {
  MAX_PREPARATION_MINUTES,
  MIN_PREPARATION_MINUTES,
  adjustPreparation,
} from '~/utils/settings'
import { waiting, watchOrders } from '@/lib/alarm'
import { moment } from '@/lib/format'
import { t } from '@/lib/i18n'
import { useOrders } from '@/lib/orders'
import { now, readOnly } from '@/lib/session'
import { resumeOrdering, setPreparation, useConfig } from '@/lib/shop'
import { attempt } from '@/lib/toast'
import Icon from '@/ui/Icon.vue'
import PauseOptions from '@/ui/PauseOptions.vue'
import Sheet from '@/ui/Sheet.vue'

/** The state of the online orders, at the top of every page; it opens what changes it. */
const config = useConfig()
watchOrders(useOrders())
onUnmounted(() => {
  waiting.value = 0
})
const open = ref(false)

const state = computed(() => {
  void now.value
  const c = config.data.value
  if (!c) return { dot: '', text: '…' }
  if (!c.orderingEnabled) {
    return {
      dot: 'wait',
      text: c.orderingPausedUntil
        ? t('shop.pausedUntil', { time: moment(c.orderingPausedUntil) })
        : t('shop.paused'),
    }
  }
  if (c.isOrderingCurrentlyOpen) return { dot: 'ok', text: t('shop.open') }
  return {
    dot: '',
    text: c.nextOpeningAt
      ? t('shop.closedUntil', { time: moment(c.nextOpeningAt) })
      : t('shop.closed'),
  }
})
const done = (): void => void config.reload()
const resume = async (): Promise<void> => {
  if (await attempt(resumeOrdering, t('shop.resumed'))) done()
}
const prepare = async (step: number): Promise<void> => {
  const minutes = adjustPreparation(
    config.data.value?.preparationMinutes ?? MIN_PREPARATION_MINUTES,
    step,
  )
  if (await attempt(() => setPreparation(minutes))) done()
}
</script>

<template>
  <button class="pill" type="button" aria-haspopup="dialog" @click="open = true">
    <span class="dot" :class="state.dot" />{{ state.text }}
  </button>
  <Sheet v-model="open" :title="t('shop.title')">
    <p class="line"><span class="dot" :class="state.dot" />{{ state.text }}</p>
    <p v-if="readOnly" class="t14 mute">{{ t('band.readOnlyHelp') }}</p>
    <template v-if="config.data.value">
      <button
        v-if="!config.data.value.orderingEnabled"
        class="btn go"
        type="button"
        :disabled="readOnly"
        @click="resume"
      >
        <Icon name="play" />{{ t('shop.resume') }}
      </button>
      <PauseOptions
        v-else
        @done="
          done();
          open = false
        "
      />
      <div class="line">
        <span class="grow">{{ t('shop.preparation') }}</span>
        <button
          class="btn s"
          type="button"
          :disabled="readOnly || config.data.value.preparationMinutes <= MIN_PREPARATION_MINUTES"
          :aria-label="t('shop.less')"
          @click="prepare(-5)"
        >
          <Icon name="minus" />
        </button>
        <span class="num strong">{{ config.data.value.preparationMinutes }} min</span>
        <button
          class="btn s"
          type="button"
          :disabled="readOnly || config.data.value.preparationMinutes >= MAX_PREPARATION_MINUTES"
          :aria-label="t('shop.moreTime')"
          @click="prepare(5)"
        >
          <Icon name="plus" />
        </button>
      </div>
    </template>
  </Sheet>
</template>
