/**
 * Port of HermesKit/Setup/ModelSetup+Changes.swift: signing in to providers and saving keys. Hermes
 * runs each sign-in: it hands back the provider's page (and a code to enter there, for most), keeps
 * the token when you're done, and answers a long poll as soon as the sign-in settles
 * (`/api/providers/oauth/{id}/poll/{session}?wait=`).
 *
 * On the web the provider's page opens in a new tab while this page waits. A `pkce` sign-in
 * returns to a loopback listener on the Hermes machine, so from another device you paste the code
 * or the address the page ends on (`/submit`).
 */
import { describeError } from '@/gateway/errors'
import { GatewayHTTPFailure } from '@/gateway/http'
import { field, nonBlank, str } from '@/gateway/json'
import { demoRemoveKey, demoSaveKey, demoSignIn, demoSignOut } from '@/model/setup/modelSetupDemo'
import type { ModelAccount, ModelKey, ModelSetup } from '@/model/setup/modelSetup'

const escape = encodeURIComponent
const sessionPath = (session: string) => `/api/providers/oauth/sessions/${escape(session)}`

function isFailed(setup: ModelSetup, account: ModelAccount): boolean {
  return setup.signIns.get(account.id)?.kind === 'failed'
}

function setSignIn(setup: ModelSetup, account: ModelAccount, state: Parameters<ModelSetup['signIns']['set']>[1] | null) {
  if (state) setup.signIns.set(account.id, state)
  else setup.signIns.delete(account.id)
  setup.update()
}

/**
 * Starts signing in to `account`, opens the provider's page with `open`, and waits until Hermes has
 * the sign-in, it fails, or it's cancelled. `open` runs after Hermes answers, so a browser may
 * block it as a pop-up: the page also offers Open Page.
 */
export async function signIn(setup: ModelSetup, account: ModelAccount, open: (page: string) => void) {
  if (account.flow === 'elsewhere' || (setup.signIns.has(account.id) && !isFailed(setup, account))) return
  setup.problem = null
  setup.notice = null
  if (setup.isDemo) return demoSignIn(setup, account)
  const http = setup.access.http()
  if (!http) return
  setSignIn(setup, account, { kind: 'starting' })
  let started: unknown
  try {
    // Hermes waits on the provider before it answers.
    started = await http(`/api/providers/oauth/${escape(account.id)}/start`, { method: 'POST' })
  } catch (error) {
    return setSignIn(setup, account, { kind: 'failed', message: describeError(error) })
  }
  const session = str(field(started, 'session_id'))
  // Cancelled while Hermes was starting it: let Hermes know too.
  if (setup.signIns.get(account.id)?.kind !== 'starting') {
    if (session) void http(sessionPath(session), { method: 'DELETE' }).catch(() => undefined)
    return
  }
  const page = webPage(str(field(started, 'verification_url')) ?? str(field(started, 'auth_url')))
  if (!session || !page) return setSignIn(setup, account, { kind: 'failed', message: 'Hermes didn’t start the sign-in. Try again.' })
  setup.sessions.set(account.id, session)
  const code = nonBlank(str(field(started, 'user_code')))
  setSignIn(setup, account, code ? { kind: 'code', code, page } : { kind: 'browser', page })
  open(page)
  const expires = typeof field(started, 'expires_in') === 'number' ? (field(started, 'expires_in') as number) : 900
  await wait(setup, account, session, (Math.min(Math.max(expires, 60), 1800) + 60) * 1000)
}

function webPage(text: string | undefined): string | null {
  if (!text) return null
  try {
    return ['https:', 'http:'].includes(new URL(text).protocol) ? text : null
  } catch {
    return null
  }
}

/** Hands Hermes the code, or the address, the provider's page showed after signing in. */
export async function finishSignIn(setup: ModelSetup, account: ModelAccount, raw: string) {
  const code = raw.trim()
  const session = setup.sessions.get(account.id)
  const http = setup.access.http()
  if (!code || !session || !http) return
  try {
    const result = await http(`/api/providers/oauth/${escape(account.id)}/submit`, { method: 'POST', body: { session_id: session, code } })
    // The waiting poll settles it when it worked.
    if (field(result, 'ok') === false && setup.sessions.get(account.id) === session) {
      setup.setProblem(nonBlank(str(field(result, 'message'))) ?? 'That code didn’t work. Copy it again from the page.')
    }
  } catch (error) {
    setup.setProblem(`That code didn’t work: ${describeError(error)}`)
  }
}

/** Stops a sign-in that's waiting, here and in Hermes. */
export async function cancelSignIn(setup: ModelSetup, account: ModelAccount) {
  setSignIn(setup, account, null)
  const session = setup.sessions.get(account.id)
  setup.sessions.delete(account.id)
  const http = setup.access.http()
  if (!session || !http) return
  await http(sessionPath(session), { method: 'DELETE' }).catch(() => undefined)
}

/** Signs Hermes out of `account`. Resolves to whether it went. */
export async function signOut(setup: ModelSetup, account: ModelAccount): Promise<boolean> {
  setup.problem = null
  setup.notice = null
  if (setup.isDemo) {
    demoSignOut(setup, account)
    return true
  }
  const http = setup.access.http()
  if (!http) return false
  try {
    await http(`/api/providers/oauth/${escape(account.id)}`, { method: 'DELETE' })
  } catch (error) {
    setup.setProblem(`Couldn’t sign out of ${account.name}: ${describeError(error)}`)
    return false
  }
  setup.notice = `Signed out of ${account.name}.`
  await setup.refresh()
  return true
}

/**
 * Checks `value` with the provider, through Hermes, and saves it only if the provider takes it.
 * Resolves to whether it was saved. The key goes nowhere else and isn't kept here.
 */
export async function saveKey(setup: ModelSetup, raw: string, key: ModelKey): Promise<boolean> {
  const value = raw.trim()
  if (!value || setup.checking.has(key.name)) return false
  setup.problem = null
  setup.notice = null
  setup.checking.add(key.name)
  setup.update()
  try {
    if (setup.isDemo) return await demoSaveKey(setup, value, key)
    const http = setup.access.http()
    if (!http) return false
    const body = { key: key.name, value, provider_setup: true }
    try {
      const check = await http('/api/providers/validate', { method: 'POST', body })
      if (field(check, 'ok') !== true) {
        setup.problem =
          field(check, 'reachable') === false
            ? `Hermes couldn’t reach ${key.providerName} to check the key. Try again.`
            : (nonBlank(str(field(check, 'message'))) ?? `${key.providerName} turned down that key. Check it and try again.`)
        return false
      }
    } catch (error) {
      setup.problem =
        error instanceof GatewayHTTPFailure && error.status === 404 ? 'This Hermes can’t check keys. Update Hermes to add one here.' : `Couldn’t check the key: ${describeError(error)}`
      return false
    }
    try {
      await http('/api/env', { method: 'PUT', body })
    } catch (error) {
      setup.problem = `Couldn’t save the key: ${describeError(error)}`
      return false
    }
    setup.notice = `Saved the ${key.providerName} key.`
    await setup.refresh()
    return true
  } finally {
    setup.checking.delete(key.name)
    setup.update()
  }
}

/** Deletes `key` from Hermes. Resolves to whether it went. */
export async function removeKey(setup: ModelSetup, key: ModelKey): Promise<boolean> {
  setup.problem = null
  setup.notice = null
  if (setup.isDemo) {
    demoRemoveKey(setup, key)
    return true
  }
  const http = setup.access.http()
  if (!http) return false
  try {
    await http('/api/env', { method: 'DELETE', body: { key: key.name } })
  } catch (error) {
    // A 404: already gone.
    if (!(error instanceof GatewayHTTPFailure && error.status === 404)) {
      setup.setProblem(`Couldn’t remove the ${key.providerName} key: ${describeError(error)}`)
      return false
    }
  }
  setup.notice = `Removed the ${key.providerName} key.`
  await setup.refresh()
  return true
}

async function wait(setup: ModelSetup, account: ModelAccount, session: string, limit: number) {
  const http = setup.access.http()
  if (!http) return
  const deadline = Date.now() + limit
  const path = `/api/providers/oauth/${escape(account.id)}/poll/${escape(session)}?wait=20`
  while (setup.sessions.get(account.id) === session && Date.now() < deadline) {
    let poll: unknown
    try {
      poll = await http(path)
    } catch (error) {
      if (error instanceof GatewayHTTPFailure && error.status === 404) break
      // A dropped connection isn't the end of the sign-in; ask again shortly.
      await new Promise((resolve) => setTimeout(resolve, 2_000))
      continue
    }
    if (setup.sessions.get(account.id) !== session) return
    const status = str(field(poll, 'status'))
    if (status === 'pending') continue
    setup.sessions.delete(account.id)
    if (status === 'approved') {
      setup.notice = `Signed in to ${account.name}.`
      setSignIn(setup, account, null)
      await setup.refresh()
      return
    }
    if (status === 'cancelled') return setSignIn(setup, account, null)
    return setSignIn(setup, account, { kind: 'failed', message: nonBlank(str(field(poll, 'error_message'))) ?? 'The sign-in didn’t finish. Try again.' })
  }
  if (setup.sessions.get(account.id) === session) {
    setup.sessions.delete(account.id)
    setSignIn(setup, account, { kind: 'failed', message: 'The sign-in expired. Try again.' })
  }
}
