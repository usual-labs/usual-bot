/**
 * A `::preview{file="…"}` page in a reply, running live in the message as in Hermes's desktop app. It sizes
 * itself to the page: the height follows it, within `widgetBridge`'s limits, and the width is the page's
 * first measured width.
 *
 * The page runs in a sandboxed frame of its own (shared/widgetFrame.ts), never with the page's
 * origin. It talks back only through a private port: its size, your taps, `window.hermes.send`,
 * and links to open. A page scrolled out of the conversation's window stops; the Mac keeps one
 * running 20 s off screen, which a page that unmounts what it doesn't show can't.
 */
import { AppWindow, LoaderCircle } from 'lucide-react'
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { type WidgetFrameMessage, type WidgetPageMessage, widgetFramePath, widgetSandbox, type WidgetTheme, widgetThemeCSS } from '@shared/widgetFrame'
import { artifactWords } from '@/model/artifacts/words'
import { widgetMaxLength, type WidgetAck } from '@/model/chat/widgetIntent'
import type { WidgetDirective } from '@/model/chat/widgetDirective'
import { useResolvedAppearance } from '@/theme/appearance'
import { fileName, useMediaSource } from '@/features/thread/mediaSource'
import { usePageFrame } from '@/features/thread/pageFrame'
import { isReplaced } from '@/features/thread/transcriptRows'
import { WidgetSession } from '@/features/thread/widgetBridge'
import { useWidgetPage } from '@/features/thread/widgetPage'
import type { WidgetPlace } from '@/features/thread/MessageText'

/** What a conversation hands its widgets. */
export interface WidgetChat {
  /** The chat a widget's prompts go to; `null` in a room, where a widget can't talk back. */
  send: ((prompt: string) => Promise<WidgetAck>) | null
  /** Goes up as each turn ends: a page read before may have been rewritten. */
  turnsEnded: number
  /** The newest message showing each widget file (`widgetSuccession`). */
  succession: ReadonlyMap<string, number>
  /** Opens one in the side pane, by its file and whose it is; absent where there's no pane for it, as in a side chat. */
  openInTab?: (file: string, profile: string | null) => void
}

export const WidgetContext = createContext<WidgetChat | null>(null)

/** The app's look now, for a page of a Bot's. */
export function widgetTheme(): WidgetTheme {
  const style = getComputedStyle(document.documentElement)
  const value = (name: string) => style.getPropertyValue(name).trim()
  return {
    dark: document.documentElement.classList.contains('dark'),
    foreground: value('--ink'),
    mutedForeground: value('--secondary-ink'),
    accent: value('--new-line'),
    border: value('--border'),
    card: value('--code-fill'),
    fontSize: window.matchMedia('(max-width: 640px)').matches ? 17 : 15
  }
}

export const themeCSS = () => widgetThemeCSS(widgetTheme())

export function InlineWidget({ directive, place }: { directive: WidgetDirective; place: WidgetPlace | null }) {
  const chat = useContext(WidgetContext)
  const source = useMediaSource()
  const name = fileName(directive.file)
  const runs = chat !== null && place !== null && source !== null
  const replaced = chat !== null && place !== null && isReplaced(chat.succession, directive.file, place.item, place.author)
  const { phase, retry } = useWidgetPage(runs ? source : null, directive.file, chat?.turnsEnded ?? 0, replaced)

  let card: { detail: string; tryAgain?: () => void } | null = null
  if (!runs) card = { detail: 'Open the chat in Usual Bot to use this widget.' }
  else if (phase.kind === 'offline') card = { detail: 'Usual Bot isn’t connected to the gateway. This widget loads when it is.' }
  else if (phase.kind === 'replaced') card = { detail: 'A newer message below shows this widget’s file instead.' }
  else if (phase.kind === 'failed')
    // A failure while the gateway is reachable may not pass by itself, such as a page the Bot hasn't written yet, so it can be tried again.
    card = { detail: `Couldn’t show this widget. ${phase.reason}`, tryAgain: retry }

  return (
    <div role="group" aria-label={`Widget ${name}`} className="w-full">
      {card ? (
        <WidgetCard name={name} detail={card.detail} tryAgain={card.tryAgain} />
      ) : (
        <>
          {phase.kind === 'loaded' ? (
            // Keyed by the page: a page the Bot rewrote gets a new frame, which loads it and opens a new port.
            <WidgetFrame key={phase.html} html={phase.html} attribute={directive.height} name={name} send={chat?.send ?? null} />
          ) : (
            <div className="flex w-full items-center justify-center rounded-[12px] bg-code-fill" style={{ height: directive.height ?? 280 }} role="status" aria-label={`Getting ${name}`}>
              <LoaderCircle className="size-4 animate-spin text-secondary-ink" aria-hidden="true" />
            </div>
          )}
          {/* While it loads too: what's under it would move once it has. */}
          {chat?.openInTab && (
            <button
              type="button"
              onClick={() => chat.openInTab?.(directive.file, source?.profile ?? null)}
              className="mt-2 w-fit rounded-[4px] text-[13px] font-medium text-new-line outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
            >
              {artifactWords.openInTab}
            </button>
          )}
        </>
      )}
    </div>
  )
}

/** More room around it than in a message, where the bubble gives it some. */
const tabCSS = () => `${themeCSS()}body{padding:16px;box-sizing:border-box}`

/** The page running: a frame of its own, sandboxed, that talks back only through the port it's handed. `fills`: it has a tab to itself, and scrolls there. */
export function WidgetFrame({ html, attribute, name, send, fills = false }: { html: string; attribute?: number; name: string; send: ((prompt: string) => Promise<WidgetAck>) | null; fills?: boolean }) {
  const [, setSize] = useState(0)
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
  const css = fills ? tabCSS : themeCSS
  const frame = usePageFrame<WidgetFrameMessage, WidgetPageMessage>(html, {
    init: () => ({ type: 'usualbot:init', html, css: css(), canSend: send !== null, maxLength: widgetMaxLength }),
    begin: () => session.current?.reset(),
    receive: (message, say) => session.current?.receive(message, (id, ack) => say({ type: 'ack', id, ack }))
  })

  // Swaps the theme in a page already running, so it keeps its state when the app turns dark.
  const { say } = frame
  useEffect(() => say({ type: 'theme', css: css() }), [say, css, appearance])

  const live = session.current
  return (
    <iframe
      key={frame.key}
      ref={frame.ref}
      title={`Widget ${name}`}
      src={widgetFramePath}
      sandbox={widgetSandbox}
      allow=""
      referrerPolicy="no-referrer"
      scrolling={fills || live.scrolls ? 'yes' : 'no'}
      className={fills ? 'absolute inset-0 size-full border-0 bg-transparent' : 'block w-full rounded-[12px] border-0 bg-transparent'}
      style={fills ? undefined : { height: live.height, maxWidth: live.pageWidth ?? undefined }}
    />
  )
}

/** A widget shown as what it is instead of running: its name, and why. */
function WidgetCard({ name, detail, tryAgain }: { name: string; detail: string; tryAgain?: () => void }) {
  return (
    <div className="flex w-full items-start gap-2.5 rounded-[12px] border border-border bg-code-fill p-3">
      <AppWindow className="mt-0.5 size-4 shrink-0 text-secondary-ink" aria-hidden="true" />
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[13px] font-medium text-ink">{name}</span>
        <span className="text-[12px] text-secondary-ink">{detail}</span>
        {tryAgain && (
          <button type="button" onClick={tryAgain} className="mt-1 w-fit text-[12px] font-medium text-ink outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50">
            Try Again
          </button>
        )}
      </div>
    </div>
  )
}
