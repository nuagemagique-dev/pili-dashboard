<template>
  <UModal
    :open="open"
    :title="t('orders.refund.title')"
    :description="t('orders.refund.message', { amount })"
    :dismissible="!loading"
    :ui="{ footer: 'grid grid-cols-2 gap-2' }"
    @update:open="(value: boolean) => value || emit('dismiss')"
  >
    <template #footer>
      <UButton
        color="neutral"
        variant="solid"
        size="xl"
        block
        :disabled="loading"
        data-testid="refund-dismiss"
        @click="emit('dismiss')"
      >
        {{ t('orders.refund.no') }}
      </UButton>
      <UButton
        color="error"
        size="xl"
        block
        :loading="loading"
        data-testid="refund-confirm"
        @click="emit('confirm')"
      >
        {{ t('orders.refund.yes', { amount }) }}
      </UButton>
    </template>
  </UModal>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { Order } from '~/types'
import { refundableAmount } from '~/utils/orders'
import { formatPrice } from '~/utils/utils'

/** A failed order was paid online: staff choose whether the customer gets the money back. */
const {
  order,
  open,
  loading = false,
} = defineProps<{ order: Order; open: boolean; loading?: boolean }>()
const emit = defineEmits<{ confirm: []; dismiss: [] }>()
const { t } = useI18n()
const amount = computed(() => formatPrice(refundableAmount(order)))
</script>
