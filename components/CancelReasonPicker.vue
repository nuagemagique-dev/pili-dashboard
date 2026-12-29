<template>
  <fieldset class="space-y-2">
    <legend class="text-sm font-bold mb-2">{{ t('orders.cancelReason.title') }}</legend>
    <button
      v-for="reason in CANCELLATION_REASONS"
      :key="reason"
      type="button"
      class="w-full min-h-11 px-3.5 rounded-xl border text-left text-[15px] font-medium"
      :class="model === reason ? 'border-inverted bg-inverted text-inverted' : 'border-default'"
      :aria-pressed="model === reason"
      @click="model = reason"
    >
      {{ t(`orders.cancelReason.${reason.toLowerCase()}`) }}
    </button>
  </fieldset>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { CANCELLATION_REASONS, type CancellationReason } from '~/types'

/** Why staff cancel an order: the customer's e-mail says it. */
const model = defineModel<CancellationReason | null>({ required: true })
const { t } = useI18n()
</script>
