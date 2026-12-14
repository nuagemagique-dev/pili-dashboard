<template>
  <div class="flex flex-col gap-3 pt-2" data-testid="hubrise-opening-hours">
    <div class="flex items-center justify-between gap-4 py-1">
      <span class="flex flex-col gap-1 min-w-0">
        <span class="text-sm font-bold">{{ t('hubrise.openingHours.switch') }}</span>
        <span class="text-xs text-muted leading-snug">{{ t('hubrise.openingHours.explain') }}</span>
      </span>
      <USwitch
        :model-value="hours.enabled"
        color="success"
        :loading="busy"
        :disabled="busy"
        :aria-label="t('hubrise.openingHours.switch')"
        data-testid="hubrise-opening-hours-switch"
        @update:model-value="(value) => emit('toggle', value)"
      />
    </div>

    <div class="p-3.5 rounded-[14px] bg-accented flex flex-col gap-2">
      <div class="flex items-center gap-2 flex-wrap">
        <span class="text-sm font-bold">{{ t('hubrise.openingHours.statusTitle') }}</span>
        <PiliChip :tone="view.tone" size="sm" data-testid="hubrise-opening-hours-state">{{
          t(view.key)
        }}</PiliChip>
      </div>
      <p class="text-sm leading-snug" data-testid="hubrise-opening-hours-hint">
        {{ t(`hubrise.openingHours.hints.${view.state}`) }}
      </p>
      <p
        v-if="hours.pausedAt && hours.pauseResumeAt"
        class="text-sm leading-snug"
        data-testid="hubrise-opening-hours-paused"
      >
        {{
          t('hubrise.openingHours.pausedUntil', { at: formatInstant(hours.pauseResumeAt, locale) })
        }}
      </p>
      <p v-if="hours.lastError" class="text-xs text-error break-words" role="alert">
        {{ hours.lastError }}
      </p>
      <dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt class="text-muted">{{ t('hubrise.openingHours.lastSent') }}</dt>
        <dd>
          {{
            hours.lastSentAt ? formatInstant(hours.lastSentAt, locale) : t('hubrise.publish.never')
          }}
        </dd>
        <dt class="text-muted">{{ t('hubrise.openingHours.lastChecked') }}</dt>
        <dd>
          {{
            hours.lastCheckedAt
              ? formatInstant(hours.lastCheckedAt, locale)
              : t('hubrise.publish.never')
          }}
        </dd>
      </dl>
      <ul
        v-if="hours.warnings.length"
        class="flex flex-col gap-1 text-sm"
        data-testid="hubrise-opening-hours-warnings"
      >
        <li
          v-for="issue in hours.warnings"
          :key="`${issue.code}|${issue.key}`"
          class="leading-snug"
        >
          <span class="font-bold text-warning">{{ t(openingHoursWarningKey(issue.code)) }}</span>
          <span class="block text-xs text-muted">{{ issue.message }}</span>
        </li>
      </ul>
    </div>
    <NuxtLink :to="localePath('/settings')" class="text-sm underline self-start">{{
      t('hubrise.openingHours.editHours')
    }}</NuxtLink>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import {
  type HubriseStatus,
  formatInstant,
  openingHoursView,
  openingHoursWarningKey,
} from '~/utils/hubrise'

const { status, busy = false } = defineProps<{ status: HubriseStatus; busy?: boolean }>()

const emit = defineEmits<{ toggle: [value: boolean] }>()

const { t, locale } = useI18n()
const localePath = useLocalePath()

const hours = computed(() => status.openingHours)
const view = computed(() => openingHoursView(status))
</script>
