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
