import type { ApiErrorBody } from './types'

export class ApiError extends Error {
  status: number
  code: string
  details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

let csrfToken: string | null = null
let csrfPromise: Promise<string> | null = null

export function setCsrfToken(token: string | null): void {
  csrfToken = token
}

async function ensureCsrfToken(): Promise<string> {
  if (csrfToken) return csrfToken
  csrfPromise ??= fetch('/api/auth/csrf-token', { credentials: 'same-origin' })
    .then(async (res) => {
      if (!res.ok) throw new ApiError(res.status, 'CSRF_UNAVAILABLE', 'Failed to obtain CSRF token')
      const body = (await res.json()) as { csrfToken: string }
      csrfToken = body.csrfToken
      return body.csrfToken
    })
    .finally(() => {
      csrfPromise = null
    })
  return csrfPromise
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  idempotencyKey?: string
}

async function rawRequest<T>(path: string, options: RequestOptions, retried = false): Promise<T> {
  const method = options.method ?? 'GET'
  const headers: Record<string, string> = { accept: 'application/json' }
  if (options.body !== undefined) headers['content-type'] = 'application/json'
  if (!SAFE_METHODS.has(method)) {
    headers['x-csrf-token'] = await ensureCsrfToken()
  }
  if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey

  const res = await fetch(`/api${path}`, {
    method,
    headers,
    credentials: 'same-origin',
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })

  if (res.status === 204) return undefined as T

  const text = await res.text()
  const body = text ? (JSON.parse(text) as unknown) : undefined

  if (!res.ok) {
    const apiBody = body as ApiErrorBody | undefined
    const code = apiBody?.error?.code ?? 'UNKNOWN_ERROR'
    const message = apiBody?.error?.message ?? `Request failed with status ${res.status}`
    if (code === 'CSRF_TOKEN_INVALID' && !retried && !SAFE_METHODS.has(method)) {
      csrfToken = null
      return rawRequest<T>(path, options, true)
    }
    throw new ApiError(res.status, code, message, apiBody?.error?.details)
  }

  return body as T
}

export const api = {
  get: <T>(path: string) => rawRequest<T>(path, {}),
  post: <T>(path: string, body?: unknown, idempotencyKey?: string) =>
    rawRequest<T>(path, { method: 'POST', body, idempotencyKey }),
  put: <T>(path: string, body?: unknown) => rawRequest<T>(path, { method: 'PUT', body }),
  patch: <T>(path: string, body?: unknown) => rawRequest<T>(path, { method: 'PATCH', body }),
  delete: <T>(path: string) => rawRequest<T>(path, { method: 'DELETE' }),
}
