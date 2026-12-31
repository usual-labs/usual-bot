/**
 * What an inline widget's frame says, and what the chat does about it, without the view. The frame's side
 * is shared/widgetFrame.ts.
 */
import type { WidgetFrameMessage } from '@shared/widgetFrame'
import { PageLink, type PageLinkHost } from '@/model/chat/pageLink'
import type { WidgetAck } from '@/model/chat/widgetIntent'

/** The frame's height stays within these; past the top, the page scrolls inside it. */
export const minHeight = 120
export const maxHeight = 1200
/** Before the page has measured itself, with no `height` attribute. */
export const startHeight = 280
/** Ignored changes in height, so a page sized to the frame can't make it creep. */
export const tolerance = 4

export function clampedHeight(height: number): number {
  return Math.min(maxHeight, Math.max(minHeight, height))
}

/** The frame's height before measuring: the `height` attribute, or `startHeight`. */
export function firstHeight(attribute?: number): number {
  return attribute === undefined ? startHeight : clampedHeight(attribute)
}

export type WidgetPhase =
  | { kind: 'loading' }
  | { kind: 'loaded'; html: string }
  /** Not read yet, and the gateway isn't reachable: it loads when it is. */
  | { kind: 'offline' }
  /** Not read yet, and a later message shows its file: reading it would show that one. */
  | { kind: 'replaced' }
  | { kind: 'failed'; reason: string }

export type LoadStep = 'load' | 'waitForGateway' | 'keep' | 'replaced'

/**
 * What the load does when it runs: on appearing, when the gateway comes back, on Try Again, or
 * when a turn in its chat ends. `isStale`: a turn in the chat ended since the page was read, and
 * the page is running; its Bot may have rewritten it (widgets talking back are answered that way).
 * `isReplaced`: a later message shows the same file. A page already read keeps what it shows, and
 * one not read says so instead of showing the later one.
 */
export function loadStep(phase: WidgetPhase, runs: boolean, isOnline: boolean, isStale = false, isReplaced = false): LoadStep {
  if (!runs) return 'keep'
  if (phase.kind === 'loaded') return isStale && isOnline && !isReplaced ? 'load' : 'keep'
  if (isReplaced) return 'replaced'
  return isOnline ? 'load' : 'waitForGateway'
}

export interface WidgetHost extends PageLinkHost {
  /** The frame's size changed. */
  resized: () => void
}

/** One running page: its measured size, and what it says (`PageLink`). */
export class WidgetSession {
  /** The page's own height, before clamping, and its width once measured. */
  pageHeight: number | null = null
  pageWidth: number | null = null
  private readonly link: PageLink

  constructor(
    private readonly host: WidgetHost,
    private readonly attribute?: number
  ) {
    this.link = new PageLink(host)
  }

  /** The frame's height now. */
  get height(): number {
    return clampedHeight(this.pageHeight ?? firstHeight(this.attribute))
  }

  /** Whether the page scrolls inside the frame: only when it doesn't fit. */
  get scrolls(): boolean {
    return (this.pageHeight ?? 0) > maxHeight
  }

  /** A message from the frame's private port; `reply` answers a `send`. */
  receive(message: WidgetFrameMessage, reply: (id: number, ack: WidgetAck) => void) {
    if (message?.type !== 'size') return this.link.receive(message, reply)
    const height = Number(message.height)
    const width = Number(message.width)
    if (!Number.isFinite(height) || height <= 0) return
    let changed = false
    if (Math.abs(Math.round(height) - (this.pageHeight ?? firstHeight(this.attribute))) > tolerance) {
      this.pageHeight = Math.round(height)
      changed = true
    }
    // Taken once: following it would shrink a page whose parts are a share of its width, a little more each time.
    if (this.pageWidth === null && Number.isFinite(width) && width > 0) {
      this.pageWidth = Math.round(width)
      changed = true
    }
    if (changed) this.host.resized()
  }

  /** A new page: a tap on the old one doesn't let it send. */
  reset() {
    this.link.reset()
    this.pageWidth = null
  }
}
