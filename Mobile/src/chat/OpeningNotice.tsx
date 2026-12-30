/** A notice in a chat: one short line, and a card with the rest behind Show More (`noticeWords`). */
import { useContext, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { askHermes } from '@/features/askHermes/askHermes'
import { type NoticeContent, noticeRequest, noticeWords } from '@/model/chat/noticeWords'
import { PlainButton } from '../Controls'
import { useTheme } from '../theme'
import { useHold } from './hold'
import { Notice, TheBot } from './Lines'

export function OpeningNotice({ content }: { content: NoticeContent }) {
  const theme = useTheme()
  const hold = useHold()
  const bot = useContext(TheBot)
  const [open, setOpen] = useState(false)
  const { line, more } = noticeWords(content)
  if (!more) return <Notice text={line} />
  const { rows, paragraphs, ask } = more
  /** All but the first have a line over them. */
  const under = (index: number) => (index === 0 ? undefined : { borderTopWidth: StyleSheet.hairlineWidth, borderColor: theme.border })
  return (
    <View style={styles.notice}>
      <PlainButton {...hold} onPress={() => setOpen(!open)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`${line}, ${open ? 'Show Less' : 'Show More'}`} accessibilityState={{ expanded: open }}>
        <Text style={[styles.line, { color: theme.secondary }]}>
          {line} · <Text style={{ color: theme.ink, fontWeight: '500' }}>{open ? 'Show Less' : 'Show More'}</Text>
        </Text>
      </PlainButton>
      {open && (
        <View style={[styles.card, { backgroundColor: theme.codeFill, borderColor: theme.border }]}>
          {rows.map(({ name, value, isCode }, index) => (
            <View key={name} style={[styles.row, under(index)]} accessible>
              <Text style={[styles.text, { color: theme.ink }]}>{name}</Text>
              <Text style={[isCode ? styles.code : styles.text, { color: theme.secondary }]}>{value}</Text>
            </View>
          ))}
          {paragraphs.map((text, index) => (
            <Text key={index} selectable style={[styles.text, styles.row, { color: theme.ink }, under(rows.length + index)]}>
              {text}
            </Text>
          ))}
          {ask && (
            <PlainButton onPress={() => askHermes({ message: noticeRequest(ask.request, bot) })} accessibilityRole="button" style={[styles.ask, under(rows.length + paragraphs.length)]}>
              <Text style={{ color: theme.ink, fontSize: 15, fontWeight: '600' }}>{ask.label}</Text>
            </PlainButton>
          )}
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  notice: { gap: 8, paddingVertical: 4 },
  line: { fontSize: 14, lineHeight: 19, textAlign: 'center', paddingHorizontal: 20 },
  card: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14 },
  row: { gap: 1, paddingVertical: 10 },
  text: { fontSize: 14, lineHeight: 19 },
  code: { fontFamily: 'Menlo', fontSize: 12, lineHeight: 17 },
  ask: { minHeight: 44, justifyContent: 'center' }
})
