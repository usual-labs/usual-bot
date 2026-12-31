/**
 * Marks on a picture before it goes: lines you draw, and numbered pins with a note each. Done puts
 * the marked copy in its place, with the notes to send as text; Close leaves the picture as it was.
 */
import { useHeaderHeight } from '@react-navigation/elements'
import { type ComponentRef, useEffect, useRef, useState } from 'react'
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Markup, markedName, spokenPicture } from '@/model/chat/markup'
import { watch } from '@/model/watch/watch'
import { markup as drawer, MarkupView } from '../../modules/phone-parts'
import { PlainButton } from '../Controls'
import { sayProblem } from '../kit/dialogs'
import { BarButton, openSheet, useBar } from '../kit/pages'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { attachment, type PhoneAttachment } from './attached'

/** The picture as you added it and what's on it, by the file in the box: marking it again starts from both, not over the last marks. */
const before = new Map<string, { original: PhoneAttachment; markup: Markup }>()

export function openMarkup(file: PhoneAttachment, done: (marked: PhoneAttachment) => void) {
  openSheet({ title: 'Mark Up', name: 'mark_up', isFull: true, render: (close) => <MarkupPage file={file} done={done} close={close} /> })
}

function MarkupPage({ file, done, close }: { file: PhoneAttachment; done: (marked: PhoneAttachment) => void; close: () => void }) {
  const theme = useTheme()
  const bar = useHeaderHeight()
  const insets = useSafeAreaInsets()
  const { height } = useReanimatedKeyboardAnimation()
  const over = useAnimatedStyle(() => ({ paddingBottom: Math.max(insets.bottom + 8, -height.value + 8) }))
  const { original, markup: earlier } = before.get(file.id) ?? { original: file, markup: new Markup() }
  const [markup, setMarkup] = useState(earlier)
  const [drops, setDrops] = useState(false)
  const [isDrawing, setDrawing] = useState(false)
  const notes = useRef(new Map<string, ComponentRef<typeof TextInput>>())
  const [added, setAdded] = useState<string | null>(null)
  // A pin is dropped to say something about it.
  useEffect(() => {
    if (added) notes.current.get(added)?.focus()
  }, [added])
  const marks = { strokes: markup.strokes.map((line) => line.map(({ x, y }): [number, number] => [x, y])), pins: markup.pins.map(({ point: { x, y } }): [number, number] => [x, y]) }

  const pin = (x: number, y: number) => {
    const { markup: next, id } = markup.pin({ x, y })
    setMarkup(next)
    setAdded(id)
  }
  const finish = async () => {
    if (markup.isEmpty) {
      before.delete(file.id)
      if (file !== original) done(original)
      return close()
    }
    setDrawing(true)
    try {
      const made = await drawer!.render(original.uri, marks, markedName(original.name).name)
      watch('markup.done', { strokes: markup.strokes.length, pins: markup.pins.length, bytes: made.bytes })
      before.set(file.id, { original, markup })
      done({ ...attachment(made.uri, made.name), id: file.id, notes: markup.notes })
      close()
    } catch (error) {
      setDrawing(false)
      sayProblem('The marks couldn’t be drawn into the picture', error instanceof Error ? error.message : String(error))
    }
  }
  useBar({ headerRight: () => <BarButton title="Done" prominent disabled={isDrawing} onPress={() => void finish()} /> })

  if (!MarkupView) return null
  return (
    <Animated.View style={[styles.page, { backgroundColor: theme.window, paddingTop: bar + 8 }, over]}>
      <MarkupView
        style={styles.picture}
        picture={original.uri}
        marks={marks}
        drops={drops}
        onStroke={({ nativeEvent }) => setMarkup((now) => now.draw(nativeEvent.points.map(([x, y]) => ({ x, y }))))}
        onPin={({ nativeEvent }) => pin(nativeEvent.x, nativeEvent.y)}
        accessible
        accessibilityRole="image"
        accessibilityLabel={spokenPicture(markup)}
        accessibilityActions={[{ name: 'pin', label: 'Add Pin in the Middle' }]}
        onAccessibilityAction={() => pin(0.5, 0.5)}
      />
      <Text style={[styles.hint, { color: theme.secondary }]}>{drops ? 'Tap the picture to drop a numbered pin, then write what it’s about.' : 'Draw on the picture, or pick Pin to drop numbered notes.'}</Text>
      <View style={styles.tools}>
        <Tool symbol="pencil.tip" label="Draw" isOn={!drops} onPress={() => setDrops(false)} />
        <Tool symbol="mappin" label="Pin" isOn={drops} onPress={() => setDrops(true)} />
        <View style={styles.gap} />
        <Tool symbol="arrow.uturn.backward" label="Undo" disabled={!markup.canUndo} onPress={() => setMarkup(markup.undo())} />
        <Tool symbol="trash" label="Clear" disabled={markup.isEmpty} onPress={() => setMarkup(new Markup())} />
      </View>
      {markup.pins.length > 0 && (
        <ScrollView style={styles.notes} contentContainerStyle={styles.lines} keyboardShouldPersistTaps="handled">
          {markup.pins.map(({ id, note }, index) => (
            <View key={id} style={styles.note}>
              <View style={styles.number} accessible={false}>
                <Text style={styles.digits}>{index + 1}</Text>
              </View>
              <TextInput
                ref={(field) => {
                  if (field) notes.current.set(id, field)
                  else notes.current.delete(id)
                }}
                value={note}
                onChangeText={(words) => setMarkup((now) => now.setNote(id, words))}
                placeholder={`Note for pin ${index + 1}`}
                placeholderTextColor={theme.secondary}
                accessibilityLabel={`Pin ${index + 1}`}
                returnKeyType="done"
                style={[styles.words, { color: theme.ink, backgroundColor: theme.chip }]}
              />
            </View>
          ))}
        </ScrollView>
      )}
    </Animated.View>
  )
}

function Tool({ symbol, label, isOn, disabled = false, onPress }: { symbol: string; label: string; /** Which one your finger does; none for a button. */ isOn?: boolean; disabled?: boolean; onPress: () => void }) {
  const theme = useTheme()
  return (
    <PlainButton onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, selected: isOn }} hitSlop={4} style={[styles.tool, { backgroundColor: isOn ? theme.ink : theme.chip, opacity: disabled ? 0.4 : 1 }]}>
      <Symbol name={symbol} size={16} color={isOn ? theme.pane : theme.ink} />
      {isOn !== undefined && <Text style={{ color: isOn ? theme.pane : theme.ink, fontSize: 15 }}>{label}</Text>}
    </PlainButton>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, gap: 10 },
  picture: { flex: 1, marginHorizontal: 12 },
  hint: { fontSize: 13, lineHeight: 18, textAlign: 'center', paddingHorizontal: 24 },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16 },
  tool: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minWidth: 44, height: 38, paddingHorizontal: 12, borderRadius: 19 },
  gap: { flex: 1 },
  notes: { flexGrow: 0, maxHeight: 170 },
  lines: { gap: 8, paddingHorizontal: 16 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  // The pins' own red.
  number: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ed3333' },
  digits: { color: '#ffffff', fontSize: 13, fontWeight: '700' },
  words: { flex: 1, fontSize: 16, height: 40, borderRadius: 10, paddingHorizontal: 12 }
})
