<script setup lang="ts">
import { t } from '@/lib/i18n'
import { reason } from '@/lib/toast'
import type { Query } from '@/lib/query'

/** What a page shows while it has no answer, or in place of a refused one. */
defineProps<{ query: Query<unknown> }>()
</script>

<template>
  <div v-if="query.error.value" class="card" role="alert">
    <p>{{ reason(query.error.value) }}</p>
    <button class="btn" type="button" @click="query.reload()">{{ t('retry') }}</button>
  </div>
  <div v-else-if="query.data.value === null" class="wait-block" aria-busy="true">
    <i /><i /><i />
  </div>
</template>
