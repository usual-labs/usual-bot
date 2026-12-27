/**
 * The box while you dictate, after today's (UsualUI/Thread/DictationBar.swift): the keys go down,
 * the words show above a row of ✕, your voice, Stop and Send, and it says when it's starting, or
 * sending what it heard.
 */
import { useEffect, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { local } from '@/lib/storage'
import type { Dictation } from '@/model/voice/dictation'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { Voice } from './BoxButtons'
import type { Hold } from './TalkButton'
import type { Ears } from './useDictation'

/** The newest lines show; the ones before go up out of sight. */
const lines = 3
/** New words are grey this long, then in ink like the rest. */
const settleMs = 400
/** How many takes say what Stop and ✕ do, and for how long. */
const hints = { key: 'dictation.hints', most: 3, seconds: 3 }

const sameStart = (one: string, other: string) => {
  let at = 0
  while (at < one.length && one[at] === other[at]) at++
  return at
}

/** How much of `text` has been there a moment. */
function useSettled(text: string): number {
  const [old, setOld] = useState(text)
  const waits = useRef(new Set<ReturnType<typeof setTimeout>>())
  useEffect(() => {
    const wait = setTimeout(() => (waits.current.delete(wait), setOld(text)), settleMs)
    waits.current.add(wait)
  }, [text])
  useEffect(() => () => waits.current.forEach(clearTimeout), [])
  return sameStart(old, text)
}

export function TakeWords({ dictation, text, hold, ears, lineHeight }: { dictation: Dictation; text: string; hold: Hold; ears: Ears; lineHeight: number }) {
  const theme = useTheme()
  const settled = useSettled(text)
  const [takes] = useState(() => Number(local.get(hints.key) ?? 0))
  const isNew = takes < hints.most
  useEffect(() => {
    if (isNew) local.set(hints.key, String(takes + 1))
    // Once for each take.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (text !== '') {
    return (
      <View style={[styles.words, { maxHeight: lines * lineHeight }]} accessible accessibilityLabel={text}>
        <Text style={{ fontSize: 18, lineHeight, color: theme.ink }}>
          {text.slice(0, settled)}
          <Text style={{ color: theme.secondary }}>{text.slice(settled)}</Text>
        </Text>
      </View>
    )
  }
  const { kind } = dictation.state
  const seconds = dictation.listened() ?? 0
  const caption =
    hold === 'away' ? 'Let go to cancel'
    : hold === 'talking' ? 'Let go to send. Slide away to cancel.'
    : kind === 'starting' ? 'Preparing…'
    : kind !== 'listening' ? ''
    // A gateway that can't write as you speak sends nothing meanwhile.
    : ears === 'gateway' && seconds > hints.seconds ? 'Listening. Your words appear when you stop.'
    : isNew && seconds <= hints.seconds ? null
    : ''
  const style = [styles.caption, { color: hold === 'away' ? theme.danger : theme.secondary, minHeight: lineHeight }]
  if (caption !== null) return <Text style={style}>{caption}</Text>
  return (
    <Text style={style} accessibilityLabel="Stop to edit. Cancel to discard.">
      Stop to edit. <Symbol name="xmark" size={12} color={theme.secondary} /> to discard.
    </Text>
  )
}

/** Between ✕ and Stop: how loud you are, or what it's doing once there's nothing to hear. */
export function TakeFill({ dictation }: { dictation: Dictation }) {
  const theme = useTheme()
  const label = dictation.sending !== null ? 'Sending…' : dictation.state.kind === 'transcribing' ? 'Transcribing…' : null
  if (label === null) return <Voice levels={dictation.levels} />
  return (
    <Text style={[styles.label, { color: theme.secondary }]} numberOfLines={1} accessibilityLiveRegion="polite">
      {label}
    </Text>
  )
}

const styles = StyleSheet.create({
  words: { justifyContent: 'flex-end', overflow: 'hidden' },
  caption: { fontSize: 15, lineHeight: 20 },
  label: { flex: 1, fontSize: 15, textAlign: 'center' }
})
