/**
 * A tab a Bot opens in the side pane, when it made something or you asked to see something. It comes into view
 * only when you're in that chat, have just asked the Bot something and the window has room for it. Otherwise it
 * waits behind with a dot, so nothing opens itself over what you're doing. The Bot is told which, and waits a
 * moment for it (`Integrations/usual-bot/artifact_tabs.py`).
 */
import { bool, field, str } from '@/gateway/json'
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { isArtifactId } from '@/model/artifacts/artifact'
import { artifactsOf } from '@/model/artifacts/Artifacts'
import type { OpenedKind, OpenedOutcome, WaitingTab } from '@/model/artifacts/source'
import type { ChatThread } from '@/model/chat/ChatThread'
import { makeArtifactTool } from '@/model/chat/madeArtifacts'
import { type Contact, profileOf } from '@/model/contact'
import type { GatewayModel } from '@/model/gateway/GatewayModel'
import { panesOf } from '@/model/pane/panes'
import { artifactTab, fileTab, type PaneTab } from '@/model/pane/tabs'

export const openTabTool = 'open_in_side_pane'

/** Where tabs go: the main window's side pane, or an iPhone's screen, which has a card instead. */
export type PaneHost =
  | {
      kind: 'pane'
      /** The window has room for the pane beside the chat. */
      hasRoom: () => boolean
      /** You're working in the pane, so what's in view there stays. */
      isInUse: () => boolean
    }
  | { kind: 'phone' }

/** One the app only heard of after the tool that made it was saved: a list read then has it already. */
const justMadeMs = 15_000
/** "Added quietly" waits this long, in case another window has the chat on screen and says it's open. */
const quietDelayMs = 600

/** What a tool's call opens; `null` for one that opens nothing. */
function asked(event: GatewayEvent): { kind: OpenedKind; target: string; isMade: boolean; open: boolean | undefined } | null {
  const name = str(field(event.payload, 'name'))
  const args = field(event.payload, 'args')
  if (name === makeArtifactTool) return { kind: 'artifact', target: str(field(args, 'id'))?.trim() ?? '', isMade: true, open: bool(field(args, 'open')) }
  if (name !== openTabTool) return null
  const kind = (['artifact', 'file', 'browser', 'computer'] as const).find((each) => each === field(args, 'what'))
  return kind ? { kind, target: str(field(args, 'target'))?.trim() ?? '', isMade: false, open: true } : null
}

export function tabFor(kind: OpenedKind, target: string): PaneTab | null {
  if (kind === 'artifact') return isArtifactId(target) ? artifactTab(target) : null
  if (kind === 'file') return target === '' ? null : fileTab(target)
  return { kind }
}

/** You asked for what this turn does: it isn't one a widget, a routine or another chat started. */
function isAnsweringYou(thread: ChatThread): boolean {
  const { items, turnStartIndex } = thread.state
  return items[turnStartIndex - 1]?.content.kind === 'user'
}

/** Follows the gateway's Bots while this window can show what they open. Answers the way to stop. */
export function followOpenedTabs(model: GatewayModel, host: PaneHost): () => void {
  const artifacts = artifactsOf(model)
  const delays = new Set<ReturnType<typeof setTimeout>>()
  /** Kept tabs already added, in case the gateway goes on listing one: closed, it doesn't come back. */
  const added = new Set<string>()

  const answer = (profile: string, kind: OpenedKind, target: string, outcome: OpenedOutcome) => {
    // With no answer the Bot says it's there for later, and it is: the gateway keeps it for the next look.
    const tell = () => void artifacts.source(profile)?.opened(kind, target, outcome).catch(() => undefined)
    if (outcome !== 'quiet') return tell()
    const delay = setTimeout(() => {
      delays.delete(delay)
      tell()
    }, quietDelayMs)
    delays.add(delay)
  }

  const outcomeFor = (bot: Contact, thread: ChatThread): OpenedOutcome | null => {
    const isHere = thread.contactId === bot.id && model.isOnScreen(bot.id)
    if (host.kind === 'phone') return isHere ? 'phone' : null
    return isHere && isAnsweringYou(thread) && host.hasRoom() && !host.isInUse() ? 'open' : 'quiet'
  }

  const heard = async (event: GatewayEvent) => {
    if ((event.type as string) !== 'tool.start') return
    const call = asked(event)
    const thread = call && model.allThreads.find(({ sessionId }) => sessionId === event.session_id)
    // One from while the link was away: the gateway kept it (`waiting`).
    if (!thread || thread.state.replayingEvents) return
    const bot = model.contact(model.sideChats.ownerOf(thread.contactId))
    const tab = tabFor(call.kind, call.target)
    if (bot?.kind !== 'agent' || !tab) return
    if (call.isMade && !(await opensItself(bot, call.target, call.open))) return
    const outcome = outcomeFor(bot, thread)
    if (outcome === null) return
    if (outcome === 'open') panesOf(model).show(bot.id, tab)
    else if (outcome === 'quiet') panesOf(model).addQuietly(bot.id, tab)
    answer(profileOf(bot), call.kind, call.target, outcome)
  }

  /** A new artifact opens unless the Bot said not to, and one it changes only when it said to. */
  const opensItself = async (bot: Contact, id: string, open: boolean | undefined) => {
    if (open !== undefined) return open
    const known = artifacts.of(bot)
    if (known.phase === 'loading') await known.refresh()
    const found = known.get(id)
    return !found || Date.now() - found.madeAt < justMadeMs
  }

  /** Opened while no app had the chat on screen, or none was running. */
  const waiting = (profile: string, tabs: WaitingTab[]) => {
    const bot = model.contacts.find((contact) => contact.kind === 'agent' && profileOf(contact) === profile)
    if (!bot || host.kind === 'phone') return
    for (const { kind, target, at } of tabs) {
      const tab = tabFor(kind, target)
      const mark = [profile, kind, target, at].join('\n')
      if (added.has(mark)) continue
      added.add(mark)
      if (tab) panesOf(model).addQuietly(bot.id, tab)
      answer(profile, kind, target, 'quiet')
    }
  }

  artifacts.tabsWaiting = waiting
  const off = model.events.on('event', (event) => void heard(event))
  return () => {
    off()
    delays.forEach(clearTimeout)
    if (artifacts.tabsWaiting === waiting) artifacts.tabsWaiting = null
  }
}
