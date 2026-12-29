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
  /** A room of its own, with what was said in it. */
  room: { id: string; name: string; members: object[]; events: object[] } | null
  /** Its service runs. */
  roomRuns: boolean
  /** It takes what's said. */
  roomTakes: boolean
  /** Scout's routines, as Hermes lists them. */
  jobs: Array<{ id: string; name: string; refuses?: string }>
  /** Scout has a computer and a browser. */
  older: object[] | null
  hasScreens: boolean
  /** A Hermes from before a plugin's sockets had tickets of their own. */
  isOlder: boolean
  /** Whether it turns a socket away, by its address and sub-protocols. */
  refuses(url: URL, protocols: string[]): boolean
  http(method: string, url: URL, headers: Record<string, string>, body: string): { status: number; headers: Record<string, string | string[]>; body: string }
  connect(tell: (frame: Record<string, unknown>) => void): (frame: Record<string, unknown>) => void
  called(method: string): Array<{ method: string; params: Record<string, unknown> }>
}
export function recorded(method: string): Record<string, unknown>
