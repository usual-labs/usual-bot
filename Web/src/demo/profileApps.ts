/**
 * Port of HermesKit/Stores/Demo+Apps.swift: the demo's apps for one Bot, answered in memory the way
 * Hermes shapes its MCP routes, so the real list code runs and nothing reaches a network. Sign-in
 * finishes on its own without a page. And the apps it connects through the Nous Portal.
 */
import { type GatewayHTTP, GatewayHTTPFailure } from '@/gateway/http'
import type { Connector } from '@/model/apps/ConnectorList'
import { MCPServerList } from '@/model/apps/MCPServerList'

type Row = Record<string, unknown>

function server(
  name: string,
  fields: { url?: string; command?: string; args?: string[]; env?: Record<string, string>; auth?: string; enabled?: boolean; plugin?: string; tools?: Row } = {}
): Row {
  return {
    name,
    transport: fields.url ? 'http' : 'stdio',
    url: fields.url ?? null,
    command: fields.command ?? null,
    args: fields.args ?? [],
    env: fields.env ?? {},
    auth: fields.auth ?? null,
    enabled: fields.enabled ?? true,
    tools: fields.tools ?? null,
    source: fields.plugin ? 'plugin' : 'config',
    plugin: fields.plugin ?? null
  }
}

/**
 * Tools with Hermes 1.0's annotations where the server gives them: `true` reads only, `false` can
 * change things, `null` says nothing.
 */
function tools(name: string): Row[] {
  const list: Array<[string, string, boolean | null]> =
    name === 'github'
      ? [
          ['search_issues', 'Search issues and pull requests', true],
          ['get_pull_request', 'Read a pull request', true],
          ['create_issue', 'Open a new issue', false],
          ['list_commits', 'List recent commits', true]
        ]
      : name === 'linear'
        ? [
            ['list_issues', 'List issues in a team', null],
            ['create_issue', 'Create an issue', null]
          ]
        : name === 'browser'
          ? [
              ['open_page', 'Open a web page', null],
              ['read_page', 'Read the page’s text', null]
            ]
          : [
              ['search', 'Search', null],
              ['fetch', 'Fetch a result', null]
            ]
  return list.map(([toolName, description, readOnly]) => ({
    name: toolName,
    description,
    ...(readOnly === null ? {} : { annotations: { readOnlyHint: readOnly, destructiveHint: !readOnly } })
  }))
}

const catalog: Row[] = [
  {
    name: 'github',
    description: 'Issues, pull requests and code on GitHub',
    transport: 'stdio',
    auth_type: 'env',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-github'],
    required_env: [{ name: 'GITHUB_PERSONAL_ACCESS_TOKEN', prompt: 'GitHub token', required: true }],
    needs_install: false
  },
  {
    name: 'brave-search',
    description: 'Search the web with Brave',
    transport: 'stdio',
    auth_type: 'env',
    command: 'npx',
    args: ['-y', '@brave/brave-search-mcp-server'],
    required_env: [{ name: 'BRAVE_API_KEY', prompt: 'Brave Search API key', required: true }],
    needs_install: false
  },
  {
    name: 'notion',
    description: 'Pages and databases in your Notion workspace',
    transport: 'http',
    auth_type: 'oauth',
    url: 'https://mcp.notion.example.com/mcp',
    required_env: [],
    needs_install: false
  },
  {
    name: 'filesystem',
    description: 'Read and write files in folders you choose',
    transport: 'stdio',
    auth_type: 'none',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem'],
    required_env: [],
    needs_install: false
  }
]

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Answers the MCP routes from memory. Each Bot gets its own. */
export function demoAppsHTTP(): GatewayHTTP {
  const servers = new Map<string, Row>([
    ['github', server('github', { command: 'npx', args: ['-y', '@modelcontextprotocol/server-github'], env: { GITHUB_PERSONAL_ACCESS_TOKEN: '***' }, tools: { exclude: ['create_issue'] } })],
    ['linear', server('linear', { url: 'https://mcp.linear.example.com/mcp', auth: 'oauth', enabled: false })],
    ['browser', server('browser', { command: 'browser-mcp', plugin: 'web-browser' })]
  ])
  let signedIn = false
  let polls = 0
  const fail = (status: number, detail: string) => new GatewayHTTPFailure(status, detail, { detail })
  const change = (name: string, edit: () => void) => {
    const found = servers.get(name)
    if (!found) throw fail(404, `Server '${name}' not found`)
    if (found.plugin) throw fail(409, `Server '${name}' is provided by plugin '${String(found.plugin)}' and cannot be modified`)
    edit()
    return { ok: true }
  }
  const answer = async (method: string, route: string[], body: Row): Promise<unknown> => {
    const [first, name, action] = route
    if (first === 'servers') {
      if (method === 'GET' && !name) return { servers: [...servers.keys()].sort().map((key) => servers.get(key)) }
      if (method === 'POST' && !name) {
        const added = String(body.name ?? '')
        if (servers.has(added)) throw fail(409, `Server '${added}' already exists`)
        servers.set(
          added,
          server(added, {
            url: typeof body.url === 'string' ? body.url : undefined,
            command: typeof body.command === 'string' ? body.command : undefined,
            args: Array.isArray(body.args) ? body.args.map(String) : [],
            auth: body.auth === 'none' || typeof body.auth !== 'string' ? undefined : body.auth
          })
        )
        return { ok: true }
      }
      if (method === 'DELETE' && name && !action) return change(name, () => servers.delete(name))
      if (method === 'PUT' && name && action === 'enabled') return change(name, () => servers.set(name, { ...servers.get(name), enabled: body.enabled !== false }))
      // Hermes 1.0's per-tool switches, which a plugin's server takes too.
      if (method === 'PUT' && name && action === 'tools') {
        const found = servers.get(name)
        if (!found) throw fail(404, `Server '${name}' not found`)
        const include = Array.isArray(body.include) ? body.include : null
        const exclude = Array.isArray(body.exclude) && body.exclude.length > 0 && !include ? body.exclude : null
        const filter = include ? { include } : exclude ? { exclude } : null
        servers.set(name, { ...found, tools: filter })
        return { ok: true, name, tools: filter }
      }
      if (method === 'POST' && name && action === 'test') {
        // A short pause so the demo shows the test running.
        await sleep(700)
        if (servers.get(name)?.auth === 'oauth' && !signedIn) return { ok: false, error: 'OAuth authentication required — no token found.', tools: [] }
        return { ok: true, tools: tools(name) }
      }
      if (method === 'POST' && name && action === 'auth') {
        polls = 0
        return { flow_id: 'demo-flow', status: 'starting', authorization_url: null }
      }
    }
    if (first === 'oauth') {
      if (method === 'DELETE') return { ok: true }
      polls += 1
      if (polls <= 2) return { flow_id: 'demo-flow', status: 'authorization_required', authorization_url: null }
      signedIn = true
      return { flow_id: 'demo-flow', status: 'approved', tools: tools('linear') }
    }
    if (first === 'catalog') {
      if (method === 'GET' && !name) return { entries: catalog.map((entry) => ({ ...entry, installed: servers.has(String(entry.name)) })) }
      if (method === 'POST' && name === 'install') {
        const entry = catalog.find((item) => item.name === body.name)
        if (!entry) throw fail(404, `No catalog entry '${String(body.name)}'`)
        const keys = (entry.required_env as Array<{ name: string }>).map((key) => [key.name, '***'])
        servers.set(
          String(entry.name),
          server(String(entry.name), {
            url: entry.url as string | undefined,
            command: entry.command as string | undefined,
            args: entry.args as string[] | undefined,
            env: Object.fromEntries(keys),
            auth: entry.auth_type === 'oauth' ? 'oauth' : undefined
          })
        )
        return { ok: true, name: entry.name, background: false }
      }
    }
    throw fail(404, 'Not found')
  }
  return (async (path: string, init: { method?: string; body?: unknown } = {}) => {
    const route = path.split('?')[0]!.split('/').filter(Boolean).slice(2).map(decodeURIComponent)
    return answer(init.method ?? 'GET', route, (init.body ?? {}) as Row)
  }) as GatewayHTTP
}

/** One Bot's apps in the demo. */
export function demoAppList(profile: string): MCPServerList {
  const http = demoAppsHTTP()
  const list = new MCPServerList(profile, { http: () => http, rpc: () => null, sessionId: () => null, isUnencrypted: () => false, pollIntervalMs: 900 })
  list.isDemo = true
  return list
}

/** The Apps page's hosted apps. Their links go nowhere; the demo connects without opening them. */
export const demoConnectors: Connector[] = [
  { slug: 'github', name: 'GitHub', summary: 'Issues, pull requests and code', isConnected: true, accountIds: ['demo-github'] },
  { slug: 'google_drive', name: 'Google Drive', summary: 'Docs, sheets and files', isConnected: false, accountIds: [] },
  { slug: 'gmail', name: 'Gmail', summary: 'Read and send email', isConnected: false, accountIds: [] },
  { slug: 'notion', name: 'Notion', summary: 'Pages and databases', isConnected: false, accountIds: [] },
  { slug: 'slack', name: 'Slack', summary: 'Channels and messages', isConnected: false, statusReason: 'The Slack token was revoked. Connect again.', accountIds: [] }
]
