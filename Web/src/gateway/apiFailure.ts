/**
 * What a call that failed throws, and reading the gateway's own JSON answers: the same whether they
 * come through our server (`src/api.ts`) or straight from the gateway, as on the iPhone trial
 * (`Mobile/src/phone/api.ts`, which stands in for `@/api` there).
 */
export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message)
  }
}

/** A body given as text is JSON. */
export function jsonInit(init: RequestInit): RequestInit {
  return { ...init, headers: { ...(init.body && typeof init.body === 'string' ? { 'content-type': 'application/json' } : {}), ...init.headers } }
}

export async function readJSON<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null)
  if (!response.ok) {
    const detail = (body as { message?: string; detail?: string } | null)?.message ?? (body as { detail?: string } | null)?.detail
    throw new ApiFailure(response.status, 'gateway', detail ?? `The gateway answered ${response.status}.`)
  }
  return body as T
}
