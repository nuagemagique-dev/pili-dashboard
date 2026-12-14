<template>
  <div class="flex flex-col gap-3 pt-2" data-testid="hubrise-relay">
    <p class="text-[13px] sm:text-sm text-muted leading-snug">{{ t('hubrise.relay.intro') }}</p>

    <p
      v-if="needsOwnDelivery"
      class="p-3 rounded-[10px] border border-warning text-sm leading-snug"
      data-testid="hubrise-relay-own-delivery"
    >
      {{ t('hubrise.relay.ownDeliveryMissing') }}
    </p>

    <UFormField
      v-for="list in RELAY_REF_LISTS"
      :key="list"
      :label="t(`hubrise.relay.lists.${list}.label`)"
      :hint="t('hubrise.relay.separator')"
      :error="errors[list] ? t(errors[list]!) : undefined"
    >
      <UInput v-model="form[list]" class="w-full font-mono" :data-list="list" />
      <template #help>
        <span class="text-xs text-muted leading-snug">{{
          t(`hubrise.relay.lists.${list}.hint`)
        }}</span>
      </template>
    </UFormField>

    <div class="flex flex-wrap gap-2">
      <UButton
        :label="t('hubrise.relay.useRecommended')"
        icon="i-lucide-list-checks"
        color="neutral"
        variant="outline"
        data-testid="hubrise-relay-recommended"
        @click="useRecommended"
      />
      <UButton
        v-if="dirty"
        :label="t('common.save')"
        icon="i-lucide-save"
        :loading="busy"
        :disabled="invalid"
        data-testid="hubrise-relay-save"
        @click="save"
      />
    </div>

    <details class="rounded-[10px] border border-default p-3 text-sm">
      <summary class="font-bold cursor-pointer">{{ t('hubrise.relay.bridges.title') }}</summary>
      <ul class="pt-2 flex flex-col gap-1.5 text-muted leading-snug list-disc pl-5">
        <li>{{ t('hubrise.relay.bridges.serviceTypes') }}</li>
        <li>{{ t('hubrise.relay.bridges.charges') }}</li>
        <li>{{ t('hubrise.relay.bridges.payments') }}</li>
        <li>{{ t('hubrise.relay.bridges.accept') }}</li>
      </ul>
    </details>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import {
  type HubriseSettingsInput,
  type HubriseStatus,
  type RelayForm,
  RELAY_REF_LISTS,
  recommendedRelayForm,
  relayFormFrom,
  relayNeedsOwnDeliveryRefs,
  relayPatch,
  relayRefsError,
} from '~/utils/hubrise'

const { status, busy = false } = defineProps<{ status: HubriseStatus; busy?: boolean }>()

const emit = defineEmits<{ save: [input: HubriseSettingsInput] }>()

const { t } = useI18n()

const form = reactive<RelayForm>(relayFormFrom(status))

// A field the admin did not touch follows the server.
watch(
  () => relayFormFrom(status),
  (stored, before) => {
    for (const list of RELAY_REF_LISTS) {
      if (form[list] === before[list]) form[list] = stored[list]
    }
  },
)

const errors = computed(() =>
  Object.fromEntries(RELAY_REF_LISTS.map((list) => [list, relayRefsError(form[list])])),
)
const invalid = computed(() => RELAY_REF_LISTS.some((list) => errors.value[list] !== null))
const patch = computed(() => relayPatch(status, form))
const dirty = computed(() => Object.keys(patch.value).length > 0)
const needsOwnDelivery = computed(() => relayNeedsOwnDeliveryRefs(status))

const useRecommended = () => {
  Object.assign(form, recommendedRelayForm())
}

const save = () => {
  if (!invalid.value) emit('save', patch.value)
}
</script>
