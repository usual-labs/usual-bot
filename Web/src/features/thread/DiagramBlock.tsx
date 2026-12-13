/**
 * Port of UsualUI/Thread/RenderedBlock.swift's `RenderedBlock` and `DiagramBlock`: a ```mermaid
 * block, drawn in a sandboxed frame of its own (shared/renderedFrame.ts). The block as written shows
 * until the frame says it's drawn, and for good if it fails: offline before the browser kept the
 * renderer, a syntax error, or too slow. Drawn, a bar over it has Copy and Show Code.
 *
 * The frame runs only on screen, and stops 20 s after it scrolls away, as on the Mac. The
 * transcript also unmounts rows far off screen, so each diagram's drawn height is remembered: one
 * coming back holds its place while it draws again, instead of growing from its code.
 */
import { Check, Copy } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { type RenderInit, renderedFramePath, renderedSandbox, reportedHeight } from '@shared/renderedFrame'
import { CodeBlock } from '@/features/thread/CodeBlock'
import { useInSight } from '@/features/thread/inSight'
import { themeCSS } from '@/features/thread/InlineWidget'
import { useMediaSource } from '@/features/thread/mediaSource'
import { useResolvedAppearance } from '@/theme/appearance'

/** Drawn heights, by appearance and source. */
const drawnHeights = new Map<string, number>()

function remember(key: string, height: number) {
  drawnHeights.delete(key)
  drawnHeights.set(key, height)
  if (drawnHeights.size > 200) drawnHeights.delete(drawnHeights.keys().next().value!)
}

export function DiagramBlock({ source }: { source: string }) {
  const [showsCode, setShowsCode] = useState(false)
  if (showsCode) return <CodeBlock code={source} language="mermaid" alternative={{ title: 'Show Diagram', action: () => setShowsCode(false) }} />
  return <RenderedDiagram source={source} showCode={() => setShowsCode(true)} />
}

function RenderedDiagram({ source, showCode }: { source: string; showCode: () => void }) {
  const dark = useResolvedAppearance() === 'dark'
  const key = `${dark ? 'dark' : 'light'}\u0000${source}`
  const [state, setState] = useState<{ key: string; height: number | null; failed: boolean }>({ key, height: drawnHeights.get(key) ?? null, failed: false })
  // A new appearance or source is drawn again.
  const current = state.key === key ? state : { key, height: drawnHeights.get(key) ?? null, failed: false }
  if (current !== state) setState(current)
  const { height, failed } = current
  const media = useMediaSource()
  const online = media ? media.isOnline || media.isDemo : true
  const box = useRef<HTMLDivElement>(null)
  const inSight = useInSight(box)
  const [running, setRunning] = useState(false)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (inSight) {
      setRunning(true)
      return
    }
    // A diagram scrolled away stays a little, in case you scroll back.
    const timer = setTimeout(() => setRunning(false), 20_000)
    return () => clearTimeout(timer)
  }, [inSight])

  // Back online, a diagram that couldn't fetch its renderer tries again. The gateway's connection
  // stands in for the network's, as it does for a widget.
  useEffect(() => {
    if (online) setState((value) => (value.failed ? { ...value, height: drawnHeights.get(value.key) ?? null, failed: false } : value))
  }, [online])

  const drawn = !failed && height !== null
  const copy = () => {
    void navigator.clipboard?.writeText(source).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  const button = 'flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-1 font-medium outline-none hover:bg-selection hover:text-ink focus-visible:ring-[3px] focus-visible:ring-ring/50'

  return (
    <div ref={box} role="figure" aria-label="Diagram" className="flex w-full min-w-0 flex-col gap-1">
      {drawn && (
        <div className="flex h-7 items-center justify-between text-[12px] text-secondary-ink">
          <span>diagram</span>
          <span className="flex items-center gap-1">
            <button type="button" onClick={copy} aria-label={copied ? 'Copied' : 'Copy diagram code'} className={button}>
              {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
              {copied ? 'Copied' : 'Copy'}
            </button>
            <button type="button" onClick={showCode} className={button}>
              Show Code
            </button>
          </span>
        </div>
      )}
      {!drawn && <CodeBlock code={source} language="mermaid" />}
      {drawn && <pre className="sr-only">{source}</pre>}
      {!failed &&
        (running ? (
          <DiagramFrame
            key={key}
            source={source}
            dark={dark}
            height={height}
            report={(report) => {
              if (report === 'failed') setState((value) => (value.key === key ? { ...value, failed: true } : value))
              else {
                remember(key, report)
                setState((value) => (value.key === key && value.height !== report ? { ...value, height: report } : value))
              }
            }}
          />
        ) : (
          height !== null && <div aria-hidden="true" style={{ height }} />
        ))}
    </div>
  )
}

/** The frame: laid out at full width while it draws, unseen under the block as written. */
function DiagramFrame({ source, dark, height, report }: { source: string; dark: boolean; height: number | null; report: (report: number | 'failed') => void }) {
  const frame = useRef<HTMLIFrameElement>(null)
  const reportRef = useRef(report)
  reportRef.current = report
  const [shown, setShown] = useState(false)

  useEffect(() => {
    const element = frame.current
    if (!element) return
    let port: MessagePort | null = null
    let loads = 0
    const onLoad = () => {
      loads += 1
      // A frame that navigated away isn't the diagram any more.
      if (loads > 1) return reportRef.current('failed')
      const channel = new MessageChannel()
      port = channel.port1
      channel.port1.onmessage = (event: MessageEvent<unknown>) => {
        const result = reportedHeight(event.data)
        if (result === null) return
        if (result !== 'failed') setShown(true)
        reportRef.current(result)
      }
      const init: RenderInit = { type: 'usualbot:render', source, dark, css: themeCSS() }
      // An opaque origin can't be named, so '*'; only this frame's window gets it.
      element.contentWindow?.postMessage(init, '*', [channel.port2])
    }
    element.addEventListener('load', onLoad)
    return () => {
      element.removeEventListener('load', onLoad)
      port?.close()
    }
  }, [source, dark])

  return (
    <iframe
      ref={frame}
      title="Diagram"
      aria-hidden="true"
      tabIndex={-1}
      src={renderedFramePath}
      sandbox={renderedSandbox}
      allow=""
      referrerPolicy="no-referrer"
      scrolling="no"
      className="pointer-events-none block w-full border-0 bg-transparent"
      style={{ height: height ?? 1, opacity: shown ? 1 : 0, marginTop: height === null ? -1 : 0 }}
    />
  )
}
