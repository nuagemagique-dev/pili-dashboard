<template>
  <!-- The whole card is the toggle -->
  <button
    v-if="enabled !== null"
    type="button"
    role="switch"
    data-testid="delivery-switch"
    :aria-checked="enabled"
    :disabled="updating"
    class="w-full p-4 sm:px-5 rounded-[14px] bg-elevated border border-default flex items-center gap-3.5 text-left cursor-pointer"
    @click="toggle"
  >
    <span class="flex-1 min-w-0 flex flex-col gap-1">
      <span class="text-base font-bold">{{ t('settings.delivery.title') }}</span>
      <span class="text-[13px] text-muted leading-snug">{{
        t(enabled ? 'settings.delivery.description' : 'settings.delivery.stopped')
      }}</span>
    </span>
    <PiliSwitch :model-value="enabled" size="lg" :loading="updating" presentational />
  </button>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { useToast } from '#imports'
import { useDeliveryStatus } from '~/composables/useDeliveryStatus'

/** Stops or starts the deliveries alone. Nothing for a takeaway-only restaurant. */
const { t } = useI18n()
const toast = useToast()
const { enabled, updating, setEnabled } = useDeliveryStatus()

const toggle = async () => {
  try {
    await setEnabled(!enabled.value)
  } catch {
    toast.add({ title: t('settings.delivery.failed'), color: 'error' })
  }
}
</script>
