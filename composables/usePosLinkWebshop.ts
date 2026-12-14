import { onMounted, ref } from 'vue'
import { useGqlMutation, useNuxtApp } from '#imports'
import {
  webshopErrorKey,
  type PosLinkWebshopSettings,
  type PosLinkWebshopSettingsInput,
} from '~/utils/posLink'

const SETTINGS_FIELDS = `
  enabled
  since
  deliveryChargeKey
  paymentFeeChargeKey
  otherChargeKey
  effectiveDeliveryChargeKey
  effectivePaymentFeeChargeKey
  ordersWithUnkeyedCharges
`

const GET_SETTINGS = /* GraphQL */ `
  query PosLinkWebshopSettings {
    posLinkWebshopSettings {
      ${SETTINGS_FIELDS}
    }
  }
`

const UPDATE_SETTINGS = /* GraphQL */ `
  mutation UpdatePosLinkWebshopSettings($input: UpdatePosLinkWebshopSettingsInput!) {
    updatePosLinkWebshopSettings(input: $input) {
      ${SETTINGS_FIELDS}
    }
  }
`

/**
 * The webshop orders on the POS link: the settings (null until loaded, or when this server has no POS link)
 * and the save action of the POS page. `saveError` is an i18n key.
 */
export function usePosLinkWebshop() {
  const { $gqlFetch } = useNuxtApp()
  const settings = ref<PosLinkWebshopSettings | null>(null)
  const loading = ref(true)
  const loadError = ref(false)
  const saveError = ref('')

  const { mutate, loading: saving } = useGqlMutation<{
    updatePosLinkWebshopSettings: PosLinkWebshopSettings
  }>(UPDATE_SETTINGS)

  const refresh = async () => {
    loading.value = true
    loadError.value = false
    try {
      const data = await $gqlFetch<{ posLinkWebshopSettings: PosLinkWebshopSettings } | null>(
        GET_SETTINGS,
      )
      if (data) settings.value = data.posLinkWebshopSettings
    } catch {
      loadError.value = true
    } finally {
      loading.value = false
    }
  }

  /** Saves the given settings only; true on success, when `settings` holds the server's answer. */
  const save = async (input: PosLinkWebshopSettingsInput): Promise<boolean> => {
    saveError.value = ''
    try {
      const data = await mutate({ input })
      settings.value = data.updatePosLinkWebshopSettings
      return true
    } catch (error) {
      saveError.value = webshopErrorKey(error)
      return false
    }
  }

  onMounted(refresh)

  return { settings, loading, loadError, refresh, saving, saveError, save }
}
