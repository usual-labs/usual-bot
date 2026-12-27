/**
 * Port of HermesKit/Stores/AppModel+Link.swift (`LinkNote`, `LinkStatus`) and the link's words in
 * UsualUI/Settings/GatewayStatusButton.swift (`statusText`, `emptyListText`, `offersTryAgain`).
 */
import type { Link } from '@/gateway/link'
import { thisDevice } from '@/lib/desktop'

/** What a chat says under its name about the link, while there's something to say. */
export type LinkNote = 'noNetwork' | 'connecting' | 'updating'

export const linkNoteText: Record<LinkNote, string> = {
  noNetwork: 'No network',
  connecting: 'Connecting…',
  updating: 'Updating…'
}

/** The name's second line and the phone list's pill wait this long, so a quick reconnect shows nothing. */
export const linkNoteDelayMs = 1_500
/** The strip above the message box ("the copy from before") waits this long. */
export const linkStripDelayMs = 10_000

/** How the link stands, for the chat name's second line, the strip above the message box and the chat list's pill. */
export interface LinkState {
  /** Signed in to a real gateway: the demo and the connect screen say nothing. */
  applies: boolean
  hasNetwork: boolean
  isOnline: boolean
  /** When the link last stopped being online, in ms. */
  offlineSince: number | null
  /** `online`, `connecting` (trying now, nothing failed yet) or `offline` (failed, retrying). */
  kind: 'online' | 'connecting' | 'offline'
  /** Why it's offline, in words. */
  problem: string | null
}

/** Nothing to say: online, or no gateway. */
export const quietLink: LinkState = { applies: false, hasNetwork: true, isOnline: true, offlineSince: null, kind: 'online', problem: null }

/** How a signed-in gateway's link stands. Retrying after a failure that said why is offline; a first try, or one you asked for, is connecting. */
export function linkStateOf(link: Link): LinkState {
  const failed = link.status === 'offline' || link.status === 'signedOut' || (link.status === 'reconnecting' && link.problem !== null)
  return {
    applies: true,
    hasNetwork: link.hasNetwork,
    isOnline: link.isOnline,
    offlineSince: link.offlineSince,
    kind: link.isOnline ? 'online' : failed ? 'offline' : 'connecting',
    problem: link.problem
  }
}

/**
 * What a chat or room says under its name. `catchingUp` is a chat that isn't attached yet on a link
 * that's up; a room has no such state. Views wait `linkNoteDelayMs` after `offlineSince` before
 * showing it.
 */
export function linkNote(state: LinkState, catchingUp = false): LinkNote | null {
  if (!state.applies) return null
  if (!state.hasNetwork) return 'noNetwork'
  if (!state.isOnline) return 'connecting'
  return catchingUp ? 'updating' : null
}

/** What the connection is doing, for the status button and the phone layout's settings button. */
export function linkStatusText(state: LinkState): string {
  if (state.kind === 'online') return 'Connected'
  if (state.kind === 'connecting') return 'Connecting…'
  return state.problem ?? 'Connecting…'
}

/**
 * The chat list with nothing in it. Offline, the app retries by itself, but say what to check
 * rather than "Connecting…", which reads as if it's about to work.
 */
export function emptyListText(state: LinkState): string {
  if (state.kind === 'online') return 'No Bots on this gateway yet.'
  if (state.kind === 'connecting') return 'Connecting…'
  return thisDevice ? `Can’t reach your gateway. Check ${thisDevice}’s connection.` : 'Can’t reach your gateway. Check your connection, and that the Usual Bot server can reach it.'
}

/** Offline, the empty list offers to reconnect now instead of waiting for the next retry. */
export function offersTryAgain(state: LinkState): boolean {
  return state.kind === 'offline'
}
