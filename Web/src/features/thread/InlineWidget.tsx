/**
 * Port of UsualUI/Thread/InlineWidget.swift and WidgetFrame.swift: a `::preview{file="…"}` page in
 * a reply, running live in the message as in Hermes's desktop app. It sizes itself to the page: the
 * height follows it, within `widgetBridge`'s limits, and the width is the page's first measured
 * width.
 *
 * The page runs in a sandboxed frame of its own (shared/widgetFrame.ts), never with the page's
 * origin. It talks back only through a private port: its size, your taps, `window.hermes.send`,
 * and links to open. A page scrolled out of the conversation's window stops; the Mac keeps one
 * running 20 s off screen, which a page that unmounts what it doesn't show can't.
 */
import { AppWindow, LoaderCircle } from 'lucide-react'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { type WidgetFrameMessage, type WidgetInit, type WidgetPageMessage, widgetFramePath, widgetPingTimeoutMs, widgetSandbox, widgetThemeCSS } from '@shared/widgetFrame'
import { widgetMaxLength, type WidgetAck } from '@/model/chat/widgetIntent'
import type { WidgetDirective } from '@/model/chat/widgetDirective'
import { describeError } from '@/gateway/errors'
import { loadFile } from '@/features/files/fileSource'
import { useResolvedAppearance } from '@/theme/appearance'
import { fileName, useMediaSource } from '@/features/thread/mediaSource'
import { isReplaced } from '@/features/thread/transcriptRows'
import { loadStep, type WidgetPhase, WidgetSession } from '@/features/thread/widgetBridge'
import type { WidgetPlace } from '@/features/thread/MessageText'

/** What a conversation hands its widgets. */
export interface WidgetChat {
  /** The chat a widget's prompts go to; `null` in a room, where a widget can't talk back. */
  send: ((prompt: string) => Promise<WidgetAck>) | null
  /** Goes up as each turn ends: a page read before may have been rewritten. */
  turnsEnded: number
  /** The newest message showing each widget file (`widgetSuccession`). */
  succession: ReadonlyMap<string, number>
}

export const WidgetContext = createContext<WidgetChat | null>(null)

export function themeCSS(): string {
  const style = getComputedStyle(document.documentElement)
  const value = (name: string) => style.getPropertyValue(name).trim()
  return widgetThemeCSS({
    dark: document.documentElement.classList.contains('dark'),
    foreground: value('--ink'),
    mutedForeground: value('--secondary-ink'),
    accent: value('--new-line'),
    border: value('--border'),
    card: value('--code-fill'),
    fontSize: window.matchMedia('(max-width: 640px)').matches ? 17 : 15
  })
}

export function InlineWidget({ directive, place }: { directive: WidgetDirective; place: WidgetPlace | null }) {
  const chat = useContext(WidgetContext)
  const source = useMediaSource()
  const name = fileName(directive.file)
  const [phase, setPhase] = useState<WidgetPhase>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const readAt = useRef<number | null>(null)
  const online = source?.isOnline ?? false
  const runs = chat !== null && place !== null && source !== null
  const replaced = chat !== null && place !== null && isReplaced(chat.succession, directive.file, place.item, place.author)
  const turn = chat?.turnsEnded ?? 0
  const isStale = readAt.current !== null && readAt.current !== turn

  useEffect(() => {
    if (!source) return
    const step = loadStep(phase, runs, online || source.isDemo, isStale, replaced)
    if (step === 'keep') return
    if (step === 'replaced') return setPhase({ kind: 'replaced' })
    if (step === 'waitForGateway') return setPhase({ kind: 'offline' })
    const controller = new AbortController()
    const started = turn
    // Not from the media cache: the Bot updates a widget by rewriting its page.
    loadFile({ gatewayId: source.gatewayId, file: { name, path: directive.file, mime: 'text/html' }, profile: source.profile, sessionId: source.sessionId, isDemo: source.isDemo, signal: controller.signal })
      .then((blob) => blob.text())
      .then(
        (html) => {
          if (controller.signal.aborted) return
          readAt.current = started
          // The same page keeps running, with its state.
          setPhase((current) => (current.kind === 'loaded' && current.html === html ? current : { kind: 'loaded', html }))
        },
        (error: unknown) => {
          if (controller.signal.aborted) return
          readAt.current = started
          // A page already showing stays, offline included.
          setPhase((current) => (current.kind === 'loaded' ? current : { kind: 'failed', reason: describeError(error) }))
        }
      )
    return () => controller.abort()
    // The load runs on appearing, when the gateway comes back, on Try Again, or when a turn in its chat ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [directive.file, source?.profile, online, attempt, turn, runs, replaced])

  let card: { detail: string; tryAgain?: () => void } | null = null
  if (!runs) card = { detail: 'Open the chat in Usual Bot to use this widget.' }
  else if (phase.kind === 'offline') card = { detail: 'Usual Bot isn’t connected to the gateway. This widget loads when it is.' }
  else if (phase.kind === 'replaced') card = { detail: 'A newer message below uses this widget’s file, so this one can’t show it anymore.' }
  else if (phase.kind === 'failed')
    // A failure while the gateway is reachable may not pass by itself, such as a page the Bot hasn't written yet, so it can be tried again.
    card = {
      detail: `Couldn’t show this widget. ${phase.reason}`,
      tryAgain: () => {
        setPhase({ kind: 'loading' })
        setAttempt((value) => value + 1)
      }
    }

  return (
    <div role="group" aria-label={`Widget ${name}`} className="w-full">
      {card ? (
        <WidgetCard name={name} detail={card.detail} tryAgain={card.tryAgain} />
      ) : phase.kind === 'loaded' ? (
        // Keyed by the page: a page the Bot rewrote gets a new frame, which loads it and opens a new port.
        <WidgetFrame key={phase.html} html={phase.html} attribute={directive.height} name={name} send={chat?.send ?? null} />
      ) : (
        <div className="flex w-full items-center justify-center rounded-[12px] bg-code-fill" style={{ height: directive.height ?? 280 }} role="status" aria-label={`Getting ${name}`}>
          <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
        </div>
      )}
    </div>
  )
}

/** The page running: a frame of its own, sandboxed, that talks back only through the port it's handed. */
function WidgetFrame({ html, attribute, name, send }: { html: string; attribute?: number; name: string; send: ((prompt: string) => Promise<WidgetAck>) | null }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const port = useRef<MessagePort | null>(null)
  const [, setSize] = useState(0)
  const [generation, setGeneration] = useState(0)
  const appearance = useResolvedAppearance()
  const sendRef = useRef(send)
  sendRef.current = send
  const session = useRef<WidgetSession | null>(null)
  session.current ??= new WidgetSession(
    {
      send: send ? (prompt) => sendRef.current?.(prompt) ?? Promise.resolve({ ok: false, error: 'undelivered' }) : null,
      open: (url) => window.open(url, '_blank', 'noopener,noreferrer'),
      resized: () => setSize((value) => value + 1)
    },
    attribute
  )

  useEffect(() => {
    const element = frame.current
    if (!element) return
    let loads = 0
    let pings = 0
    let unanswered: ReturnType<typeof setTimeout> | undefined
    const onLoad = () => {
      loads += 1
      // The frame loads again when the widget is written in, and when its page leaves for another.
      // Only a frame still running the widget answers on its port; one that doesn't is made again,
      // and the page it left for never gets the port.
      if (loads > 1) {
        pings += 1
        clearTimeout(unanswered)
        unanswered = setTimeout(() => setGeneration((value) => value + 1), widgetPingTimeoutMs)
        port.current?.postMessage({ type: 'ping', id: pings } satisfies WidgetPageMessage)
        return
      }
      const channel = new MessageChannel()
      port.current?.close()
      port.current = channel.port1
      session.current?.reset()
      channel.port1.onmessage = (event: MessageEvent<WidgetFrameMessage>) => {
        if (event.data?.type === 'pong') {
          if (event.data.id === pings) clearTimeout(unanswered)
          return
        }
        session.current?.receive(event.data, (id, ack) => channel.port1.postMessage({ type: 'ack', id, ack } satisfies WidgetPageMessage))
      }
      const init: WidgetInit = { type: 'usualbot:init', html, css: themeCSS(), canSend: send !== null, maxLength: widgetMaxLength }
      // An opaque origin can't be named, so '*'; only this frame's window gets it.
      element.contentWindow?.postMessage(init, '*', [channel.port2])
    }
    element.addEventListener('load', onLoad)
    return () => {
      element.removeEventListener('load', onLoad)
      clearTimeout(unanswered)
      port.current?.close()
      port.current = null
    }
    // A new page, or a frame made again, starts over; `send` only says whether it can talk back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [html, generation])

  // Swaps the theme in a page already running, so it keeps its state when the app turns dark.
  useEffect(() => {
    port.current?.postMessage({ type: 'theme', css: themeCSS() } satisfies WidgetPageMessage)
  }, [appearance])

  const live = session.current
  return (
    <iframe
      key={`${generation}`}
      ref={frame}
      title={`Widget ${name}`}
      src={widgetFramePath}
      sandbox={widgetSandbox}
      allow=""
      referrerPolicy="no-referrer"
      scrolling={live.scrolls ? 'yes' : 'no'}
      className="block w-full rounded-[12px] border-0 bg-transparent"
      style={{ height: live.height, maxWidth: live.pageWidth ?? undefined }}
    />
  )
}

/** A widget shown as what it is instead of running: its name, and why. */
function WidgetCard({ name, detail, tryAgain }: { name: string; detail: string; tryAgain?: () => void }) {
  return (
    <div className="flex w-full items-start gap-2.5 rounded-[12px] border border-border bg-code-fill p-3">
      <AppWindow className="mt-0.5 size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[13px] font-semibold text-ink">{name}</span>
        <span className="text-[12.5px] text-secondary-ink">{detail}</span>
        {tryAgain && (
          <button type="button" onClick={tryAgain} className="mt-1 w-fit cursor-pointer text-[12.5px] font-medium text-ink outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50">
            Try Again
          </button>
        )}
      </div>
    </div>
  )
}
