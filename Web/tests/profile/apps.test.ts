/** Port of MCPServerListTests.swift and ConnectorListTests.swift: a Bot's apps and its connected apps. */
import { describe, expect, it, vi } from 'vitest'
import { GatewayHTTPFailure } from '@/gateway/http'
import { mergeConnectors } from '@/model/apps/ConnectorList'
import { ConnectorList } from '@/model/apps/ConnectorList'
import { MCPServerList, serverStatus } from '@/model/apps/MCPServerList'
import { cancelSignIn, signIn } from '@/model/apps/mcpSignIn'
import { draftBody, draftHasSecret, draftIsComplete, emptyServerDraft, makeServer, parseServer, scrubSecrets, serverLocation, splitArguments } from '@/model/apps/mcpServer'
import { isUnencrypted } from '@/model/profile/ProfileFeatures'
import { demoAppsHTTP } from '@/demo/profileApps'
import { FakeLink, fakeHTTP, settle } from '../model/fakes'

type Routes = Parameters<typeof fakeHTTP>[0]

function apps(routes: Routes, fields: { unencrypted?: boolean; session?: string | null; rpc?: FakeLink | null } = {}) {
  const http = fakeHTTP(routes)
  const list = new MCPServerList('ops', {
    http: () => http,
    rpc: () => fields.rpc ?? null,
    sessionId: () => fields.session ?? null,
    isUnencrypted: () => fields.unencrypted ?? false,
    pollIntervalMs: 1
  })
  return { http, list }
}

const listing = {
  servers: [
    { name: 'github', transport: 'stdio', command: '/usr/local/bin/npx', args: ['-y', '@modelcontextprotocol/server-github'], env: { GITHUB_TOKEN: '***', EMPTY: '' }, enabled: true, source: 'config' },
    { name: 'linear', transport: 'http', url: 'https://mcp.linear.example.com/mcp', auth: 'oauth', enabled: false, source: 'config' },
    { name: 'browser', command: 'browser-mcp', source: 'plugin', plugin: 'web-browser' },
    { transport: 'stdio' }
  ]
}

describe('servers', () => {
  it('reads a server, keeping only the names of the values set for it', () => {
    const [github, linear, browser] = listing.servers.map(parseServer)
    expect(github).toMatchObject({ command: '/usr/local/bin/npx', envNames: ['GITHUB_TOKEN'], enabled: true, plugin: undefined })
    expect(serverLocation(github!)).toBe('npx @modelcontextprotocol/server-github')
    expect(serverLocation(linear!)).toBe('mcp.linear.example.com')
    expect(browser!.plugin).toBe('web-browser')
    expect(parseServer(listing.servers[3])).toBeNull()
  })

  it('splits arguments, keeping quoted words together', () => {
    expect(splitArguments('-y "my server" --flag  x')).toEqual(['-y', 'my server', '--flag', 'x'])
    expect(splitArguments('""')).toEqual([''])
  })

  it('describes a server the way the gateway’s add route takes it', () => {
    const web = { ...emptyServerDraft(), name: ' notes ', url: 'https://mcp.example.com/mcp', auth: 'token' as const, token: ' sk-123 ' }
    expect(draftIsComplete(web)).toBe(true)
    expect(draftHasSecret(web)).toBe(true)
    expect(draftBody(web, 'ops')).toEqual({ name: 'notes', url: 'https://mcp.example.com/mcp', args: [], auth: 'header', bearer_token: 'sk-123', profile: 'ops' })
    expect(draftIsComplete({ ...web, token: '' })).toBe(false)
    expect(draftIsComplete({ ...web, url: 'ftp://mcp.example.com' })).toBe(false)
    const program = { ...emptyServerDraft(), name: 'files', kind: 'program' as const, command: 'npx', arguments: '-y @mcp/files "/Users/me/My Notes"' }
    expect(draftBody(program, 'ops')).toEqual({ name: 'files', command: 'npx', args: ['-y', '@mcp/files', '/Users/me/My Notes'], auth: 'none', profile: 'ops' })
    expect(draftHasSecret(program)).toBe(false)
  })

  it('takes secrets out of what it shows', () => {
    expect(scrubSecrets('Bad header sk-LONGER-123 and sk-LONG', ['sk-LONG', 'sk-LONGER-123'])).toBe('Bad header [hidden] and [hidden]')
    expect(scrubSecrets('token=abc password: hunter2')).toBe('token=[hidden] password: [hidden]')
    expect(scrubSecrets('card 4242 4242 4242 4242 declined')).toBe('card [hidden] declined')
  })

  it('knows when a token would cross the network unencrypted', () => {
    expect(isUnencrypted('https://hermes.example.com')).toBe(false)
    expect(isUnencrypted('http://hermes.example.com:9119')).toBe(true)
  })
})

describe('the app list', () => {
  it('loads the profile’s servers', async () => {
    const { http, list } = apps({ 'GET /api/mcp/servers?profile=ops': () => listing })
    await list.refresh()
    expect(list.servers.map((server) => server.name)).toEqual(['github', 'linear', 'browser'])
    expect(http.calls).toEqual(['GET /api/mcp/servers?profile=ops'])
  })

  it('switches a server, and moves the switch back when the gateway refuses', async () => {
    let sent: unknown = null
    const { list } = apps({
      'GET /api/mcp/servers?profile=ops': () => listing,
      'PUT /api/mcp/servers/linear/enabled?profile=ops': (body) => {
        sent = body
        return { ok: true }
      }
    })
    await list.refresh()
    await list.setEnabled(true, list.server('linear')!)
    expect(sent).toEqual({ enabled: true, profile: 'ops' })
    expect(list.server('linear')!.enabled).toBe(true)
    expect(list.needsApply).toBe(true)
    await list.setEnabled(false, list.server('github')!)
    expect(list.server('github')!.enabled).toBe(true)
    expect(list.problem).toMatch(/^Couldn’t turn off “github”/)
    // A plugin's server can't be changed here.
    await list.setEnabled(false, list.server('browser')!)
    expect(list.server('browser')!.enabled).toBe(true)
  })

  it('adds a server, and never shows the token it was given', async () => {
    let sent: unknown = null
    const { list } = apps({
      'POST /api/mcp/servers?profile=ops': (body) => {
        sent = body
        throw new GatewayHTTPFailure(400, 'Bad token sk-secret-1', { detail: 'Bad token sk-secret-1' })
      }
    })
    const draft = { ...emptyServerDraft(), name: 'notes', url: 'https://mcp.example.com/mcp', auth: 'token' as const, token: 'sk-secret-1' }
    expect(await list.add(draft)).toBe(false)
    expect((sent as Record<string, unknown>).bearer_token).toBe('sk-secret-1')
    expect(list.problem).toContain('Couldn’t add “notes”')
    expect(list.problem).not.toContain('sk-secret-1')
  })

  it('won’t send a token over plain HTTP without a say-so', async () => {
    const { http, list } = apps({ 'POST /api/mcp/servers?profile=ops': () => ({ ok: true }), 'GET /api/mcp/servers?profile=ops': () => listing }, { unencrypted: true })
    const draft = { ...emptyServerDraft(), name: 'notes', url: 'https://mcp.example.com/mcp', auth: 'token' as const, token: 'sk-1' }
    expect(await list.add(draft)).toBe(false)
    expect(http.calls).toEqual([])
    expect(await list.add(draft, true)).toBe(true)
    expect(http.calls).toEqual(['POST /api/mcp/servers?profile=ops', 'GET /api/mcp/servers?profile=ops'])
  })

  it('removes a server, escaping its name', async () => {
    const { http, list } = apps({
      'GET /api/mcp/servers?profile=ops': () => ({ servers: [{ name: 'my notes' }] }),
      'DELETE /api/mcp/servers/my%20notes?profile=ops': () => ({ ok: true })
    })
    await list.refresh()
    expect(await list.remove(list.server('my notes')!)).toBe(true)
    expect(http.calls[1]).toBe('DELETE /api/mcp/servers/my%20notes?profile=ops')
    expect(list.servers).toEqual([])
  })

  it('tests a connection and says what came back', async () => {
    const { list } = apps({
      'POST /api/mcp/servers/github/test?profile=ops': () => ({ ok: true, tools: [{ name: 'search_issues', description: 'Search' }] }),
      'POST /api/mcp/servers/linear/test?profile=ops': () => ({ ok: false, error: 'OAuth authentication required — no token found.' }),
      'POST /api/mcp/servers/broken/test?profile=ops': () => ({ ok: false, error: 'spawn ENOENT' })
    })
    const github = makeServer({ name: 'github' })
    await list.test(github)
    expect(serverStatus(list, github)).toEqual({ words: '1 tool', isProblem: false })
    await list.test(makeServer({ name: 'linear' }))
    expect(list.checks.get('linear')).toEqual({ kind: 'failed', message: 'Sign in first, then test again.' })
    const broken = makeServer({ name: 'broken' })
    await list.test(broken)
    expect(list.checks.get('broken')).toEqual({ kind: 'failed', message: 'It didn’t connect: spawn ENOENT' })
    expect(serverStatus(list, broken)).toEqual({ words: 'Didn’t connect', isProblem: true })
    expect(serverStatus(list, makeServer({ name: 'off', enabled: false }))).toEqual({ words: 'Off', isProblem: false })
  })

  it('installs from the catalog with only the values given', async () => {
    let sent: unknown = null
    const { list } = apps({
      'GET /api/mcp/catalog?profile=ops': () => ({ entries: [{ name: 'brave-search', auth_type: 'env', required_env: [{ name: 'BRAVE_API_KEY' }] }] }),
      'POST /api/mcp/catalog/install?profile=ops': (body) => {
        sent = body
        return { ok: true, background: false }
      },
      'GET /api/mcp/servers?profile=ops': () => ({ servers: [{ name: 'brave-search' }] })
    })
    await list.loadCatalog()
    const entry = list.catalog[0]!
    expect(entry.requiredEnv).toEqual([{ name: 'BRAVE_API_KEY', prompt: undefined, required: true }])
    expect(await list.install(entry, { BRAVE_API_KEY: 'key-1', OPTIONAL: '' })).toBe(true)
    expect(sent).toEqual({ name: 'brave-search', env: { BRAVE_API_KEY: 'key-1' }, enable: true, profile: 'ops' })
    expect(list.server('brave-search')).not.toBeNull()
  })

  it('applies changes through the Bot’s open chat, and asks for one without it', async () => {
    const link = new FakeLink()
    link.answers['reload.mcp'] = () => ({ status: 'reloaded', unavailable: ['linear'] })
    const { list } = apps({}, { rpc: link, session: 'chat-ops' })
    list.needsApply = true
    await list.applyNow()
    expect(link.sent).toEqual([{ method: 'reload.mcp', params: { session_id: 'chat-ops', profile: 'ops', confirm: true } }])
    expect(list.needsApply).toBe(false)
    expect(list.notice).toBe('Applied, but these didn’t connect: linear.')
    const closed = apps({}, { rpc: link, session: null }).list
    await closed.applyNow()
    expect(closed.problem).toBe('Open a chat with this Bot first, then apply.')
  })
})

describe('signing in', () => {
  it('waits for the gateway to get the token, then lists the tools', async () => {
    const http = demoAppsHTTP()
    const list = new MCPServerList('ops', { http: () => http, rpc: () => null, sessionId: () => null, isUnencrypted: () => false, pollIntervalMs: 1 })
    await list.refresh()
    const linear = list.server('linear')!
    const opened: Array<string | null> = []
    await signIn(list, linear, (url) => opened.push(url))
    expect(opened).toEqual([null])
    expect(list.signIns.size).toBe(0)
    expect(list.checks.get('linear')).toMatchObject({ kind: 'passed' })
    expect(list.notice).toBe('Signed in to “linear”.')
  })

  it('opens the provider’s page, and says when the flow has gone', async () => {
    const { list } = apps({
      'POST /api/mcp/servers/linear/auth?profile=ops': () => ({ flow_id: 'f1', status: 'authorization_required', authorization_url: 'https://linear.example.com/oauth' })
    })
    const opened: Array<string | null> = []
    await signIn(list, makeServer({ name: 'linear', auth: 'oauth' }), (url) => opened.push(url))
    expect(opened).toEqual(['https://linear.example.com/oauth'])
    expect(list.signIns.get('linear')).toEqual({ kind: 'failed', message: 'The sign-in expired. Try again.' })
  })

  it('cancels here and on the gateway', async () => {
    const { http, list } = apps({
      'POST /api/mcp/servers/linear/auth?profile=ops': () => ({ flow_id: 'f1', status: 'authorization_required', authorization_url: 'https://linear.example.com/oauth' }),
      'GET /api/mcp/oauth/flows/f1': () => ({ flow_id: 'f1', status: 'authorization_required' }),
      'DELETE /api/mcp/oauth/flows/f1': () => ({ ok: true })
    })
    const server = makeServer({ name: 'linear', auth: 'oauth' })
    const waiting = signIn(list, server, () => undefined)
    await vi.waitFor(() => expect(list.signIns.get('linear')).toEqual({ kind: 'waiting' }))
    await cancelSignIn(list, server)
    await waiting
    expect(list.signIns.size).toBe(0)
    expect(http.calls).toContain('DELETE /api/mcp/oauth/flows/f1')
  })
})

describe('connected apps', () => {
  it('merges the catalog with what’s connected, connected first', () => {
    const merged = mergeConnectors(
      {
        connectors: [
          { connector: 'Gmail', connected: true },
          { connector: 'slack', connected: false, status_reason: 'Token revoked' },
          { connector: 'hidden', enabled: false },
          { connector: 'linear_app', connected: true }
        ]
      },
      { connectors: [{ slug: 'gmail', name: 'Gmail', description: 'Mail' }, { slug: 'slack', name: 'Slack' }, { slug: 'notion', name: 'Notion' }] },
      { accounts: [{ connector: 'gmail', connection_id: 'a1' }, { connector: 'gmail', connection_id: 'a2', disabled: true }] }
    )
    expect(merged.map((connector) => [connector.slug, connector.isConnected])).toEqual([
      ['gmail', true],
      ['linear_app', true],
      ['notion', false],
      ['slack', false]
    ])
    expect(merged[0]).toMatchObject({ summary: 'Mail', accountIds: ['a1'] })
    expect(merged[3]!.statusReason).toBe('Token revoked')
  })

  it('says when a Bot has no hosted apps', async () => {
    const link = new FakeLink()
    link.answers['connectors.list'] = () => ({ available: false })
    const list = new ConnectorList('ops', () => link)
    await list.refresh()
    expect(list.phase).toBe('unavailable')
    expect(link.sent[0]).toEqual({ method: 'connectors.list', params: { owner: { type: 'account' }, profile: 'ops' } })
  })

  it('connects through the vendor’s page and disconnects every account', async () => {
    const link = new FakeLink()
    let polls = 0
    link.answers['connectors.list'] = () => ({ available: true, connectors: [{ connector: 'gmail', connected: polls > 0 }] })
    link.answers['connectors.catalog'] = () => ({ connectors: [{ slug: 'gmail', name: 'Gmail' }] })
    link.answers['connectors.accounts'] = () => ({ accounts: polls > 0 ? [{ connector: 'gmail', connection_id: 'c1' }] : [] })
    link.answers['connectors.connect'] = () => ({ op_id: 'op1', targets: [{ name: 'gmail', state: 'initiated', connect_url: 'https://portal.example.com/gmail' }] })
    link.answers['connectors.operation.status'] = () => {
      polls++
      return { op_id: 'op1', targets: [{ name: 'gmail', state: 'connected' }] }
    }
    link.answers['connectors.accounts.remove'] = () => ({ ok: true })
    const list = new ConnectorList('ops', () => link, 1)
    await list.refresh()
    const opened: Array<string | null> = []
    await list.connect(list.connectors[0]!, (url) => opened.push(url))
    expect(opened).toEqual(['https://portal.example.com/gmail'])
    expect(list.notice).toBe('Connected Gmail.')
    await settle()
    await vi.waitFor(() => expect(list.connectors[0]!.accountIds).toEqual(['c1']))
    await list.disconnect(list.connectors[0]!)
    expect(link.sent.filter((call) => call.method === 'connectors.accounts.remove')).toEqual([
      { method: 'connectors.accounts.remove', params: { profile: 'ops', connection_id: 'c1' } }
    ])
  })
})
