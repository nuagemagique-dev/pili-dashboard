import { onMounted, ref, watch } from 'vue'
import { useGqlSubscription, useNuxtApp, useState } from '#imports'

/*
 * Asked apart from the rest of the config: an API that does not know these fields yet refuses the whole request, and
 * the pages must keep working with it (they then show no delivery switch).
 */
const GET_DELIVERY = /* GraphQL */ `
  query DeliveryStatus {
    restaurantConfig {
      deliveryEnabled
      deliveryOffered
    }
  }
`

const UPDATE_DELIVERY = /* GraphQL */ `
  mutation UpdateDeliveryEnabled($enabled: Boolean!) {
    updateDeliveryEnabled(enabled: $enabled) {
      deliveryEnabled
    }
  }
`

const SUB_DELIVERY = /* GraphQL */ `
  subscription DeliveryStatusUpdated {
    restaurantConfigUpdated {
      deliveryEnabled
      deliveryOffered
    }
  }
`

interface DeliveryConfig {
  deliveryEnabled: boolean
  deliveryOffered: boolean
}

/** Takeaway-only restaurants have nothing to switch: null, like a state not known yet. */
const stateOf = (config: DeliveryConfig): boolean | null =>
  config.deliveryOffered ? config.deliveryEnabled : null

/**
 * Whether deliveries are on; pickup goes on either way. `enabled` is null while unknown and for a takeaway-only
 * restaurant: show no switch then.
 *
 * Call it directly in `<script setup>`: it subscribes to live config updates.
 */
export function useDeliveryStatus() {
  const { $gqlFetch } = useNuxtApp()
  const enabled = useState<boolean | null>('pili-delivery-enabled', () => null)
  const updating = ref(false)

  const load = async () => {
    const data = await $gqlFetch<{ restaurantConfig: DeliveryConfig } | null>(GET_DELIVERY)
    if (data) enabled.value = stateOf(data.restaurantConfig)
  }

  const setEnabled = async (value: boolean) => {
    updating.value = true
    try {
      await $gqlFetch(UPDATE_DELIVERY, { variables: { enabled: value } })
      enabled.value = value
    } finally {
      updating.value = false
    }
  }

  const { data: live } = useGqlSubscription<{ restaurantConfigUpdated: DeliveryConfig }>(
    SUB_DELIVERY,
  )
  watch(live, (val) => {
    if (val?.restaurantConfigUpdated) enabled.value = stateOf(val.restaurantConfigUpdated)
  })

  onMounted(() => load().catch(() => null))

  return { enabled, updating, setEnabled }
}
