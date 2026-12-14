// The webshop settings of the POS link, as posLinkWebshopSettings answers them.
import type { PosLinkWebshopSettings } from '~/utils/posLink'

export const makeWebshopSettings = (
  overrides: Partial<PosLinkWebshopSettings> = {},
): PosLinkWebshopSettings => ({
  enabled: false,
  since: null,
  deliveryChargeKey: null,
  paymentFeeChargeKey: null,
  otherChargeKey: null,
  effectiveDeliveryChargeKey: 'LIVRAISON',
  effectivePaymentFeeChargeKey: null,
  ordersWithUnkeyedCharges: 0,
  ...overrides,
})
