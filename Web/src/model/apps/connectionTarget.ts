/**
 * Port of HermesKit/Chat/ConnectionRequest.swift's `Target` and its words, and ConnectorErrors.
 *
 * One app in a connect request or a `connectors.*` operation snapshot (Hermes's `manage_connections`):
 * a hosted connector such as Gmail, which signs in through the Nous Portal, or an MCP server on the
 * gateway. The chat's Connect card (the thread's) reads the same targets.
 */
import { JsonRpcGatewayError } from '@vendor/hermes/json-rpc-channel'
import { describeError } from '@/gateway/errors'
import { isObject, nonBlank, str } from '@/model/routines/routine'

export type TargetKind =
  /** A hosted connector account, signed in to on the vendor's page through the Nous Portal. */
  | 'connector'
  /** An MCP server on the gateway: installed, turned on or signed in to there. */
  | 'mcp'
  /** A catalog plugin or skill (`manage_catalog`), and anything newer: answered in the Hermes app. */
  | 'other'

/** `not_connected` is what Hermes stamps on every app left open when the request ends. */
export type TargetState = 'pending' | 'initiated' | 'connected' | 'skipped' | 'failed' | 'expired' | 'not_connected'

const states: TargetState[] = ['pending', 'initiated', 'connected', 'skipped', 'failed', 'expired', 'not_connected']

export interface ConnectionTarget {
  /** Hermes's slug for the app, e.g. `gmail`, or the MCP server's name. */
  name: string
  kind: TargetKind
  /** `connect`, `reconnect`, `authorize`, `install` or `enable`. */
  action: string
  state: TargetState
  /** The vendor's or the gateway's words about the last attempt, when it said any. */
  detail?: string
  /** Setup notes from the catalog, for an MCP server. */
  instructions?: string
  connectURL?: string
  /** An MCP install that still needs credentials typed in. */
  needsCredentials: boolean
  /** The name to show. */
  title: string
}

export function parseTarget(value: unknown): ConnectionTarget | null {
  if (!isObject(value)) return null
  const name = nonBlank(value.name)
  if (!name) return null
  const kind = str(value.kind)
  const state = str(value.state) as TargetState | undefined
  let connectURL: string | undefined
  try {
    const url = typeof value.connect_url === 'string' ? new URL(value.connect_url) : null
    if (url && (url.protocol === 'https:' || url.protocol === 'http:')) connectURL = url.toString()
  } catch {
    connectURL = undefined
  }
  return {
    name,
    kind: kind === 'connector' || kind === 'mcp' ? kind : 'other',
    action: str(value.action) ?? 'connect',
    state: state && states.includes(state) ? state : 'pending',
    detail: nonBlank(value.detail),
    instructions: nonBlank(value.instructions),
    connectURL,
    needsCredentials: Array.isArray(value.required_env) && value.required_env.length > 0,
    title: nonBlank(value.display) ?? targetTitle(name)
  }
}

/** `google_drive` → "Google Drive". Hermes's catalog names are slugs. */
export function targetTitle(name: string): string {
  return name
    .split(/[_-]/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

/** Connector errors in words: Hermes's codes for a gateway or account without connected apps. */
export function describeConnectorError(error: unknown): string {
  if (!(error instanceof JsonRpcGatewayError)) return describeError(error)
  switch (error.code) {
    case 4031:
      return 'This gateway doesn’t offer connected apps. They come with a Nous Portal account in Hermes.'
    case 4032:
      return 'Sign in to the Nous Portal in the Hermes app first, then try again.'
    case 4030:
      return 'Your Nous Portal account isn’t allowed to manage connected apps.'
    case 4002:
      return 'Hermes can’t do that for this app right now.'
    case 5033:
      return 'This chat runs on another computer, so its apps are managed there.'
    default:
      return describeError(error)
  }
}

export function rpcCode(error: unknown): number | undefined {
  return error instanceof JsonRpcGatewayError ? error.code : undefined
}
