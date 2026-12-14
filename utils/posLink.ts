/*
 * The API keys of the Pili POS installations (the POS link of pili-api, /api/v1/pos/v1), as served by the
 * posLinkTokens / createPosLinkToken / revokePosLinkToken GraphQL fields. Not the Sunmi handhelds: those
 * enroll on the terminals page.
 *
 * A key is `pili_pos_...`, shown once at creation; the server keeps only its SHA-256. The POS reads it
 * from the file named by `pili_api.token_file` in its pos.json (the nightly export uses the same file).
 */
import { gqlErrorCodes } from '~/utils/orders'
import { normalizeApiBaseUrl } from '~/utils/posTerminals'

export interface PosLinkToken {
  id: string
  label: string
  createdAt: string
  lastUsedAt: string | null
  revokedAt: string | null
}

export interface CreatedPosLinkToken {
  token: string
  posLinkToken: PosLinkToken
}

export const isActiveToken = (token: PosLinkToken): boolean => token.revokedAt === null

/** Active first, then the newest first. */
export const sortTokens = (tokens: PosLinkToken[]): PosLinkToken[] =>
  tokens.toSorted((a, b) => {
    const active = Number(isActiveToken(b)) - Number(isActiveToken(a))
    if (active !== 0) return active
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  })

/** The `pili_api.url` of the POS's pos.json: the whole base URL of the POS link. */
export const posLinkUrl = (apiBaseUrl: string): string =>
  `${normalizeApiBaseUrl(apiBaseUrl)}/pos/v1`

/** The `export.url` of the POS's pos.json: where it sends its nightly export after each Z. */
export const exportUrl = (apiBaseUrl: string): string => `${posLinkUrl(apiBaseUrl)}/exports`

/** The message key for a failed createPosLinkToken. */
export const createTokenErrorKey = (error: unknown): string =>
  gqlErrorCodes(error).includes('USER_ERROR')
    ? 'posLink.errors.invalidLabel'
    : 'posLink.errors.createFailed'

/*
 * The webshop orders on the POS link (posLinkWebshopSettings / updatePosLinkWebshopSettings): the shop's own
 * orders go to the POS feed and the statuses the POS pushes drive them. Off by default, and never on together
 * with the HubRise order push (HUBRISE_RELAY_CONFLICT). The charge keys say which POS charge item the delivery
 * fee and the online payment fee become.
 */
export interface PosLinkWebshopSettings {
  enabled: boolean
  since: string | null
  deliveryChargeKey: string | null
  paymentFeeChargeKey: string | null
  otherChargeKey: string | null
  effectiveDeliveryChargeKey: string | null
  effectivePaymentFeeChargeKey: string | null
  ordersWithUnkeyedCharges: number
}

/** Null leaves a setting as it is; an empty charge key clears it. */
export interface PosLinkWebshopSettingsInput {
  enabled?: boolean
  deliveryChargeKey?: string
  paymentFeeChargeKey?: string
  otherChargeKey?: string
}

export const CHARGE_KEY_FIELDS = [
  'deliveryChargeKey',
  'paymentFeeChargeKey',
  'otherChargeKey',
] as const

export type ChargeKeyField = (typeof CHARGE_KEY_FIELDS)[number]

export type ChargeKeyForm = Record<ChargeKeyField, string>

/** The server refuses a key over 200 characters. */
export const CHARGE_KEY_MAX = 200

export const chargeFormFrom = (settings: PosLinkWebshopSettings): ChargeKeyForm => ({
  deliveryChargeKey: settings.deliveryChargeKey ?? '',
  paymentFeeChargeKey: settings.paymentFeeChargeKey ?? '',
  otherChargeKey: settings.otherChargeKey ?? '',
})

/** The message key for a charge key the server would refuse, or '' when it is fine. */
export const chargeKeyError = (value: string): string => {
  if (value.trim().length > CHARGE_KEY_MAX) return 'posLink.webshop.errors.keyTooLong'
  if (value.includes('\u0000')) return 'posLink.webshop.errors.keyInvalid'
  return ''
}

/** The changed charge keys only, trimmed; an emptied key is sent as '' (cleared). */
export const chargePatch = (
  settings: PosLinkWebshopSettings,
  form: ChargeKeyForm,
): PosLinkWebshopSettingsInput => {
  const input: PosLinkWebshopSettingsInput = {}
  for (const field of CHARGE_KEY_FIELDS) {
    const value = form[field].trim()
    if (value !== (settings[field] ?? '')) input[field] = value
  }
  return input
}

/**
 * off: the webshop orders do not go to the POS. attention: they do, but a fee has no POS key (the POS holds
 * such an order for review) or some did in the last 7 days. on: they do and every fee has a key.
 */
export type WebshopLinkPhase = 'off' | 'attention' | 'on'

export const webshopLinkPhase = (settings: PosLinkWebshopSettings): WebshopLinkPhase => {
  if (!settings.enabled) return 'off'
  if (
    settings.ordersWithUnkeyedCharges > 0 ||
    settings.effectiveDeliveryChargeKey === null ||
    settings.effectivePaymentFeeChargeKey === null
  )
    return 'attention'
  return 'on'
}

/** The message key for a failed updatePosLinkWebshopSettings. */
export const webshopErrorKey = (error: unknown): string => {
  const codes = gqlErrorCodes(error)
  if (codes.includes('HUBRISE_RELAY_CONFLICT')) return 'posLink.webshop.errors.relayConflict'
  if (codes.includes('USER_ERROR')) return 'posLink.webshop.errors.keyInvalid'
  return 'posLink.webshop.errors.saveFailed'
}
