<template>
  <div class="flex flex-col gap-4 p-4" data-testid="pos-link-webshop">
    <div class="flex items-start gap-3">
      <div class="flex-1 min-w-0 flex flex-col gap-1">
        <div class="flex items-center gap-2 flex-wrap">
          <h2 class="text-base font-bold">{{ t('posLink.webshop.title') }}</h2>
          <PiliChip :tone="PHASE_TONES[phase]" size="sm" data-testid="pos-link-webshop-phase">{{
            t(`posLink.webshop.phase.${phase}`)
          }}</PiliChip>
        </div>
        <p class="text-[13px] sm:text-sm text-muted leading-snug">
          {{ t('posLink.webshop.intro') }}
        </p>
      </div>
      <USwitch
        :model-value="settings.enabled"
        color="success"
        :loading="saving && pending === 'enabled'"
        :disabled="saving"
        :aria-label="t('posLink.webshop.switch')"
        data-testid="pos-link-webshop-switch"
        @update:model-value="toggle"
      />
    </div>

    <p class="text-xs text-muted leading-snug" data-testid="pos-link-webshop-since">
      {{
        settings.enabled && settings.since
          ? t('posLink.webshop.since', { date: formatDate(settings.since, locale) })
          : t('posLink.webshop.offHint')
      }}
    </p>

    <p v-if="error" class="text-sm text-error" role="alert">{{ t(error) }}</p>

    <p
      v-if="settings.ordersWithUnkeyedCharges > 0"
      class="p-3 rounded-[10px] border border-warning text-sm leading-snug"
      data-testid="pos-link-webshop-unkeyed"
    >
      {{
        t(
          'posLink.webshop.unkeyed',
          { count: settings.ordersWithUnkeyedCharges },
          settings.ordersWithUnkeyedCharges,
        )
      }}
    </p>

    <div class="flex flex-col gap-3">
      <div class="flex flex-col gap-1">
        <h3 class="text-sm font-bold">{{ t('posLink.webshop.charges.title') }}</h3>
        <p class="text-xs text-muted leading-snug">{{ t('posLink.webshop.charges.intro') }}</p>
      </div>
      <UFormField
        v-for="field in CHARGE_KEY_FIELDS"
        :key="field"
        :label="t(`posLink.webshop.charges.${field}.label`)"
        :error="errors[field] ? t(errors[field]) : undefined"
      >
        <UInput
          v-model="form[field]"
          class="w-full font-mono"
          :maxlength="CHARGE_KEY_MAX"
          :placeholder="t(`posLink.webshop.charges.${field}.placeholder`)"
          :data-field="field"
        />
        <template #help>
          <span class="text-xs text-muted leading-snug" :data-effective="field">{{
            effectiveHint(field)
          }}</span>
        </template>
      </UFormField>
      <UButton
        v-if="dirty"
        class="self-start"
        icon="i-lucide-save"
        :label="t('common.save')"
        :loading="saving && pending === 'charges'"
        :disabled="invalid || saving"
        data-testid="pos-link-webshop-save"
        @click="saveCharges"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatDate } from '~/utils/utils'
import {
  CHARGE_KEY_FIELDS,
  CHARGE_KEY_MAX,
  chargeFormFrom,
  chargeKeyError,
  chargePatch,
  webshopLinkPhase,
  type ChargeKeyField,
  type ChargeKeyForm,
  type PosLinkWebshopSettings,
  type PosLinkWebshopSettingsInput,
  type WebshopLinkPhase,
} from '~/utils/posLink'

const {
  settings,
  saving = false,
  error = '',
} = defineProps<{
  settings: PosLinkWebshopSettings
  saving?: boolean
  /** i18n key of the last save error */
  error?: string
}>()

const emit = defineEmits<{ save: [input: PosLinkWebshopSettingsInput] }>()

const { t, locale } = useI18n()

const PHASE_TONES: Record<WebshopLinkPhase, 'neutral' | 'warning' | 'success'> = {
  off: 'neutral',
  attention: 'warning',
  on: 'success',
}

const form = reactive<ChargeKeyForm>(chargeFormFrom(settings))
// What the last save was for, so only its control shows the spinner.
const pending = ref<'enabled' | 'charges' | ''>('')

// A field the admin did not touch follows the server.
watch(
  () => chargeFormFrom(settings),
  (stored, before) => {
    for (const field of CHARGE_KEY_FIELDS) {
      if (form[field] === before[field]) form[field] = stored[field]
    }
  },
)
watch(
  () => saving,
  (now) => {
    if (!now) pending.value = ''
  },
)

const phase = computed(() => webshopLinkPhase(settings))
const errors = computed(
  () =>
    Object.fromEntries(CHARGE_KEY_FIELDS.map((f) => [f, chargeKeyError(form[f])])) as Record<
      ChargeKeyField,
      string
    >,
)
const invalid = computed(() => CHARGE_KEY_FIELDS.some((f) => errors.value[f] !== ''))
const patch = computed(() => chargePatch(settings, form))
const dirty = computed(() => Object.keys(patch.value).length > 0)

const EFFECTIVE: Partial<Record<ChargeKeyField, keyof PosLinkWebshopSettings>> = {
  deliveryChargeKey: 'effectiveDeliveryChargeKey',
  paymentFeeChargeKey: 'effectivePaymentFeeChargeKey',
}

/** Which POS key the next fee of this kind gets, as the server works it out. */
const effectiveHint = (field: ChargeKeyField): string => {
  const effective = EFFECTIVE[field]
  if (!effective) return t('posLink.webshop.charges.otherChargeKey.hint')
  const key = settings[effective]
  return typeof key === 'string'
    ? t('posLink.webshop.charges.effective', { key })
    : t('posLink.webshop.charges.noEffective')
}

const toggle = (enabled: boolean) => {
  pending.value = 'enabled'
  emit('save', { enabled })
}

const saveCharges = () => {
  if (invalid.value || !dirty.value) return
  pending.value = 'charges'
  emit('save', patch.value)
}
</script>
