import { lang } from '@/lib/i18n'
import { Failure, send } from '@/lib/http'
import { slug } from '@/lib/session'

/** Asks the API of the restaurant on screen. */
export const gql = async <T>(
  query: string,
  variables: Record<string, unknown> = {},
  upload?: FormData,
): Promise<T> => {
  const response = await send(`/r/${slug.value}/api/v1/graphql`, {
    method: 'POST',
    headers: {
      'Accept-Language': lang.value,
      ...(upload ? {} : { 'Content-Type': 'application/json' }),
    },
    body: upload ?? JSON.stringify({ query, variables }),
  })
  const answer = (await response.json()) as {
    data?: T
    errors?: { message: string; extensions?: { code?: string } }[]
  }
  if (answer.errors?.length || !answer.data) {
    throw new Failure(answer.errors?.[0]?.extensions?.code ?? 'server_error', 200, answer.errors)
  }
  return answer.data
}
