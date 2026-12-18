/** Port of MCPToolSwitchTests.swift: Hermes 1.0's Apps, with no catalog, per-tool switches and tool annotations. */
import { describe, expect, it } from 'vitest'
import { type GatewayHTTP, GatewayHTTPFailure } from '@/gateway/http'
import { catalogTitle, parseCatalogEntry } from '@/model/apps/mcpServer'
import { MCPServerList } from '@/model/apps/MCPServerList'
import { checkToolSwitches, matchesTool, setTool, switchesTools, switchingTool, toolAllowed } from '@/model/apps/mcpTools'
import { demoAppList } from '@/demo/profileApps'
import { settle } from '../model/fakes'

const listing = {
  servers: [
    { name: 'github', transport: 'stdio', command: 'npx', args: [], env: {}, enabled: true, tools: { exclude: ['create_*'], prompts: false }, source: 'config' },
    { name: 'notes', transport: 'http', url: 'https://notes.example.com/mcp', args: [], env: {}, enabled: true, tools: { include: [] }, source: 'config' },
    { name: 'acme/files', transport: 'stdio', command: 'files-mcp', args: [], env: {}, enabled: true, tools: null, source: 'plugin', plugin: 'acme' }
  ]
}

const routeMissing = () => new GatewayHTTPFailure(404, 'Server not found', { detail: "Server 'usual-bot-route-check-0' not found" })

/** A list loaded from `listing`, whose other requests `answer` takes. */
async function loaded(answer: (path: string, method: string, body: unknown) => unknown) {
  const calls: Array<{ path: string; method: string; body: unknown }> = []
  const http = (async (path: string, init: { method?: string; body?: unknown } = {}) => {
    const method = init.method ?? 'GET'
    calls.push({ path, method, body: init.body })
    if (method === 'GET' && path.startsWith('/api/mcp/servers?')) return listing
    return answer(path, method, init.body)
  }) as GatewayHTTP
  const list = new MCPServerList('default', { http: () => http, rpc: () => null, sessionId: () => null, isUnencrypted: () => false, pollIntervalMs: 1 })
  await list.refresh()
  return { list, calls }
}

const fail = (status: number, detail: string) => () => {
  throw new GatewayHTTPFailure(status, `${detail} (HTTP ${status})`, { detail })
}

describe('the catalog on Hermes 1.0', () => {
  it('takes an empty catalog to mean Hermes dropped it', async () => {
    const { list } = await loaded(() => ({ entries: [], diagnostics: [] }))
    await list.loadCatalog()
    expect(list.catalogRemoved).toBe(true)
  })

  it('switches to Custom when installing answers that it’s gone', async () => {
    const { list } = await loaded(fail(410, 'The MCP catalog was removed. Add the server with `hermes mcp add`.'))
    const entry = parseCatalogEntry({ name: 'brave-search', description: '' })!
    expect(await list.install(entry, {}, false)).toBe(false)
    expect(list.catalogRemoved).toBe(true)
    expect(list.problem).toBe('Hermes no longer has a catalog. Add “brave-search” under Custom.')
  })

  it('names entries by their connected account, or by their ID’s words', () => {
    const names = new Map([
      ['github', 'GitHub'],
      ['google_drive', 'Google Drive']
    ])
    const entry = (fields: Record<string, unknown>) => parseCatalogEntry({ description: '', ...fields })!
    expect(catalogTitle(entry({ name: 'github' }), names)).toBe('GitHub')
    expect(catalogTitle(entry({ name: 'gdrive', connector_slug: 'Google_Drive' }), names)).toBe('Google Drive')
    expect(catalogTitle(entry({ name: 'brave-search' }), names)).toBe('Brave Search')
  })
})

describe('tool switches', () => {
  it('reads the tool filter, globs and all', async () => {
    const { list } = await loaded(() => ({}))
    const [github, notes, files] = list.servers
    expect(toolAllowed(github!.toolFilter, 'create_issue')).toBe(false)
    expect(toolAllowed(github!.toolFilter, 'search_issues')).toBe(true)
    // An empty include list lets nothing through.
    expect(toolAllowed(notes!.toolFilter, 'search')).toBe(false)
    expect(toolAllowed(files!.toolFilter, 'anything')).toBe(true)
  })

  it('matches the way fnmatch does', () => {
    expect(matchesTool('read_file', 'read_?ile')).toBe(true)
    expect(matchesTool('read_file', 'read_[!f]ile')).toBe(false)
    expect(matchesTool('read.file', 'read_file')).toBe(false)
    expect(matchesTool('a[b', 'a[b')).toBe(true)
  })

  it('keeps the filter’s kind when switching', () => {
    const exclude = { include: null, exclude: ['create_*', 'delete'] }
    expect(switchingTool(exclude, 'create_issue', true)).toEqual({ include: null, exclude: ['delete'] })
    expect(switchingTool(exclude, 'list', false)).toEqual({ include: null, exclude: ['create_*', 'delete', 'list'] })
    const include = { include: ['read'], exclude: [] }
    expect(switchingTool(include, 'read', false)).toEqual({ include: [], exclude: [] })
    expect(switchingTool(include, 'write', true)).toEqual({ include: ['read', 'write'], exclude: [] })
  })

  it('finds the tools route without changing a server', async () => {
    const { list, calls } = await loaded(() => {
      throw routeMissing()
    })
    await checkToolSwitches(list)
    expect(list.canSwitchTools).toBe(true)
    const probe = calls.at(-1)!
    expect(probe.method).toBe('PUT')
    expect(probe.path.split('?')[0]).toBe('/api/mcp/servers/usual-bot-route-check-0/tools')
    expect(probe.body).toEqual({ profile: 'default' })
    // A plugin's server named with "/" can't reach the route.
    expect(switchesTools(list, list.servers[0]!)).toBe(true)
    expect(switchesTools(list, list.servers[2]!)).toBe(false)
  })

  it('knows an older gateway has none', async () => {
    for (const [status, detail] of [
      [405, 'Method Not Allowed'],
      [404, 'Not Found']
    ] as const) {
      const { list } = await loaded(fail(status, detail))
      await checkToolSwitches(list)
      expect(list.canSwitchTools).toBe(false)
      expect(switchesTools(list, list.servers[0]!)).toBe(false)
    }
  })

  it('asks again after a failure that says nothing about the route', async () => {
    const { list } = await loaded(() => {
      throw new TypeError('Failed to fetch')
    })
    await checkToolSwitches(list)
    expect(list.canSwitchTools).toBe(null)
  })

  it('switches one tool and asks to apply', async () => {
    const { list, calls } = await loaded((path) => {
      if (path.includes('route-check')) throw routeMissing()
      return { ok: true }
    })
    await checkToolSwitches(list)
    await setTool(list, 'create_issue', true, list.servers[0]!)
    const put = calls.at(-1)!
    expect(put.path.split('?')[0]).toBe('/api/mcp/servers/github/tools')
    expect(put.body).toEqual({ exclude: [], profile: 'default' })
    expect(toolAllowed(list.servers[0]!.toolFilter, 'create_issue')).toBe(true)
    expect(list.needsApply).toBe(true)
  })

  it('moves a refused switch back', async () => {
    const { list } = await loaded((path) => {
      if (path.includes('route-check')) throw routeMissing()
      return fail(403, 'MCP tool settings cannot be changed in a managed install')()
    })
    await checkToolSwitches(list)
    await setTool(list, 'search_issues', false, list.servers[0]!)
    expect(toolAllowed(list.servers[0]!.toolFilter, 'search_issues')).toBe(true)
    expect(list.needsApply).toBe(false)
    expect(list.problem).toBe('Couldn’t turn off “search_issues”: MCP tool settings cannot be changed in a managed install (HTTP 403)')
  })

  it('doesn’t test a name with "/" over a route that can’t reach it', async () => {
    const { list, calls } = await loaded(() => ({ ok: true, tools: [] }))
    await list.test(list.servers[2]!)
    expect(list.checks.get('acme/files')).toEqual({ kind: 'failed', message: 'Hermes can’t test an app with “/” in its name from here.' })
    expect(calls).toHaveLength(1)
  })

  it('says what tools do from their annotations', async () => {
    const { list } = await loaded(() => ({
      ok: true,
      tools: [
        { name: 'read', description: 'Read', annotations: { readOnlyHint: true } },
        { name: 'wipe', description: 'Wipe', annotations: { destructiveHint: true } },
        { name: 'plain', description: 'Plain' }
      ]
    }))
    await list.test(list.servers[0]!)
    const check = list.checks.get('github')
    expect(check?.kind === 'passed' && check.tools.map((tool) => tool.effect)).toEqual(['readsOnly', 'changesThings', undefined])
  })

  it('has a tool off and labels in the demo', async () => {
    const list = demoAppList('default')
    await list.refresh()
    await checkToolSwitches(list)
    expect(list.canSwitchTools).toBe(true)
    const github = list.server('github')!
    expect(toolAllowed(github.toolFilter, 'create_issue')).toBe(false)
    await list.test(github)
    await settle()
    const check = list.checks.get('github')
    expect(check?.kind === 'passed' && check.tools.find((tool) => tool.name === 'create_issue')?.effect).toBe('changesThings')
    await setTool(list, 'create_issue', true, github)
    expect(list.problem).toBe(null)
    await list.refresh()
    expect(toolAllowed(list.server('github')!.toolFilter, 'create_issue')).toBe(true)
  })
})
