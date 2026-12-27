/** The box's round buttons, and how loud you are while it listens. */
import type { ReactNode } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import type { SendButtonKind } from '@/features/composer/ComposerButtons'
import { noteClock, type VoiceNoteRecorder } from '@/model/voice/voiceNoteRecorder'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'

export const buttonSize = 34

export function RoundButton({ symbol, label, hint, onPress, fill, disabled = false, size = 17 }: { symbol: string; label: string; hint?: string; onPress: () => void; /** Its colour; none is a bare symbol. */ fill?: string; /** Greyed; a tap may still say why. */ disabled?: boolean; size?: number }) {
  const theme = useTheme()
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} accessibilityState={{ disabled }} hitSlop={6} style={({ pressed }) => [styles.button, { backgroundColor: fill ?? 'transparent', opacity: disabled ? 0.3 : pressed ? 0.7 : 1 }]}>
      <Symbol name={symbol} size={size} color={fill ? '#ffffff' : theme.ink} />
    </Pressable>
  )
}

/** Stop, a call, Queue or Send: what the box can do now (`sendButtonKind`). */
export function SendButtons({ kind, accent, canSend, canCall, stopLabel, name, stop, call, send, queue }: { kind: SendButtonKind; accent: string; canSend: boolean; canCall: boolean; stopLabel: string; name: string; stop: () => void; call: () => void; send: () => void; queue: () => void }): ReactNode {
  switch (kind) {
    case 'uploading':
      return (
        <View style={styles.button}>
          <ActivityIndicator accessibilityLabel="Sending" />
        </View>
      )
    case 'stop':
      return <RoundButton symbol="stop.fill" size={13} label={stopLabel} fill={accent} onPress={stop} />
    case 'call':
      return canCall && <RoundButton symbol="waveform" label={`Call ${name}`} fill={accent} onPress={call} />
    case 'none':
      return null
    default:
      return (
        <>
          {kind !== 'send' && <RoundButton symbol="text.append" label="Queue" hint="Sends it when this reply ends" fill={kind === 'queue' ? accent : undefined} disabled={!canSend} onPress={queue} />}
          {kind !== 'queue' && <RoundButton symbol="arrow.up" label="Send" fill={accent} disabled={!canSend} onPress={send} />}
        </>
      )
  }
}

export function Levels({ levels, count, tall = 22 }: { levels: readonly number[]; count: number; tall?: number }) {
  const theme = useTheme()
  return (
    <View style={[styles.levels, { height: tall }]} accessible={false}>
      {[...Array<number>(count).fill(0), ...levels].slice(-count).map((level, index) => (
        <View key={index} style={{ width: 3, borderRadius: 1.5, height: 3 + (tall - 3) * Math.min(1, level), backgroundColor: theme.ink }} />
      ))}
    </View>
  )
}

/** How long a voice note is so far, and how loud. */
export function Recording({ recorder }: { recorder: VoiceNoteRecorder }) {
  const theme = useTheme()
  const clock = noteClock(recorder.seconds)
  return (
    <View style={styles.recording} accessible accessibilityLabel={`Recording a voice note, ${clock}`}>
      <View style={[styles.dot, { backgroundColor: theme.danger, opacity: recorder.phase === 'recording' ? 1 : 0.3 }]} />
      <Text style={{ color: theme.ink, fontSize: 15, fontVariant: ['tabular-nums'] }}>{clock}</Text>
      <View style={styles.loud}>
        <Levels levels={recorder.levels} count={30} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  button: { width: buttonSize, height: buttonSize, borderRadius: buttonSize / 2, alignItems: 'center', justifyContent: 'center' },
  levels: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  recording: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  loud: { flex: 1, alignItems: 'flex-end', overflow: 'hidden' }
})
