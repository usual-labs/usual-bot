/**
 * The artifacts a turn made or changed, for the cards under its reply. They come from its `make_artifact`
 * calls, live and in history alike; a change to an artifact's data alone has no card. While the turn runs they're
 * part of what's live, so the reply's words can grow above them, and once it ends they join the transcript.
 */
import type { GatewayEvent } from '@vendor/hermes/gateway-events'
import { bool, field, nonBlank, str, unwrappingObjectString } from '@/gateway/json'
import { type ArtifactIcon, isArtifactId, nameFromId, parseIcon } from '@/model/artifacts/artifact'
import { stepFailed } from '@/model/chat/toolSteps'
import type { Content } from '@/model/chat/transcriptItem'

export const makeArtifactTool = 'make_artifact'
/** The plugin's guide, which a Bot loads before it writes its first (`usual-bot:artifacts`). */
const guide = /^(?:usual-bot:)?artifacts$/

/** One the running turn is making, or has made. */
export interface MadeArtifact {
  id: string
  name: string
  icon: ArtifactIcon
  /** A call on it is running, or none has worked yet: the Bot tries again. */
  isBusy: boolean
}

interface Made extends MadeArtifact {
  calls: ReadonlySet<string>
  isMade: boolean
}

export class MadeArtifacts {
  /** In the order the turn first named them. Replaced, never changed in place. */
  list: readonly MadeArtifact[] = []
  /**
   * When the Bot began to write one that has no name yet (ms). A page takes a minute to write, and until it's
   * done Hermes says only that a call is being written: after the guide, that's the page.
   */
  writingSince: number | null = null
  private hasGuide = false
  private made: readonly Made[] = []
  /** What each was called when a call last said, for one that changes only its page. */
  private named = new Map<string, { name: string; icon: ArtifactIcon }>()

  /** What the running turn's tools are doing. */
  apply(event: GatewayEvent, now = Date.now()) {
    const payload: unknown = event.payload
    const name = str(field(payload, 'name'))
    switch (event.type as string) {
      case 'tool.generating':
        this.writingSince = this.made.length === 0 && (name === makeArtifactTool || (name === 'tool_call' && this.hasGuide)) ? (this.writingSince ?? now) : null
        break
      case 'tool.start': {
        this.writingSince = null
        const args = field(payload, 'args')
        if (name === 'skill_view' && guide.test(str(field(args, 'name')) ?? '')) this.hasGuide = true
        if (name === makeArtifactTool) this.called(args, str(field(payload, 'tool_id')) ?? '')
        break
      }
      case 'tool.complete':
        this.answered(str(field(payload, 'tool_id')) ?? '', !(bool(field(payload, 'is_error')) === true || stepFailed(unwrappingObjectString(field(payload, 'result')))))
        break
    }
  }

  /** A call from history, which keeps no tool's result: taken as one that worked. */
  read(args: unknown) {
    this.called(args, null)
  }

  /** The turn is over: the cards it leaves, but for those its own words show. */
  take(shown: ReadonlySet<string>): Content[] {
    const cards = this.made.filter((one) => one.isMade && !shown.has(one.id)).map(({ id, name, icon }): Content => ({ kind: 'artifact', id, name, icon }))
    this.endTurn()
    return cards
  }

  endTurn() {
    this.hasGuide = false
    this.writingSince = null
    this.put([])
  }

  /** `call`: its ID while it runs; `null` for one that's over. */
  private called(args: unknown, call: string | null) {
    const id = str(field(args, 'id'))?.trim() ?? ''
    if (!isArtifactId(id)) return
    const known = this.named.get(id)
    const title = nonBlank(str(field(args, 'name')))?.trim() ?? known?.name ?? nameFromId(id)
    const words = { name: title, icon: parseIcon(field(args, 'icon')) ?? known?.icon ?? 'page' }
    this.named.set(id, words)
    const before = this.made.find((one) => one.id === id)
    const calls = new Set(before?.calls)
    if (call !== null) calls.add(call)
    const next: Made = { id, ...words, calls, isMade: before?.isMade === true || call === null, isBusy: true }
    this.put(before ? this.made.map((one) => (one === before ? next : one)) : [...this.made, next])
  }

  private answered(call: string, worked: boolean) {
    if (!this.made.some((one) => one.calls.has(call))) return
    this.put(this.made.map((one) => (one.calls.has(call) ? { ...one, calls: new Set([...one.calls].filter((id) => id !== call)), isMade: one.isMade || worked } : one)))
  }

  private put(made: readonly Made[]) {
    if (made.length === 0 && this.made.length === 0) return
    this.made = made
    this.list = made.map(({ id, name, icon, calls, isMade }) => ({ id, name, icon, isBusy: calls.size > 0 || !isMade }))
  }
}
