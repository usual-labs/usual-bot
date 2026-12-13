/**
 * Port of HermesKit/Apps/MCPServer.swift's `MCPToolFilter` and `MCPTool.Effect`, and
 * MCPServerList+Tools.swift: which of an app's tools the Bot gets, switched one at a time through
 * Hermes 1.0's `PUT /api/mcp/servers/{name}/tools`. The change is saved to the server's `tools`
 * setting (a plugin's server keeps it under `plugins.mcp_tools`) and, like the app's own switch,
 * reaches running chats when they're applied.
 */
import { describeError } from '@/gateway/errors'
import { GatewayHTTPFailure } from '@/gateway/http'
import type { MCPServer } from '@/model/apps/mcpServer'
import type { MCPServerList } from '@/model/apps/MCPServerList'
import { escapePart } from '@/model/profile/http'
import { isObject } from '@/model/routines/routine'

/**
 * A server's `tools` setting: `include` lists the only tools the Bot gets (even none), and
 * otherwise `exclude` lists the ones it doesn't. Entries can be globs like `delete_*`.
 */
export interface MCPToolFilter {
  include: string[] | null
  exclude: string[]
}

/** What a server says a tool does to things, from its MCP annotations (Hermes 1.0 on). */
export type ToolEffect = 'readsOnly' | 'changesThings'

const strings = (value: unknown) => (Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : null)

/** A server row's `tools`; `undefined` when it has none. */
export function parseToolFilter(value: unknown): MCPToolFilter | undefined {
  if (!isObject(value)) return undefined
  return { include: strings(value.include), exclude: strings(value.exclude) ?? [] }
}

/** A tool's `annotations`: read-only, or changes things; `undefined` when the server doesn't say. */
export function parseToolEffect(annotations: unknown): ToolEffect | undefined {
  if (!isObject(annotations)) return undefined
  if (annotations.readOnlyHint === true) return 'readsOnly'
  if (annotations.readOnlyHint === false || annotations.destructiveHint === true) return 'changesThings'
  return undefined
}

/** A tool's effect in words, beside its name. */
export function toolEffectWords(effect: ToolEffect | undefined): string | null {
  return effect === 'readsOnly' ? 'Reads only' : effect === 'changesThings' ? 'Can change things' : null
}

/** `fnmatch`, as Hermes matches them: `*`, `?` and `[…]`, case and all. */
export function matchesTool(tool: string, pattern: string): boolean {
  if (tool === pattern) return true
  let source = ''
  for (let index = 0; index < pattern.length; index++) {
    const character = pattern[index]!
    if (character === '*') source += '.*'
    else if (character === '?') source += '.'
    else if (character === '[') {
      const end = pattern.indexOf(']', index + 2)
      if (end < 0) {
        source += '\\['
        continue
      }
      let set = pattern.slice(index + 1, end)
      const negated = set.startsWith('!')
      if (negated) set = set.slice(1)
      source += `[${negated ? '^' : ''}${set.replace(/[\\\]^]/gu, (match) => `\\${match}`)}]`
      index = end
    } else source += character.replace(/[.*+?^${}()|[\]\\/]/gu, (match) => `\\${match}`)
  }
  try {
    return new RegExp(`^${source}$`, 'su').test(tool)
  } catch {
    return false
  }
}

export function toolAllowed(filter: MCPToolFilter | undefined, tool: string): boolean {
  if (!filter) return true
  if (filter.include) return filter.include.some((pattern) => matchesTool(tool, pattern))
  return !filter.exclude.some((pattern) => matchesTool(tool, pattern))
}

/**
 * The filter with one tool switched, keeping its kind: an `include` list stays one (Hermes treats an
 * empty one as "none"), an `exclude` list drops entries the tool matched.
 */
export function switchingTool(filter: MCPToolFilter | undefined, tool: string, on: boolean): MCPToolFilter {
  const current = filter ?? { include: null, exclude: [] }
  if (current.include) {
    const include = current.include.filter((name) => name !== tool)
    return { ...current, include: on ? [...include, tool] : include }
  }
  const exclude = current.exclude.filter((pattern) => !matchesTool(tool, pattern))
  return { ...current, exclude: on ? exclude : [...exclude, tool] }
}

/**
 * Hermes decodes `%2F` before routing, so a name with "/" (some plugins' servers) only reaches the
 * routes declared `{name:path}`, which is sign-in alone.
 */
export const isReachableByName = (server: MCPServer) => !server.name.includes('/')

/** A server name no one has, so the check below finds the route without changing anything. */
export const routeCheckName = 'usual-bot-route-check-0'

/**
 * Finds out once whether the gateway has the tools route. It asks the route about a server that
 * doesn't exist: Hermes 1.0 answers 404 naming it and saves nothing; an older gateway has no such
 * route and answers 404 or 405 without the name.
 */
export async function checkToolSwitches(list: MCPServerList) {
  const http = list.options.http()
  if (list.canSwitchTools !== null || !http) return
  try {
    await http(list.path(`/api/mcp/servers/${routeCheckName}/tools`), { method: 'PUT', body: { profile: list.profile } })
    list.setCanSwitchTools(true)
  } catch (error) {
    // Offline, signed out or a server error says nothing about the route; ask again next time.
    if (!(error instanceof GatewayHTTPFailure)) return
    if (error.status === 404) list.setCanSwitchTools(error.says(routeCheckName))
    else if (error.status === 405) list.setCanSwitchTools(false)
  }
}

/** Whether a server's tools can be switched here. */
export function switchesTools(list: MCPServerList, server: MCPServer): boolean {
  return list.canSwitchTools === true && isReachableByName(server)
}

/** Turns one of a server's tools on or off. The switch moves at once and moves back if the gateway refuses. */
export async function setTool(list: MCPServerList, tool: string, on: boolean, server: MCPServer) {
  const http = list.options.http()
  const before = list.server(server.name)?.toolFilter
  if (!http || !switchesTools(list, server) || !list.server(server.name)) return
  list.clearMessages()
  const after = switchingTool(before, tool, on)
  list.setToolFilter(server.name, after)
  try {
    await http(list.path(`/api/mcp/servers/${escapePart(server.name)}/tools`), { method: 'PUT', body: { ...(after.include ? { include: after.include } : {}), exclude: after.exclude, profile: list.profile } })
    list.needsApply = true
  } catch (error) {
    list.setToolFilter(server.name, before)
    list.problem = `Couldn’t turn ${on ? 'on' : 'off'} “${tool}”: ${describeError(error)}`
  }
  list.notify()
}
