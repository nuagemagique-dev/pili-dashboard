<template>
  <SettingsSection
    v-model:open="open"
    :title="t('settings.advanceDates.title')"
    :description="t('settings.advanceDates.description')"
  >
    <p v-if="dates.length === 0" class="py-3 text-sm text-muted">
      {{ t(loadFailed ? 'settings.advanceDates.loadFailed' : 'settings.advanceDates.empty') }}
    </p>
    <ul v-else class="space-y-2">
      <li
        v-for="entry in dates"
        :key="entry.date"
        class="rounded-xl border border-default bg-accented p-3 sm:p-4 flex items-center gap-2"
      >
        <button
          type="button"
          class="flex-1 min-w-0 min-h-11 text-left cursor-pointer"
          @click="openEdit(entry)"
        >
          <span class="block text-sm font-bold">{{ formatDay(entry.date) }}</span>
          <span class="block text-xs text-muted mt-1">{{
            t('settings.advanceDates.opensOn', {
              date: formatDay(advanceOpeningDate(entry.date, entry.daysInAdvance)),
            })
          }}</span>
          <span v-if="entry.note" class="block text-xs text-muted mt-1">{{ entry.note }}</span>
        </button>
        <UButton
          icon="i-lucide-trash"
          variant="ghost"
          color="neutral"
          size="lg"
          square
          :loading="isDeleting(entry.date)"
          :aria-label="t('settings.overrides.deleteButton')"
          @click="remove(entry.date)"
        />
      </li>
    </ul>
    <UButton
      :label="t('settings.advanceDates.addButton')"
      icon="i-lucide-plus"
      color="neutral"
      variant="solid"
      size="lg"
      block
      class="mt-3 mb-2"
      data-testid="advance-date-add"
      @click="openAdd"
    />

    <USlideover
      v-model:open="sheetOpen"
      :side="isMobile ? 'bottom' : 'right'"
      :ui="{ content: isMobile ? 'max-h-[92dvh] rounded-t-[20px]' : 'max-w-md' }"
      :dismissible="!saving"
      :title="t(editing ? 'settings.advanceDates.titleEdit' : 'settings.advanceDates.addButton')"
      :description="t('settings.advanceDates.hoursHint')"
    >
      <template #body>
        <form :id="formId" class="space-y-5" @submit.prevent="save">
          <div>
            <label :for="`${formId}-date`" class="block text-sm font-medium mb-1.5">{{
              t('settings.overrides.fieldDate')
            }}</label>
            <input
              :id="`${formId}-date`"
              v-model="form.date"
              type="date"
              required
              :min="brusselsDateISO()"
              :disabled="editing"
              class="border border-default rounded-lg px-3 py-2.5 text-base bg-accented w-full disabled:opacity-60"
            />
          </div>
          <div>
            <label :for="`${formId}-days`" class="block text-sm font-medium mb-1.5">{{
              t('settings.advanceDates.fieldDays')
            }}</label>
            <input
              :id="`${formId}-days`"
              v-model.number="form.daysInAdvance"
              type="number"
              inputmode="numeric"
              required
              min="1"
              :max="MAX_ADVANCE_DAYS"
              step="1"
              class="border border-default rounded-lg px-3 py-2.5 text-base bg-accented w-full font-mono tabular-nums"
            />
            <p v-if="opensOn" class="text-sm text-muted mt-1.5" data-testid="advance-date-opens">
              {{ t('settings.advanceDates.opensOn', { date: formatDay(opensOn) }) }}
            </p>
          </div>
          <div>
            <label :for="`${formId}-note`" class="block text-sm font-medium mb-1.5">{{
              t('settings.overrides.fieldNote')
            }}</label>
            <input
              :id="`${formId}-note`"
              v-model="form.note"
              type="text"
              :placeholder="t('settings.advanceDates.notePlaceholder')"
              class="border border-default rounded-lg px-3 py-2.5 text-base bg-accented w-full"
            />
          </div>
        </form>
      </template>
      <template #footer>
        <div class="flex gap-2 w-full">
          <UButton
            :label="t('settings.overrides.cancel')"
            variant="solid"
            color="neutral"
            class="flex-1 justify-center max-md:h-[52px]"
            :disabled="saving"
            @click="sheetOpen = false"
          />
          <UButton
            type="submit"
            :form="formId"
            :label="t('settings.overrides.save')"
            icon="i-lucide-save"
            :loading="saving"
            class="flex-1 justify-center max-md:h-[52px]"
          />
        </div>
      </template>
    </USlideover>
  </SettingsSection>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, useId } from 'vue'
import { useNuxtApp, useToast } from '#imports'
import { useI18n } from 'vue-i18n'
import SettingsSection from '~/components/SettingsSection.vue'
import { usePendingKeys } from '~/composables/usePendingKeys'
import {
  MAX_ADVANCE_DAYS,
  advanceOpeningDate,
  isValidAdvanceDays,
  type AdvanceOrderDate,
} from '~/utils/advanceDates'
import { defaultOverrideDate, formatOverrideDate } from '~/utils/scheduleOverride'
import { brusselsDateISO } from '~/utils/utils'

/** The dates customers may order for ahead (New Year's Eve, Valentine's Day), each with its own number of days. */
const { t, locale } = useI18n()
const { $gqlFetch } = useNuxtApp()
const toast = useToast()
const isMobile = useIsMobile()
const formId = useId()

const ADVANCE_DATES = /* GraphQL */ `
  query AdvanceOrderDates {
    advanceOrderDates {
      date
      daysInAdvance
      note
    }
  }
`
const UPSERT = /* GraphQL */ `
  mutation UpsertAdvanceOrderDate($input: AdvanceOrderDateInput!) {
    upsertAdvanceOrderDate(input: $input) {
      date
    }
  }
`
const DELETE = /* GraphQL */ `
  mutation DeleteAdvanceOrderDate($date: String!) {
    deleteAdvanceOrderDate(date: $date)
  }
`

const open = ref(true)
const dates = ref<AdvanceOrderDate[]>([])
const loadFailed = ref(false)
const formatDay = (date: string) => formatOverrideDate(date, locale.value)

const load = async () => {
  try {
    const data = await $gqlFetch<{ advanceOrderDates: AdvanceOrderDate[] }>(ADVANCE_DATES)
    dates.value = data?.advanceOrderDates ?? []
    loadFailed.value = false
  } catch {
    loadFailed.value = true
  }
}
onMounted(load)

const sheetOpen = ref(false)
const editing = ref(false)
const saving = ref(false)
const form = reactive({ date: '', daysInAdvance: 3 as number | '', note: '' })
const opensOn = computed(() =>
  form.date !== '' && isValidAdvanceDays(form.daysInAdvance)
    ? advanceOpeningDate(form.date, form.daysInAdvance)
    : null,
)

const openAdd = () => {
  editing.value = false
  Object.assign(form, { date: defaultOverrideDate(), daysInAdvance: 3, note: '' })
  sheetOpen.value = true
}
const openEdit = (entry: AdvanceOrderDate) => {
  editing.value = true
  Object.assign(form, { ...entry, note: entry.note ?? '' })
  sheetOpen.value = true
}

const save = async () => {
  if (saving.value || opensOn.value === null) return
  saving.value = true
  try {
    const input = { date: form.date, daysInAdvance: form.daysInAdvance, note: form.note || null }
    await $gqlFetch(UPSERT, { variables: { input } })
    sheetOpen.value = false
    await load()
  } catch {
    toast.add({ title: t('settings.advanceDates.saveFailed'), color: 'error' })
  } finally {
    saving.value = false
  }
}

const { isPending: isDeleting, run: runDelete } = usePendingKeys()
const remove = async (date: string) => {
  if (!confirm(t('settings.advanceDates.confirmDelete'))) return
  await runDelete(date, async () => {
    try {
      await $gqlFetch(DELETE, { variables: { date } })
      await load()
    } catch {
      toast.add({ title: t('settings.advanceDates.saveFailed'), color: 'error' })
    }
  })
}
</script>
