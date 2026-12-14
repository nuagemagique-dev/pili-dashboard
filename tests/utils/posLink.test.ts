import { describe, expect, it } from 'vite-plus/test'
import {
  createTokenErrorKey,
  exportUrl,
  isActiveToken,
  posLinkUrl,
  sortTokens,
  type PosLinkToken,
} from '~/utils/posLink'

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
