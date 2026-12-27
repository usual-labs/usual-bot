export class FakeGateway {
  calls: Array<{ method: string; params: Record<string, unknown> }>
  requests: string[]
  password: string
  /** As `GET /api/auth/providers` lists them. */
  providers: Array<Record<string, unknown>>
  isUp: boolean
  /** The sign-in no longer works, and can't be renewed. */
  isRevoked: boolean
  /** Bots besides Scout, by profile. Opening one takes a request, and fails. */
  others: string[]
  http(method: string, url: URL, headers: Record<string, string>, body: string): { status: number; headers: Record<string, string | string[]>; body: string }
  connect(tell: (frame: Record<string, unknown>) => void): (frame: Record<string, unknown>) => void
  called(method: string): Array<{ method: string; params: Record<string, unknown> }>
}
export function recorded(method: string): Record<string, unknown>
