/** Reading a widget's page from the gateway, for the message that shows it and for a tab of its own. */
import { useEffect, useRef, useState } from 'react'
import { loadFile } from '@/features/files/fileSource'
import { fileName } from '@/features/thread/mediaSource'
import { loadStep, type WidgetPhase } from '@/features/thread/widgetBridge'
import { describeError } from '@/gateway/errors'

/** Whose files its path names, and on which gateway. */
export interface WidgetSource {
  gatewayId: string
  profile: string | null
  sessionId: string | null
  isDemo: boolean
  isOnline: boolean
}

/** `source`: `null` where a widget doesn't run. `turn` goes up as each turn of its chat ends: the page may have been written again. */
export function useWidgetPage(source: WidgetSource | null, file: string, turn: number, isReplaced = false): { phase: WidgetPhase; retry: () => void } {
  const [phase, setPhase] = useState<WidgetPhase>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const readAt = useRef<number | null>(null)
  const runs = source !== null
  const isOnline = source !== null && (source.isOnline || source.isDemo)
  const isStale = readAt.current !== null && readAt.current !== turn

  useEffect(() => {
    if (!source) return
    const step = loadStep(phase, runs, isOnline, isStale, isReplaced)
    if (step === 'keep') return
    if (step === 'replaced') return setPhase({ kind: 'replaced' })
    if (step === 'waitForGateway') return setPhase({ kind: 'offline' })
    const controller = new AbortController()
    const { gatewayId, profile, sessionId, isDemo } = source
    // Not from the media cache: the Bot updates a widget by rewriting its page.
    loadFile({ gatewayId, file: { name: fileName(file), path: file, mime: 'text/html' }, profile, sessionId, isDemo, signal: controller.signal })
      .then((blob) => blob.text())
      .then(
        (html) => {
          if (controller.signal.aborted) return
          readAt.current = turn
          // The same page keeps running, with its state.
          setPhase((current) => (current.kind === 'loaded' && current.html === html ? current : { kind: 'loaded', html }))
        },
        (error: unknown) => {
          if (controller.signal.aborted) return
          readAt.current = turn
          // A page already showing stays, offline included.
          setPhase((current) => (current.kind === 'loaded' ? current : { kind: 'failed', reason: describeError(error) }))
        }
      )
    return () => controller.abort()
    // The load runs on appearing, when the gateway comes back, on Try Again, or when a turn in its chat ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, source?.profile, isOnline, attempt, turn, runs, isReplaced])

  const retry = () => {
    setPhase({ kind: 'loading' })
    setAttempt((value) => value + 1)
  }
  return { phase, retry }
}
