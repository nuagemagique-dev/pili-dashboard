/** A refused or failed request: `code` is the server's word for it, `errors` the GraphQL errors when there are any. */
export class Failure extends Error {
  readonly code: string
  readonly status: number
  readonly errors: unknown[]
  constructor(code: string, status = 0, errors: unknown[] = []) {
    super(code)
    this.code = code
    this.status = status
    this.errors = errors
  }
}

export const codeOf = (error: unknown): string =>
  error instanceof Failure ? error.code : 'server_error'

let signedOut: () => void = () => undefined
/** What to do when the server no longer knows the session. */
export const onSignedOut = (run: () => void): void => {
  signedOut = run
}

const request = async (path: string, init: RequestInit): Promise<Response> => {
  let response: Response
  try {
    response = await fetch(path, { credentials: 'same-origin', ...init })
  } catch {
    throw new Failure('offline')
  }
  if (response.ok) return response
  const answer = (await response.json().catch(() => ({}))) as { error?: string }
  const code = answer.error ?? 'server_error'
  if (code === 'signed_out') signedOut()
  throw new Failure(code, response.status)
}

export const call = async <T = unknown>(
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> => {
  const response = await request(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
  return (await response.json().catch(() => ({}))) as T
}

export const send = request
