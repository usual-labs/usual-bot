/**
 * Port of HermesKit/Diagnostics/ErrorCode.swift: a short, stable name for an error the page
 * shows, such as `UB-CONN-401`, for the user to copy into a report or a search. Every code is in
 * docs/guides/error-codes.md, and a code once shipped keeps its meaning.
 *
 * A code carries no words from the gateway, no address and no name: only which kind of thing went
 * wrong, and an HTTP status where there is one. On the web the page's link goes through our
 * server's relay, so the codes come from the relay's close codes (`server/relay.ts`, `node.ts`) and
 * the server's answers, not from a URLSession error.
 */
import { ApiFailure } from '@/api'
import { GatewayHTTPFailure } from '@/gateway/http'

export type ErrorCode = `UB-${'CONN' | 'SIGNIN' | 'REPLY'}-${string}`

/** An HTTP status as a code's detail: the number, or `HTTP` outside 100–599. */
const statusDetail = (status: number) => (status >= 100 && status <= 599 ? String(status) : 'HTTP')

/**
 * The link to the gateway is down: its last close, as the relay gave it. No network at all is
 * `NETWORK`; the relay's own codes say the rest. A close the page made with no code (the
 * heartbeat's or the connect's deadline) is a timeout; the socket to our server dropping, or the
 * gateway closing its end, is `CLOSED`.
 */
export function connectionCode(close: { code: number; reason: string } | null, hasNetwork: boolean): ErrorCode {
  if (!hasNetwork) return 'UB-CONN-NETWORK'
  if (!close) return 'UB-CONN-OTHER'
  const status = /gateway answered (\d+)/.exec(close.reason)?.[1]
  if (status) return `UB-CONN-${statusDetail(Number(status))}`
  if (close.code === 4401) return 'UB-CONN-SIGNIN'
  if (close.code === 4502) return !close.reason || /unreachable|couldn.t reach/i.test(close.reason) ? 'UB-CONN-UNREACHABLE' : 'UB-CONN-OTHER'
  if (close.code === 1005) return 'UB-CONN-TIMEOUT'
  // 4000–4999 from past the relay: the gateway's Webapp turned the socket down.
  if (close.code >= 4000 && close.code <= 4999) return 'UB-CONN-REFUSED'
  return 'UB-CONN-CLOSED'
}

/**
 * Signing in didn't finish, from our server's answer (`server/app.ts`, `gateway.ts`): its error
 * names say which kind. A password the gateway turned down is `FAILED`, as a browser sign-in that
 * didn't finish is on the Mac.
 */
export function signInCode(error: unknown): ErrorCode {
  if (error instanceof ApiFailure) {
    switch (error.code) {
      case 'bad_address':
        return /https/.test(error.message) ? 'UB-SIGNIN-INSECURE' : 'UB-SIGNIN-ADDRESS'
      case 'too_many':
        return 'UB-SIGNIN-LIMIT'
      case 'sign_in_required':
        return 'UB-SIGNIN-ENDED'
      case 'unreachable':
        return 'UB-SIGNIN-UNREACHABLE'
      case 'bad_callback':
      case 'no_sign_in':
      case 'wrong_password':
        return 'UB-SIGNIN-FAILED'
      case 'gateway_refused':
        return error.status === 401 ? 'UB-SIGNIN-401' : 'UB-SIGNIN-REFUSED'
      case 'too_many_tries':
        return 'UB-SIGNIN-429'
      case 'offline':
        return 'UB-SIGNIN-NETWORK'
    }
    return 'UB-SIGNIN-OTHER'
  }
  if (error instanceof GatewayHTTPFailure) return `UB-SIGNIN-${statusDetail(error.status)}`
  return 'UB-SIGNIN-OTHER'
}
