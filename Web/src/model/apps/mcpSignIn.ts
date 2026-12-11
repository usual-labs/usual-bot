/**
 * Port of HermesKit/Apps/MCPServerList+SignIn.swift.
 *
 * Sign-in for servers that use the provider's own web page (OAuth). The gateway runs the flow: it
 * hands back the provider's page, the provider sends the browser back to the gateway's own
 * callback, and the gateway keeps the token. The page opens the provider's page and asks how it's
 * going. On the web the browser, not our server, follows the provider back to the gateway, so the
 * gateway's address has to open in this browser.
 */
import { describeError } from '@/gateway/errors'
import type { GatewayHTTP } from '@/gateway/http'
import type { MCPServerList } from '@/model/apps/MCPServerList'
import { isFromPlugin, type MCPServer, parseTools } from '@/model/apps/mcpServer'
import { escapePart, isStatus } from '@/model/profile/http'
import { isObject, str } from '@/model/routines/routine'

interface Flow {
  flowId?: string
  status: string
  authorizationUrl?: string
  error?: string
  tools: unknown
}

/** The gateway forgets a flow after 15 minutes; stop asking a little after that. */
const signInLimitMs = 16 * 60_000

function parseFlow(value: unknown): Flow {
  const row = isObject(value) ? value : {}
  return { flowId: str(row.flow_id), status: str(row.status) ?? '', authorizationUrl: str(row.authorization_url), error: str(row.error), tools: row.tools }
}

/**
 * Starts signing in to `server`, opens the provider's page with `open`, and waits until the gateway
 * has the token, the flow fails or it's cancelled. Success lists the server's tools. `open` gets
 * `null` when there's no page to show, so a tab opened ahead can close.
 */
export async function signIn(list: MCPServerList, server: MCPServer, open: (url: string | null) => void) {
  const http = list.options.http()
  if (isFromPlugin(server) || list.flows.has(server.name) || !http) {
    open(null)
    return
  }
  list.clearMessages()
  list.setSignIn(server.name, { kind: 'starting' })
  let flow: Flow
  try {
    // The gateway waits up to 30 s for the provider before it answers.
    flow = parseFlow(await http(list.path(`/api/mcp/servers/${escapePart(server.name)}/auth`), { method: 'POST' }))
  } catch (error) {
    list.setSignIn(server.name, { kind: 'failed', message: describeError(error) })
    open(null)
    return
  }
  if (settle(list, server, flow)) {
    open(null)
    return
  }
  // Cancelled while the gateway was starting it: let the gateway know too.
  if (!list.signIns.has(server.name) && flow.flowId) {
    open(null)
    await http(`/api/mcp/oauth/flows/${escapePart(flow.flowId)}`, { method: 'DELETE' }).catch(() => undefined)
    return
  }
  if (!flow.flowId) {
    list.setSignIn(server.name, { kind: 'failed', message: 'The gateway didn’t start the sign-in.' })
    open(null)
    return
  }
  list.flows.set(server.name, flow.flowId)
  const page = webPage(flow.authorizationUrl)
  if (page) list.setSignIn(server.name, { kind: 'waiting' })
  open(page)
  await wait(list, server, flow.flowId, http)
}

/** Stops a sign-in that's waiting, here and on the gateway. */
export async function cancelSignIn(list: MCPServerList, server: MCPServer) {
  list.setSignIn(server.name, null)
  const flowId = list.flows.get(server.name)
  list.flows.delete(server.name)
  const http = list.options.http()
  if (!flowId || !http) return
  await http(`/api/mcp/oauth/flows/${escapePart(flowId)}`, { method: 'DELETE' }).catch(() => undefined)
}

function webPage(address: string | undefined): string | null {
  if (!address) return null
  try {
    const url = new URL(address)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null
  } catch {
    return null
  }
}

async function wait(list: MCPServerList, server: MCPServer, flowId: string, http: GatewayHTTP) {
  const deadline = Date.now() + signInLimitMs
  while (list.flows.get(server.name) === flowId && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, list.options.pollIntervalMs))
    if (list.flows.get(server.name) !== flowId) return
    try {
      const flow = parseFlow(await http(`/api/mcp/oauth/flows/${escapePart(flowId)}`))
      if (settle(list, server, flow)) return
      if (flow.status === 'authorization_required' && list.signIns.get(server.name)?.kind === 'starting') list.setSignIn(server.name, { kind: 'waiting' })
    } catch (error) {
      if (isStatus(error, 404)) {
        list.flows.delete(server.name)
        list.setSignIn(server.name, { kind: 'failed', message: 'The sign-in expired. Try again.' })
        return
      }
      // A dropped connection mid-wait isn't the end of the sign-in; ask again.
    }
  }
  if (list.flows.get(server.name) === flowId) {
    list.flows.delete(server.name)
    list.setSignIn(server.name, { kind: 'failed', message: 'The sign-in expired. Try again.' })
  }
}

/** Settles a flow that's approved or failed. False while it's still going. */
function settle(list: MCPServerList, server: MCPServer, flow: Flow): boolean {
  if (flow.status === 'approved') {
    list.flows.delete(server.name)
    list.setSignIn(server.name, null)
    list.setCheck(server.name, { kind: 'passed', tools: parseTools(flow.tools) })
    list.notice = `Signed in to “${server.name}”.`
    list.notify()
    return true
  }
  if (flow.status === 'error') {
    list.flows.delete(server.name)
    list.setSignIn(server.name, { kind: 'failed', message: flow.error ?? 'The sign-in didn’t finish.' })
    return true
  }
  return false
}
