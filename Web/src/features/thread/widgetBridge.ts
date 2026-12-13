/**
 * Port of the page side of UsualUI/Thread/InlineWidget.swift (`receive`, `loadStep`) and
 * WidgetPage.swift's sizes: what an inline widget's frame says, and what the chat does about it,
 * without the view. The frame's side is shared/widgetFrame.ts.
 */
import type { WidgetFrameMessage } from '@shared/widgetFrame'
import { evaluateWidgetIntent, undelivered, type WidgetAck } from '@/model/chat/widgetIntent'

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

/** Only these open from a widget, in a new tab. */
export function openableURL(raw: string): string | null {
  try {
    const url = new URL(raw)
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

export interface WidgetHost {
  /** The chat a widget's prompts go to; `null` in a room, where a widget can't talk back. */
  send: ((prompt: string) => Promise<WidgetAck>) | null
  open: (url: string) => void
  /** The frame's size changed. */
  resized: () => void
  /** `performance.now()`, for tests. */
  now?: () => number
}

/** One running page: its measured size, the taps that let it send, and its prompts. */
export class WidgetSession {
  /** The page's own height, before clamping, and its width once measured. */
  pageHeight: number | null = null
  pageWidth: number | null = null
  /** When you last tapped or pressed a key in the page. */
  private tappedAt: number | null = null
  /** When the page last had a prompt let through, and the tap it used. */
  private lastSent: number | null = null
  private spentTap: number | null = null

  constructor(
    private readonly host: WidgetHost,
    private readonly attribute?: number
  ) {}

  /** The frame's height now. */
  get height(): number {
    return clampedHeight(this.pageHeight ?? firstHeight(this.attribute))
  }

  /** Whether the page scrolls inside the frame: only when it doesn't fit. */
  get scrolls(): boolean {
    return (this.pageHeight ?? 0) > maxHeight
  }

  private get now(): number {
    return this.host.now?.() ?? performance.now()
  }

  /** A message from the frame's private port; `reply` answers a `send`. */
  receive(message: WidgetFrameMessage, reply: (id: number, ack: WidgetAck) => void) {
    switch (message?.type) {
      case 'size': {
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
        return
      }
      case 'tap':
        this.tappedAt = this.now
        return
      case 'open': {
        const url = openableURL(String(message.url))
        if (url) this.host.open(url)
        return
      }
      case 'send': {
        const id = Number(message.id)
        if (!this.host.send) {
          reply(id, undelivered('room', 'This widget can’t send messages here.'))
          return
        }
        const outcome = evaluateWidgetIntent(message.body, this.now, this.tappedAt, this.spentTap, this.lastSent)
        if ('refused' in outcome) {
          reply(id, outcome.refused)
          return
        }
        this.lastSent = this.now
        this.spentTap = this.tappedAt
        void this.host.send(outcome.prompt).then(
          (ack) => reply(id, ack),
          () => reply(id, { ok: false, error: 'undelivered' })
        )
        return
      }
    }
  }

  /** A new page: a tap on the old one doesn't let it send. */
  reset() {
    this.tappedAt = null
    this.pageWidth = null
  }
}
