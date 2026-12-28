/**
 * What the page's own thread does, for the trials' log: freezes, code that runs late, slow keys and
 * clicks, failures, and whether the page shows and has a network. Never what was typed or shown.
 */
import { type LongFrame, slowFrame } from '@/model/watch/slowFrames'
import { safeWords, stopwatch, watch } from '@/model/watch/watch'

/** Shorter than this nobody notices. */
const hangMs = 200
const slowInputMs = 100
const lateMs = 250
/** Nobody waits for these: a drag from another app holds the page's drawing, and each move would be a line. */
const passing = /^(drag|pointer(over|out|enter|leave)|mouse(over|out|enter|leave))/
const beatMs = 1_000
/** Later than this the Mac slept, or stopped the page: not the page's own slowness. */
const pausedMs = 30_000

/** How late a beat came, and what to call it; `null` when it's in time. A hidden page's timers come once a second or slower by design. */
export function lateBeat(sinceLast: number, hidden: boolean): { event: string; ms: number } | null {
  const late = Math.round(sinceLast - beatMs)
  if (late > pausedMs) return { event: 'code.paused', ms: late }
  if (late <= lateMs) return null
  if (hidden) return late > 5_000 ? { event: 'code.slowed', ms: late } : null
  return { event: 'code.late', ms: late }
}

/** `api.gateways.http.sessions` for a gateway's address: the parts we named, never an ID or a Bot's name. */
export function requestShape(address: string, origin: string): string | null {
  let url: URL
  try {
    url = new URL(address)
  } catch {
    return null
  }
  if (url.origin.replace(/^ws/, 'http') !== origin.replace(/^ws/, 'http')) return 'elsewhere'
  const parts = url.pathname.split('/').filter(Boolean)
  if (parts[0] !== 'api') return 'page'
  if (parts[1] !== 'gateways') return ['api', parts[1]].filter(Boolean).join('.')
  if (parts[3] === 'socket') {
    // The gateway's own path is in the query: `/api/audio/transcribe/stream`.
    const path = (url.searchParams.get('path') ?? '').split('?')[0]!.split('/').filter(Boolean)
    return ['socket', ...path.slice(1, 3)].join('.')
  }
  return ['gateway', parts[3], parts[3] === 'http' ? parts[5] : undefined].filter(Boolean).join('.')
}

function observe(type: string, options: Record<string, unknown>, each: (entry: PerformanceEntry) => void): () => void {
  try {
    if (!PerformanceObserver.supportedEntryTypes.includes(type)) return () => undefined
    const observer = new PerformanceObserver((list) => list.getEntries().forEach(each))
    observer.observe({ type, ...options } as PerformanceObserverInit)
    return () => observer.disconnect()
  } catch {
    return () => undefined
  }
}

/** Watches until the returned function is called. */
export function watchPage(): () => void {
  const stops: Array<() => void> = []
  const listen = (target: EventTarget, name: string, listener: (event: Event) => void, options?: AddEventListenerOptions) => {
    target.addEventListener(name, listener, options)
    stops.push(() => target.removeEventListener(name, listener, options))
  }

  stops.push(observe('longtask', { buffered: true }, (entry) => entry.duration >= hangMs && watch('hang', { ms: Math.round(entry.duration) })))
  // What it was doing, where the browser says.
  stops.push(
    observe('long-animation-frame', { buffered: true }, (entry) => {
      const frame = entry as unknown as LongFrame
      if (frame.blockingDuration >= hangMs - 50) watch('hang.in', slowFrame(frame, location.origin))
    })
  )

  // One key press is several events with one start: the slowest says it.
  let lastInput = -1
  stops.push(
    observe('event', { durationThreshold: 104 }, (entry) => {
      const { duration, startTime, processingStart, processingEnd } = entry as PerformanceEventTiming
      if (duration < slowInputMs || startTime === lastInput || passing.test(entry.name)) return
      lastInput = startTime
      watch('input.slow', { kind: entry.name, ms: Math.round(duration), wait_ms: Math.round(processingStart - startTime), work_ms: Math.round(processingEnd - processingStart) })
    })
  )

  // Requests that took over a second, by what they were for. The replies' own timings are the link's.
  stops.push(
    observe('resource', {}, (entry) => {
      if (entry.duration < 1_000) return
      const { initiatorType, transferSize } = entry as PerformanceResourceTiming
      watch('request.slow', { what: requestShape(entry.name, location.origin), by: initiatorType, ms: Math.round(entry.duration), bytes: transferSize })
    })
  )

  let last = performance.now()
  const beat = setInterval(() => {
    const now = performance.now()
    const late = lateBeat(now - last, document.hidden)
    last = now
    if (late) watch(late.event, { ms: late.ms })
  }, beatMs)
  stops.push(() => clearInterval(beat))

  const memory = setInterval(() => {
    const heap = (performance as { memory?: { usedJSHeapSize: number } }).memory
    watch('page.size', { heap_mb: heap ? Math.round(heap.usedJSHeapSize / 1_048_576) : null, elements: document.getElementsByTagName('*').length })
  }, 60_000)
  stops.push(() => clearInterval(memory))

  listen(window, 'error', (event) => {
    const { error, message, lineno } = event as ErrorEvent
    // A picture that didn't load is an `error` event too, without one.
    if (error || message) watch('problem.error', { words: safeWords(error ?? message), line: lineno })
  })
  listen(window, 'unhandledrejection', (event) => watch('problem.rejection', { words: safeWords((event as PromiseRejectionEvent).reason) }))
  const say = console.error
  console.error = (...parts: unknown[]) => {
    say(...parts)
    // The page's own words first, then what failed.
    watch('problem.console', { words: parts.slice(0, 2).map(safeWords).join(' ') })
  }
  stops.push(() => (console.error = say))

  let since = stopwatch()
  const told = (event: string) => {
    watch(event, { after_ms: since() })
    since = stopwatch()
  }
  listen(document, 'visibilitychange', () => told(document.hidden ? 'page.hidden' : 'page.visible'))
  listen(window, 'online', () => watch('network.back'))
  listen(window, 'offline', () => watch('network.lost'))
  return () => stops.forEach((stop) => stop())
}

/**
 * The other sockets than the gateway's own (`watchLink` has that one): speech, a Bot's screen, a
 * terminal. Each stays the browser's own socket: noVNC refuses one of a subclass.
 */
export function watchSockets(): () => void {
  const Real = window.WebSocket
  const Watched = new Proxy(Real, {
    construct(_, [address, protocols]: [string | URL, (string | string[])?]) {
      const socket = protocols === undefined ? new Real(address) : new Real(address, protocols)
      const what = requestShape(new URL(address, location.href).href, location.origin)
      const ms = stopwatch()
      let opened = false
      socket.addEventListener('open', () => {
        opened = true
        watch('socket.opened', { what, ms: ms() })
      })
      socket.addEventListener('close', (event) => watch('socket.closed', { what, code: event.code, clean: event.wasClean, opened, ms: ms() }))
      return socket
    }
  })
  window.WebSocket = Watched
  return () => {
    if (window.WebSocket === Watched) window.WebSocket = Real
  }
}
