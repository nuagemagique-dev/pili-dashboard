<script setup lang="ts">
import { t } from '@/lib/i18n'
import { dismiss, toasts, type Toast } from '@/lib/toast'

const undo = (toast: Toast): void => {
  dismiss(toast.id)
  toast.undo?.()
}
</script>

<template>
  <div class="toasts" role="status" aria-live="polite">
    <div v-for="toast in toasts" :key="toast.id" class="toast" :class="{ bad: toast.bad }">
      <span class="grow">{{ toast.text }}</span>
      <button v-if="toast.undo" type="button" @click="undo(toast)">{{ t('undo') }}</button>
    </div>
  </div>
</template>
