/** What a reloaded transcript takes over from the one it replaces. */
import { findReturnPoint, type ReadableItem, type ReturnPoint, returnPointFor } from '@/model/chat/readState'
import { stoppedNotice, type ThreadState } from '@/model/chat/threadState'
import { itemText, type ToolStep, type TranscriptItem } from '@/model/chat/transcriptItem'

/** What a Stopped line came after: a call, or a message. */
type Anchor = { kind: 'call'; id: string } | { kind: 'message'; point: ReturnPoint }

/**
 * `loaded`, just loaded from the gateway, takes over what `earlier` showed live and the gateway
 * doesn't send back: a call's time, result and failure (`session.resume` sends a tool row's
 * arguments only), and a Stopped line where the turn closed on a row it hides. `earlier` is the
 * transcript it replaces, on screen or from the offline cache. Only what matches goes across: the
 * same call, or a Stopped line after the same message or call.
 */
export function keepLiveDetails(loaded: ThreadState, earlier: ThreadState) {
  const seen = new Map<string, ToolStep>()
  for (const item of earlier.items) {
    if (item.content.kind !== 'activity') continue
    for (const step of item.content.steps) if (step.state !== 'running' && isCallId(step.id)) seen.set(step.id, step)
  }
  if (seen.size > 0) {
    loaded.changeSteps((step) => {
      const live = seen.get(step.id)
      return live ? kept(step, live) : step
    })
  }
  earlier.items.forEach((item, index) => {
    if (!isStopped(item)) return
    const anchor = anchorBefore(earlier.items, index)
    const itemId = anchor === null ? null : underItsCards(loaded.items, find(loaded.items, anchor))
    if (itemId === null || stoppedAfter(loaded.items, itemId)) return
    loaded.insertNotice(stoppedNotice, itemId)
  })
  keepVoiceCalls(loaded, earlier)
}

/**
 * The app's own lines for calls (`voiceCall`), which history doesn't have, after the nearest row
 * before them that history has: past a Stopped line, a notice, answered approvals or a local tool
 * row (you talked over the Bot, then hung up). Then past what came back there no later than the line
 * and has no anchor of its own, so they keep their order. One with nothing before it that history has
 * is dropped: an earlier page of history could come in ahead of it.
 */
function keepVoiceCalls(loaded: ThreadState, earlier: ThreadState) {
  earlier.items.forEach((item, index) => {
    if (item.content.kind !== 'voiceCall') return
    let anchor: Anchor | null = null
    for (let before = index - 1; before >= 0 && anchor === null; before--) anchor = anchorOf(earlier.items[before])
    let after = anchor === null ? null : find(loaded.items, anchor)
    if (after === null) return
    for (;;) {
      const next = loaded.items[loaded.items.findIndex((row) => row.id === after) + 1]
      if (!next || anchorOf(next) !== null || (next.date ?? 0) > (item.date ?? Number.MAX_SAFE_INTEGER)) break
      after = next.id
    }
    loaded.insert(item.content, after, item.date)
  })
}

/** What the call showed live that history leaves out. */
function kept(step: ToolStep, live: ToolStep): ToolStep {
  const next = { ...step }
  if (live.state === 'failed') next.state = 'failed'
  next.duration ??= live.duration
  next.summary ??= live.summary
  next.output ??= live.output
  next.exitCode ??= live.exitCode
  next.audioFiles ??= live.audioFiles
  for (const key of Object.keys(next) as (keyof ToolStep)[]) if (next[key] === undefined) delete next[key]
  return next
}

/** What a turn leaves after its last words that history has no row for. */
const afterWords: ReadonlySet<TranscriptItem['content']['kind']> = new Set(['progress', 'voiceCall', 'artifact'])

/** The last of the artifact cards that follow the item: a Stopped line goes under them. */
function underItsCards(items: readonly TranscriptItem[], itemId: number | null): number | null {
  if (itemId === null) return null
  let at = items.findIndex((item) => item.id === itemId)
  while (items[at + 1]?.content.kind === 'artifact') at += 1
  return items[at].id
}

/** The item before `index`, past what the turn left after its words, that history has too. */
function anchorBefore(items: readonly TranscriptItem[], index: number): Anchor | null {
  let at = index - 1
  while (at >= 0 && afterWords.has(items[at].content.kind)) at -= 1
  return at < 0 ? null : anchorOf(items[at])
}

/** How a later load finds `item`: a call by the gateway's ID, or a message; `null` for a row history doesn't have. */
function anchorOf(item: TranscriptItem): Anchor | null {
  const content = item.content
  if (content.kind === 'activity') {
    const id = content.steps[content.steps.length - 1]?.id
    return id !== undefined && isCallId(id) ? { kind: 'call', id } : null
  }
  const point = returnPointFor(readable(item))
  return point ? { kind: 'message', point } : null
}

function find(items: readonly TranscriptItem[], anchor: Anchor): number | null {
  if (anchor.kind === 'message') {
    const id = findReturnPoint(anchor.point, items.map(readable))
    return typeof id === 'number' ? id : null
  }
  for (let index = items.length - 1; index >= 0; index--) {
    const content = items[index].content
    if (content.kind === 'activity' && content.steps.some((step) => step.id === anchor.id)) return items[index].id
  }
  return null
}

/** Whether the turn `itemId` belongs to already says it was stopped, before the next prompt. */
function stoppedAfter(items: readonly TranscriptItem[], itemId: number): boolean {
  const index = items.findIndex((item) => item.id === itemId)
  if (index < 0) return false
  for (const item of items.slice(index + 1)) {
    if (isStopped(item)) return true
    if (item.content.kind === 'user') return false
  }
  return false
}

function isStopped(item: TranscriptItem): boolean {
  return item.content.kind === 'notice' && item.content.text === stoppedNotice
}

/**
 * The gateway's ID for a call, not one this app numbered (`tool-3`, `history-12`), which would
 * name another call in another load.
 */
function isCallId(id: string): boolean {
  return !id.startsWith('tool-') && !id.startsWith('history-')
}

function readable(item: TranscriptItem): ReadableItem {
  return { id: item.id, kind: item.content.kind, text: itemText(item.content), date: item.date }
}
