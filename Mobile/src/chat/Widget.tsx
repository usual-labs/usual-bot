/** A page a Bot wrote, running in its message (`::preview{file="…"}`). It's as tall as the page is, within the web's limits. */
import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIndicator, Linking, StyleSheet, Text, View } from 'react-native'
import { widgetFrameHTML, widgetFramePolicy, type WidgetFrameMessage, type WidgetInit, widgetSandbox } from '@shared/widgetFrame'
import { fileName } from '@/features/thread/mediaSource'
import { isReplaced } from '@/features/thread/transcriptRows'
import { loadStep, type WidgetPhase, WidgetSession } from '@/features/thread/widgetBridge'
import { describeError } from '@/gateway/errors'
import type { WidgetDirective } from '@/model/chat/widgetDirective'
import { type WidgetAck, widgetMaxLength } from '@/model/chat/widgetIntent'
import { PlainButton } from '../Controls'
import { getFile, Files } from '../files/source'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { type FrameHandle, FrameView, themeCSS } from './FrameView'

export interface WidgetChat {
  /** Where what you do in a widget goes; `null` in a room, where it can't answer. */
  send: ((words: string) => Promise<WidgetAck>) | null
  /** Goes up as each turn ends: the Bot may have written the page again. */
  turnsEnded: number
  /** The newest message showing each widget's file. */
  succession: ReadonlyMap<string, number>
}

export const Widgets = createContext<WidgetChat | null>(null)

/** `item` and `author`: the message it's in, and the room member who wrote that. */
export function Widget({ directive, item, author }: { directive: WidgetDirective; item: number | null; author: string | null }) {
  const theme = useTheme()
  const chat = useContext(Widgets)
  const source = useContext(Files)
  const name = fileName(directive.file)
  const [phase, setPhase] = useState<WidgetPhase>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const readAt = useRef<number | null>(null)
  const isOnline = source ? source.isOnline || source.isDemo : false
  const runs = chat !== null && item !== null && source !== null
  const replaced = chat !== null && item !== null && isReplaced(chat.succession, directive.file, item, author)
  const turn = chat?.turnsEnded ?? 0
  useEffect(() => {
    if (!source) return
    const step = loadStep(phase, runs, isOnline, readAt.current !== null && readAt.current !== turn, replaced)
    if (step === 'keep') return
    if (step === 'replaced') return setPhase({ kind: 'replaced' })
    if (step === 'waitForGateway') return setPhase({ kind: 'offline' })
    let left = false
    // Not the copy from before: the Bot changes a widget by writing its page again.
    getFile(source, directive.file, true)
      .then((file) => file.text())
      .then(
        (html) => {
          if (left) return
          readAt.current = turn
          // The same page keeps running, with what you did in it.
          setPhase((now) => (now.kind === 'loaded' && now.html === html ? now : { kind: 'loaded', html }))
        },
        (error: unknown) => {
          if (left) return
          readAt.current = turn
          setPhase((now) => (now.kind === 'loaded' ? now : { kind: 'failed', reason: describeError(error) }))
        }
      )
    return () => {
      left = true
    }
    // On appearing, when the gateway comes back, on Try Again, and when a turn ends.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [directive.file, source?.profile, isOnline, attempt, turn, runs, replaced])

  if (phase.kind === 'loaded') return <Running key={phase.html} html={phase.html} name={name} attribute={directive.height} send={chat?.send ?? null} />
  if (runs && phase.kind === 'loading') {
    return (
      <View style={[styles.waiting, { height: directive.height ?? 280, backgroundColor: theme.codeFill }]}>
        <ActivityIndicator />
      </View>
    )
  }
  const why = !runs
    ? 'Open the chat to use this widget.'
    : phase.kind === 'replaced'
      ? 'A newer message below uses this widget’s file, so this one can’t show it anymore.'
      : phase.kind === 'failed'
        ? `Couldn’t show this widget. ${phase.reason}`
        : 'Usual Bot isn’t connected to the gateway. This widget loads when it is.'
  return (
    <View style={[styles.card, { borderColor: theme.border, backgroundColor: theme.codeFill }]}>
      <Symbol name="macwindow" size={18} color={theme.secondary} />
      <View style={styles.words}>
        <Text style={{ color: theme.ink, fontSize: 14, fontWeight: '600' }}>{name}</Text>
        <Text style={{ color: theme.secondary, fontSize: 14, lineHeight: 19 }}>{why}</Text>
        {phase.kind === 'failed' && !source?.isDemo && (
          <PlainButton
            accessibilityRole="button"
            hitSlop={10}
            onPress={() => {
              setPhase({ kind: 'loading' })
              setAttempt((value) => value + 1)
            }}
          >
            <Text style={{ color: theme.ink, fontSize: 14, fontWeight: '600' }}>Try Again</Text>
          </PlainButton>
        )}
      </View>
    </View>
  )
}

function Running({ html, name, attribute, send }: { html: string; name: string; attribute?: number; send: WidgetChat['send'] }) {
  const theme = useTheme()
  const frame = useRef<FrameHandle>(null)
  const [, setSize] = useState(0)
  const latest = useRef(send)
  latest.current = send
  const [session] = useState(
    () =>
      new WidgetSession(
        {
          send: send ? (words) => latest.current?.(words) ?? Promise.resolve({ ok: false, error: 'undelivered' }) : null,
          open: (url) => void Linking.openURL(url),
          resized: () => setSize((value) => value + 1)
        },
        attribute
      )
  )
  const css = themeCSS(theme)
  // The page starts once; a new look goes to it while it runs.
  const init = useMemo<WidgetInit>(() => ({ type: 'usualbot:init', html, css, canSend: send !== null, maxLength: widgetMaxLength }), [html])
  useEffect(() => frame.current?.say({ type: 'theme', css }), [css])
  return (
    <FrameView
      ref={frame}
      html={widgetFrameHTML}
      policy={widgetFramePolicy}
      sandbox={widgetSandbox}
      init={init}
      label={`Widget ${name}`}
      scrolls={session.scrolls}
      hear={(message) => session.receive(message as WidgetFrameMessage, (id, ack) => frame.current?.say({ type: 'ack', id, ack }))}
      style={{ height: session.height, width: session.pageWidth ?? undefined, maxWidth: '100%' }}
    />
  )
}

const styles = StyleSheet.create({
  waiting: { borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  card: { flexDirection: 'row', gap: 10, borderWidth: 1, borderRadius: 14, padding: 12 },
  words: { flex: 1, gap: 3 }
})
