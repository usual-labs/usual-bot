/** Port of HermesKit/Apps/MCPServer.swift. */
import { targetTitle } from '@/model/apps/connectionTarget'
import { type MCPToolFilter, parseToolEffect, parseToolFilter, type ToolEffect } from '@/model/apps/mcpTools'
import { isObject, str } from '@/model/routines/routine'

/**
 * An MCP server in a Bot's profile, which the app calls an app. The gateway sends env values
 * masked; only their names are kept here.
 */
export interface MCPServer {
  name: string
  /** Set for a server reached over the web. */
  url?: string
  /** Set for a server the gateway runs as a program. */
  command?: string
  args: string[]
  /** The env values set for it, by name only. */
  envNames: string[]
  /** `oauth`, `header`, or absent for none. */
  auth?: string
  enabled: boolean
  /** The plugin that provides it. Such a server can't be switched or removed here, only its tools. */
  plugin?: string
  /** Which of its tools the Bot gets, when that's narrowed (mcpTools.ts). */
  toolFilter?: MCPToolFilter
}

export function makeServer(fields: Partial<MCPServer> & Pick<MCPServer, 'name'>): MCPServer {
  return { args: [], envNames: [], enabled: true, ...fields }
}

export const isFromPlugin = (server: MCPServer) => server.plugin !== undefined
/** Signs in through the provider's web page. */
export const usesSignIn = (server: MCPServer) => server.auth === 'oauth'

/** Where it runs, in short: the web address's host, or the program and its first argument. */
export function serverLocation(server: MCPServer): string {
  if (server.url) {
    try {
      return new URL(server.url).hostname || server.url
    } catch {
      return server.url
    }
  }
  if (!server.command) return ''
  const program = server.command.split('/').filter(Boolean).pop() ?? server.command
  const first = server.args.find((arg) => !arg.startsWith('-'))
  return [program, first].filter((part) => part !== undefined).join(' ')
}

/** Reads one row of `/api/mcp/servers`; `null` without a name. */
export function parseServer(value: unknown): MCPServer | null {
  if (!isObject(value) || typeof value.name !== 'string') return null
  const nonEmpty = (text: unknown) => (typeof text === 'string' && text !== '' ? text : undefined)
  // Values come masked, or empty when unset. Keep the names of the set ones and drop the rest.
  const env = isObject(value.env) ? value.env : {}
  const source = str(value.source)
  return {
    name: value.name,
    url: nonEmpty(value.url),
    command: nonEmpty(value.command),
    args: Array.isArray(value.args) ? value.args.filter((arg): arg is string => typeof arg === 'string') : [],
    envNames: Object.entries(env)
      .filter(([, masked]) => typeof masked === 'string' && masked !== '')
      .map(([name]) => name)
      .sort(),
    auth: str(value.auth),
    enabled: typeof value.enabled === 'boolean' ? value.enabled : true,
    plugin: source === 'plugin' ? (str(value.plugin) ?? '') : undefined,
    toolFilter: parseToolFilter(value.tools)
  }
}

/** A tool a server offers, as a connection test lists it. */
export interface MCPTool {
  name: string
  description?: string
  /** What the server says it does to things; absent when the server or the gateway doesn't say. */
  effect?: ToolEffect
}

export function parseTools(value: unknown): MCPTool[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((tool) => (isObject(tool) && typeof tool.name === 'string' ? [{ name: tool.name, description: str(tool.description), effect: parseToolEffect(tool.annotations) }] : []))
}

/** A value a catalog server needs before it can run, like an API key. */
export interface MCPCatalogKey {
  name: string
  prompt?: string
  required: boolean
}

/** A server from Hermes's catalog of reviewed MCP servers. */
export interface MCPCatalogEntry {
  name: string
  description: string
  /** `oauth`, `env`, `none` and so on, as the catalog says. */
  authType: string
  requiredEnv: MCPCatalogKey[]
  url?: string
  command?: string
  /** The gateway fetches and builds it first, which takes a while. */
  needsInstall: boolean
  installed: boolean
  /** The connected account it goes with, when it has one: that has the app's proper name. */
  connectorSlug?: string
}

/**
 * What to call a catalog entry: the catalog has only a lowercase ID (`google-workspace`), so the
 * connected account's name where there is one, the ID's words capitalized otherwise.
 */
export function catalogTitle(entry: MCPCatalogEntry, connectorNames: ReadonlyMap<string, string>): string {
  return connectorNames.get(entry.connectorSlug ?? entry.name) ?? connectorNames.get(entry.name) ?? targetTitle(entry.name)
}

export const entryUsesSignIn = (entry: MCPCatalogEntry) => entry.authType === 'oauth'

export function parseCatalogEntry(value: unknown): MCPCatalogEntry | null {
  if (!isObject(value) || typeof value.name !== 'string') return null
  const keys = Array.isArray(value.required_env) ? value.required_env : []
  return {
    name: value.name,
    description: str(value.description) ?? '',
    authType: str(value.auth_type) ?? 'none',
    requiredEnv: keys.flatMap((key) =>
      isObject(key) && typeof key.name === 'string' ? [{ name: key.name, prompt: str(key.prompt), required: key.required !== false }] : []
    ),
    url: str(value.url),
    command: str(value.command),
    needsInstall: value.needs_install === true,
    installed: value.installed === true,
    connectorSlug: str(value.connector_slug)?.toLowerCase()
  }
}

/** A server you describe yourself: a web address, or a program the gateway runs. */
export interface MCPServerDraft {
  name: string
  kind: 'web' | 'program'
  url: string
  command: string
  /** Separated by spaces; quotes keep spaces inside one. */
  arguments: string
  auth: 'none' | 'token' | 'signIn'
  token: string
}

export function emptyServerDraft(): MCPServerDraft {
  return { name: '', kind: 'web', url: '', command: '', arguments: '', auth: 'none', token: '' }
}

export function draftIsComplete(draft: MCPServerDraft): boolean {
  if (draft.name.trim() === '') return false
  if (draft.kind === 'program') return draft.command.trim() !== ''
  let url: URL
  try {
    url = new URL(draft.url.trim())
  } catch {
    return false
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  return draft.auth !== 'token' || draft.token.trim() !== ''
}

/** It carries a token, which mustn't cross the network unencrypted without your say-so. */
export function draftHasSecret(draft: MCPServerDraft): boolean {
  return draft.kind === 'web' && draft.auth === 'token' && draft.token.trim() !== ''
}

/** What the gateway's add route takes. The token only ever goes there. */
export function draftBody(draft: MCPServerDraft, profile: string): Record<string, unknown> {
  const name = draft.name.trim()
  if (draft.kind === 'program') return { name, command: draft.command.trim(), args: splitArguments(draft.arguments), auth: 'none', profile }
  return {
    name,
    url: draft.url.trim(),
    args: [],
    auth: draft.auth === 'token' ? 'header' : draft.auth === 'signIn' ? 'oauth' : 'none',
    bearer_token: draft.auth === 'token' ? draft.token.trim() : undefined,
    profile
  }
}

/** Splits on spaces, keeping what's inside double quotes together. */
export function splitArguments(text: string): string[] {
  const words: string[] = []
  let current = ''
  let quoted = false
  let started = false
  for (const character of text) {
    if (character === '"') {
      quoted = !quoted
      started = true
    } else if (/\s/.test(character) && !quoted) {
      if (started) words.push(current)
      current = ''
      started = false
    } else {
      current += character
      started = true
    }
  }
  if (started) words.push(current)
  return words
}

/**
 * Port of HermesKit/Vault/VaultRedaction.swift's `scrub`: `text` without `secrets`, `password=…`-style
 * pairs, or anything shaped like a card number.
 */
export function scrubSecrets(text: string, secrets: string[] = []): string {
  const hidden = '[hidden]'
  let scrubbed = text
  // Longest first: a shorter secret inside a longer one mustn't leave the rest behind.
  for (const secret of secrets.filter((value) => value !== '').sort((a, b) => b.length - a.length)) {
    scrubbed = scrubbed.replace(new RegExp(secret.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), hidden)
  }
  scrubbed = scrubbed.replace(/((?:password|passwd|secret|token|otp|cvc|code)["']?\s*[:=]\s*)\S+/gi, `$1${hidden}`)
  return scrubbed.replace(/\b\d(?:[ -]?\d){11,18}\b/g, hidden)
}
