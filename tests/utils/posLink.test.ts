import { describe, expect, it } from 'vite-plus/test'
import {
  CHARGE_KEY_MAX,
  chargeFormFrom,
  chargeKeyError,
  chargePatch,
  createTokenErrorKey,
  exportUrl,
  isActiveToken,
  posLinkUrl,
  sortTokens,
  webshopErrorKey,
  webshopLinkPhase,
  type PosLinkToken,
} from '~/utils/posLink'
import { makeWebshopSettings } from '../fixtures/posLink'

const token = (id: string, createdAt: string, revokedAt: string | null = null): PosLinkToken => ({
  id,
  label: id,
  createdAt,
  lastUsedAt: null,
  revokedAt,
})

describe('POS keys', () => {
  it('lists the active keys first, newest first', () => {
    const sorted = sortTokens([
      token('old', '2026-10-01T00:00:00Z'),
      token('revoked', '2026-12-01T00:00:00Z', '2026-12-02T00:00:00Z'),
      token('new', '2026-11-01T00:00:00Z'),
    ])
    expect(sorted.map((t) => t.id)).toEqual(['new', 'old', 'revoked'])
    expect(isActiveToken(sorted[2]!)).toBe(false)
  })

  it('gives the POS its addresses', () => {
    expect(posLinkUrl('https://tsb.example/api/v1/')).toBe('https://tsb.example/api/v1/pos/v1')
    expect(exportUrl('https://tsb.example/api/v1/')).toBe(
      'https://tsb.example/api/v1/pos/v1/exports',
    )
  })

  it('tells a bad name from another failure', () => {
    expect(createTokenErrorKey([{ extensions: { code: 'USER_ERROR' } }])).toBe(
      'posLink.errors.invalidLabel',
    )
    expect(createTokenErrorKey(new Error('network'))).toBe('posLink.errors.createFailed')
  })
})

const gqlError = (code: string) => [{ message: code, extensions: { code } }]

describe('webshop orders on the POS', () => {
  it('fills the charge form from the settings, unset keys empty', () => {
    expect(chargeFormFrom(makeWebshopSettings({ deliveryChargeKey: 'DEL' }))).toEqual({
      deliveryChargeKey: 'DEL',
      paymentFeeChargeKey: '',
      otherChargeKey: '',
    })
  })

  it('refuses the keys the server refuses', () => {
    expect(chargeKeyError('')).toBe('')
    expect(chargeKeyError('FRAIS')).toBe('')
    expect(chargeKeyError('x'.repeat(CHARGE_KEY_MAX))).toBe('')
    expect(chargeKeyError('x'.repeat(CHARGE_KEY_MAX + 1))).toBe('posLink.webshop.errors.keyTooLong')
    expect(chargeKeyError('a\u0000b')).toBe('posLink.webshop.errors.keyInvalid')
  })

  it('sends only the changed keys, trimmed, and an emptied key as a clear', () => {
    const settings = makeWebshopSettings({ deliveryChargeKey: 'DEL', otherChargeKey: 'AUTRE' })
    expect(chargePatch(settings, chargeFormFrom(settings))).toEqual({})
    expect(
      chargePatch(settings, {
        deliveryChargeKey: '',
        paymentFeeChargeKey: ' FEE ',
        otherChargeKey: 'AUTRE',
      }),
    ).toEqual({ deliveryChargeKey: '', paymentFeeChargeKey: 'FEE' })
  })

  it('works out the phase', () => {
    expect(webshopLinkPhase(makeWebshopSettings())).toBe('off')
    const on = { enabled: true, effectivePaymentFeeChargeKey: 'FEE' }
    expect(webshopLinkPhase(makeWebshopSettings(on))).toBe('on')
    expect(webshopLinkPhase(makeWebshopSettings({ ...on, ordersWithUnkeyedCharges: 2 }))).toBe(
      'attention',
    )
    expect(webshopLinkPhase(makeWebshopSettings({ enabled: true }))).toBe('attention')
    expect(webshopLinkPhase(makeWebshopSettings({ ...on, effectiveDeliveryChargeKey: null }))).toBe(
      'attention',
    )
  })

  it('names the save error', () => {
    expect(webshopErrorKey(gqlError('HUBRISE_RELAY_CONFLICT'))).toBe(
      'posLink.webshop.errors.relayConflict',
    )
    expect(webshopErrorKey(gqlError('USER_ERROR'))).toBe('posLink.webshop.errors.keyInvalid')
    expect(webshopErrorKey(new Error('offline'))).toBe('posLink.webshop.errors.saveFailed')
  })
})
