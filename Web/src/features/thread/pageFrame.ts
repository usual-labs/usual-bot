/**
 * The frame a page a Bot wrote runs in, for inline widgets and artifacts: it gets the page and a private port once
 * it's there. A frame loads again when the page is written in, and when the page leaves for another: only one
 * still running the page answers on its port. One that doesn't is made again, and the page it left for never
 * gets the port.
 */
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type WidgetInit, widgetPingTimeoutMs } from '@shared/widgetFrame'

interface Says {
  type: string
}

export interface PageFrameOptions<Said extends Says, Heard> {
  /** What the frame is handed, read as it loads. */
  init: () => WidgetInit
  /** The page has a new port; `say` reaches it. */
  begin: (say: (message: Heard) => void) => void
  receive: (message: Said, say: (message: Heard) => void) => void
}

export interface PageFrame<Heard> {
  ref: RefObject<HTMLIFrameElement | null>
  /** The iframe's key: another is a frame made again. */
  key: number
  say: (message: Heard) => void
}

/** `page`: another one starts over. */
export function usePageFrame<Said extends Says, Heard>(page: string, options: PageFrameOptions<Said, Heard>): PageFrame<Heard> {
  const ref = useRef<HTMLIFrameElement>(null)
  const port = useRef<MessagePort | null>(null)
  const [generation, setGeneration] = useState(0)
  const latest = useRef(options)
  useLayoutEffect(() => {
    latest.current = options
  })

  useEffect(() => {
    const element = ref.current
    if (!element) return
    let loads = 0
    let pings = 0
    let unanswered: ReturnType<typeof setTimeout> | undefined
    const onLoad = () => {
      loads += 1
      if (loads > 1) {
        pings += 1
        clearTimeout(unanswered)
        unanswered = setTimeout(() => setGeneration((value) => value + 1), widgetPingTimeoutMs)
        port.current?.postMessage({ type: 'ping', id: pings })
        return
      }
      const channel = new MessageChannel()
      const say = (message: Heard) => channel.port1.postMessage(message)
      port.current?.close()
      port.current = channel.port1
      latest.current.begin(say)
      channel.port1.onmessage = (event: MessageEvent<Said & { id?: number }>) => {
        if (event.data?.type === 'pong') {
          if (event.data.id === pings) clearTimeout(unanswered)
          return
        }
        latest.current.receive(event.data, say)
      }
      // An opaque origin can't be named, so '*'; only this frame's window gets it.
      element.contentWindow?.postMessage(latest.current.init(), '*', [channel.port2])
    }
    element.addEventListener('load', onLoad)
    return () => {
      element.removeEventListener('load', onLoad)
      clearTimeout(unanswered)
      port.current?.close()
      port.current = null
    }
  }, [page, generation])

  const say = useCallback((message: Heard) => port.current?.postMessage(message), [])
  return { ref, key: generation, say }
}
