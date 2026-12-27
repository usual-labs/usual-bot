import { memo, useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { EnrichedMarkdownText, type MarkdownStyle } from 'react-native-enriched-markdown'
import { splitAttachments } from '@/model/chat/attachment'
import { itemText } from '@/model/chat/transcriptItem'
import { messageBlocks } from '@/features/thread/markdownBlocks'
import type { ChatRow } from './rows'
import { type Theme, useTheme } from './theme'

/** One line of a chat: a date, a message, or what the Bot is doing. */
export const Message = memo(function Message({ row }: { row: ChatRow }) {
  const theme = useTheme()
  if (row.kind === 'live') {
    return row.draft === '' ? (
      <Text style={[styles.note, styles.working, { color: theme.secondary }]} accessibilityLabel={row.working.spoken ?? row.working.text}>
        {row.working.text}
      </Text>
    ) : (
      <Reply text={row.draft} theme={theme} isWriting />
    )
  }
  if (row.kind === 'unsent') {
    return (
      <View style={[styles.yours, styles.unsent]}>
        <View style={{ opacity: row.failed ? 1 : 0.6 }}>
          <Yours text={row.message.text} theme={theme} />
        </View>
        <Text style={{ fontSize: 12, textAlign: 'right', color: row.failed ? theme.danger : theme.secondary }}>{row.words}</Text>
        {row.retry && (
          <Pressable onPress={row.retry} accessibilityRole="button" hitSlop={8}>
            <Text style={{ fontSize: 13, fontWeight: '600', color: theme.accent }}>{row.failed ? 'Retry' : 'Send'}</Text>
          </Pressable>
        )}
      </View>
    )
  }
  const { item, date, joinsAbove, joinsBelow } = row
  return (
    <View style={{ paddingTop: joinsAbove ? 2 : 10 }}>
      {date !== undefined && <Text style={[styles.date, { color: theme.secondary }]}>{date}</Text>}
      {item.content.kind === 'user' ? (
        <Yours text={item.content.text} theme={theme} />
      ) : item.content.kind === 'assistant' ? (
        <Reply text={item.content.text} theme={theme} joinsAbove={joinsAbove} joinsBelow={joinsBelow} />
      ) : (
        <Text style={[styles.note, { color: theme.secondary }]}>{itemText(item.content) ?? ''}</Text>
      )}
    </View>
  )
}, sameRow)

/** The rows are made again for every word that comes, and only the live one has changed. */
function sameRow({ row: a }: { row: ChatRow }, { row: b }: { row: ChatRow }): boolean {
  if (a.kind !== 'item' || b.kind !== 'item') return false
  return a.item === b.item && a.date === b.date && a.joinsAbove === b.joinsAbove && a.joinsBelow === b.joinsBelow
}

function Yours({ text: raw, theme }: { text: string; theme: Theme }) {
  const { text, attachments } = splitAttachments(raw)
  return (
    <View style={styles.yours}>
      {attachments.map((file) => (
        <File key={file.path} path={file.path} theme={theme} />
      ))}
      {text.trim() !== '' && (
        <View style={[styles.bubble, { backgroundColor: theme.userBubble }]}>
          <Text style={[styles.text, { color: theme.userInk }]} selectable>
            {text.trim()}
          </Text>
        </View>
      )}
    </View>
  )
}

function Reply({ text, theme, joinsAbove = false, joinsBelow = false, isWriting = false }: { text: string; theme: Theme; joinsAbove?: boolean; joinsBelow?: boolean; isWriting?: boolean }) {
  const style = useMemo(() => markdownStyle(theme), [theme])
  return (
    <View style={[styles.reply, { backgroundColor: theme.bubble, borderTopLeftRadius: joinsAbove ? 6 : 18, borderBottomLeftRadius: joinsBelow ? 6 : 18 }]}>
      {messageBlocks(text).map((block, index) =>
        block.kind === 'markdown' ? (
          <EnrichedMarkdownText key={index} markdown={block.text} markdownStyle={style} flavor="github" selectable streamingAnimation={isWriting} />
        ) : (
          <File key={index} path={block.kind === 'media' ? block.path : 'A page the Bot made'} theme={theme} />
        )
      )}
    </View>
  )
}

/** A file's name. Opening files isn't part of the trial. */
function File({ path, theme }: { path: string; theme: Theme }) {
  return (
    <View style={[styles.file, { borderColor: theme.border, backgroundColor: theme.floating }]}>
      <Text style={{ color: theme.ink, fontSize: 15 }} numberOfLines={1}>
        {path.split('/').at(-1)}
      </Text>
    </View>
  )
}

function markdownStyle(theme: Theme): MarkdownStyle {
  const text = { fontSize: 17, lineHeight: 23, color: theme.ink, marginTop: 0, marginBottom: 8 }
  const heading = { ...text, fontWeight: '600' }
  return {
    paragraph: text,
    h1: { ...heading, fontSize: 22, lineHeight: 28 },
    h2: { ...heading, fontSize: 20, lineHeight: 26 },
    h3: heading,
    h4: heading,
    list: { ...text, bulletColor: theme.secondary, markerColor: theme.secondary },
    blockquote: { ...text, color: theme.secondary, borderColor: theme.border },
    link: { color: theme.accent, underline: false },
    code: { fontSize: 15, color: theme.ink, backgroundColor: theme.codeFill, borderColor: theme.border },
    codeBlock: { fontSize: 14, lineHeight: 20, color: theme.ink, backgroundColor: theme.codeFill, borderColor: theme.border, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 8 },
    table: { fontSize: 15, color: theme.ink, borderColor: theme.border, headerBackgroundColor: theme.codeFill, headerTextColor: theme.ink, borderRadius: 12, marginBottom: 8 },
    thematicBreak: { color: theme.border }
  }
}

const styles = StyleSheet.create({
  date: { textAlign: 'center', fontSize: 12, fontWeight: '500', paddingTop: 10, paddingBottom: 12 },
  note: { fontSize: 14, textAlign: 'center', paddingVertical: 4 },
  working: { textAlign: 'left', paddingTop: 12 },
  yours: { alignItems: 'flex-end', gap: 6, paddingLeft: 56 },
  unsent: { paddingTop: 10, gap: 4 },
  bubble: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9 },
  text: { fontSize: 17, lineHeight: 23 },
  reply: { alignSelf: 'flex-start', maxWidth: '100%', borderTopRightRadius: 18, borderBottomRightRadius: 18, paddingHorizontal: 14, paddingTop: 9, paddingBottom: 1, gap: 6 },
  file: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 8, maxWidth: 260 }
})
