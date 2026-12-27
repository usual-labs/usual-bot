export class FakeGateway {
  calls: Array<{ method: string; params: Record<string, unknown> }>
  requests: string[]
  password: string
  isUp: boolean
  /** The sign-in no longer works, and can't be renewed. */
  isRevoked: boolean
  http(method: string, url: URL, headers: Record<string, string>, body: string): { status: number; headers: Record<string, string | string[]>; body: string }
  connect(tell: (frame: Record<string, unknown>) => void): (frame: Record<string, unknown>) => void
  called(method: string): Array<{ method: string; params: Record<string, unknown> }>
}
export function recorded(method: string): Record<string, unknown>
