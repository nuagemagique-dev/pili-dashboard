import { onMounted, onScopeDispose, ref } from 'vue'
import { useGqlMutation, useNuxtApp } from '#imports'
import {
  createTokenErrorKey,
  sortTokens,
  type CreatedPosLinkToken,
  type PosLinkToken,
} from '~/utils/posLink'

const TOKEN_FIELDS = `
  id
  label
  createdAt
  lastUsedAt
  revokedAt
`

const GET_TOKENS = /* GraphQL */ `
  query PosLinkTokens {
    posLinkTokens {
      ${TOKEN_FIELDS}
    }
  }
`

const CREATE_TOKEN = /* GraphQL */ `
  mutation CreatePosLinkToken($label: String!) {
    createPosLinkToken(label: $label) {
      token
      posLinkToken {
        ${TOKEN_FIELDS}
      }
    }
  }
`

const REVOKE_TOKEN = /* GraphQL */ `
  mutation RevokePosLinkToken($id: ID!) {
    revokePosLinkToken(id: $id)
  }
`

/**
 * The POS keys of this restaurant, with the create and revoke actions of the POS keys page. Errors are
 * i18n keys. The new key's secret lives only in `created` until the dialog closes. `now` ticks every
 * 30 s for the "last used" times.
 */
export function usePosLinkTokens() {
  const { $gqlFetch } = useNuxtApp()
  const tokens = ref<PosLinkToken[]>([])
  const loading = ref(true)
  const loadError = ref(false)

  const created = ref<CreatedPosLinkToken | null>(null)
  const createError = ref('')
  const revokeError = ref('')
  const revokingId = ref('')

  const { mutate: createMutate, loading: creating } = useGqlMutation<{
    createPosLinkToken: CreatedPosLinkToken
  }>(CREATE_TOKEN)
  const { mutate: revokeMutate } = useGqlMutation<{ revokePosLinkToken: boolean }>(REVOKE_TOKEN)

  const now = ref(Date.now())
  const tick = setInterval(() => {
    now.value = Date.now()
  }, 30_000)
  onScopeDispose(() => {
    clearInterval(tick)
  })

  const refresh = async () => {
    loadError.value = false
    try {
      const data = await $gqlFetch<{ posLinkTokens: PosLinkToken[] } | null>(GET_TOKENS)
      if (data) tokens.value = sortTokens(data.posLinkTokens)
    } catch {
      loadError.value = true
    } finally {
      loading.value = false
      now.value = Date.now()
    }
  }

  /** Creates a key; true when `created` holds it (the only time its secret is known). */
  const createToken = async (label: string): Promise<boolean> => {
    createError.value = ''
    try {
      const data = await createMutate({ label: label.trim() })
      created.value = data.createPosLinkToken
      tokens.value = sortTokens([
        data.createPosLinkToken.posLinkToken,
        ...tokens.value.filter((tk) => tk.id !== data.createPosLinkToken.posLinkToken.id),
      ])
      return true
    } catch (error) {
      createError.value = createTokenErrorKey(error)
      return false
    }
  }

  /** Forgets the secret (the dialog closed) and reloads the list. */
  const closeCreated = async () => {
    created.value = null
    createError.value = ''
    await refresh()
  }

  /** Revokes a key: the POS using it is cut off at its next request. True on success. */
  const revoke = async (id: string): Promise<boolean> => {
    revokeError.value = ''
    revokingId.value = id
    try {
      const data = await revokeMutate({ id })
      if (!data.revokePosLinkToken) revokeError.value = 'posLink.errors.notFound'
      await refresh()
      return data.revokePosLinkToken
    } catch {
      revokeError.value = 'posLink.errors.revokeFailed'
      return false
    } finally {
      revokingId.value = ''
    }
  }

  onMounted(refresh)

  return {
    tokens,
    loading,
    loadError,
    now,
    refresh,
    created,
    creating,
    createError,
    createToken,
    closeCreated,
    revokingId,
    revokeError,
    revoke,
  }
}
