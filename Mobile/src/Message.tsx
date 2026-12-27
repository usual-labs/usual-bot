import { useNavigation } from '@react-navigation/native'
import type { NativeStackNavigationProp } from '@react-navigation/native-stack'
import { memo, useContext, useMemo } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { EnrichedMarkdownText, type MarkdownStyle } from 'react-native-enriched-markdown'
import { splitAttachments } from '@/model/chat/attachment'
import { itemText, type TranscriptItem } from '@/model/chat/transcriptItem'
import { messageParts, quoted } from '@/features/composer/quotes'
import { messageBlocks } from '@/features/thread/markdownBlocks'
import { fromRoutine } from '@/model/chat/gatewayTurn'
import { fileKind } from '@/features/files/fileKind'
import type { ChatThread } from '@/model/chat/ChatThread'
import { Tally } from '@/model/watch/watch'
import { Cards, Failure } from './Cards'
import { Line } from './Lines'
import { ChatFiles, Picture } from './Picture'
import type { ChatRow } from './rows'
import type { Screens } from './screens'
import { SwipeToReply } from './SwipeToReply'
import { type Theme, useTheme } from './theme'

/** Rows drawn, by kind: while a reply is written only the live one should be. */
const drawn = new Tally('rows.drawn')

/** One line of a chat: a date, a message, or what the Bot is doing. `reply` has to stay the same one: a new one doesn't redraw a row (`sameRow`). */
export const Message = memo(function Message({ row, thread, name, reply }: { row: ChatRow; thread: ChatThread; name: string; reply: (item: TranscriptItem) => void }) {
  const theme = useTheme()
  drawn.add(row.kind === 'item' ? row.item.content.kind : row.kind)
  if (row.kind === 'cards') return <Cards thread={thread} name={name} />
  if (row.kind === 'failure') return <Failure failure={row.failure} thread={thread} name={name} />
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
  const words = (
    <>
      {item.content.kind === 'user' ? (
        <Yours text={item.content.text} theme={theme} onReply={() => reply(item)} />
      ) : item.content.kind === 'assistant' ? (
        <Reply text={item.content.text} theme={theme} joinsAbove={joinsAbove} joinsBelow={joinsBelow} />
      ) : item.content.kind === 'routine' || item.content.kind === 'background' ? (
        <Titled title={item.content.kind === 'routine' ? fromRoutine(item.content.name) : `Background task: ${item.content.task}`} text={itemText(item.content) ?? ''} theme={theme} />
      ) : item.content.kind === 'notice' ? (
        <Text style={[styles.note, { color: theme.secondary }]}>{item.content.text}</Text>
      ) : item.content.kind === 'output' ? (
        <Text selectable style={[styles.output, { color: theme.ink, backgroundColor: theme.codeFill, borderColor: theme.border }]}>
          {item.content.text}
        </Text>
      ) : (
        <Line content={item.content} />
      )}
    </>
  )
  return (
    <View style={{ paddingTop: joinsAbove ? 2 : 10 }}>
      {date !== undefined && <Text style={[styles.date, { color: theme.secondary }]}>{date}</Text>}
      {quoted(item, name) === null ? words : <SwipeToReply onReply={() => reply(item)}>{words}</SwipeToReply>}
    </View>
  )
}, sameRow)

/** The Bot's own words that no message of yours asked for, with where they come from over them. */
function Titled({ title, text, theme }: { title: string; text: string; theme: Theme }) {
  return (
    <View style={styles.titled}>
      <Text style={{ color: theme.secondary, fontSize: 13, fontWeight: '500' }} numberOfLines={2}>
        {title}
      </Text>
      {text.trim() !== '' && <Reply text={text} theme={theme} />}
    </View>
  )
}

/** The rows are made again for every word that comes, and only the live one has changed. */
function sameRow({ row: a }: { row: ChatRow }, { row: b }: { row: ChatRow }): boolean {
  if (a.kind !== 'item' || b.kind !== 'item') return false
  return a.item === b.item && a.date === b.date && a.joinsAbove === b.joinsAbove && a.joinsBelow === b.joinsBelow
}

/** Your message: its files, then what it quotes, each quote with what you said to it. `onReply` is for VoiceOver, which can't swipe a row. */
function Yours({ text: raw, theme, onReply }: { text: string; theme: Theme; onReply?: () => void }) {
  const { text, attachments } = splitAttachments(raw)
  return (
    <View style={styles.yours}>
      {attachments.map((file) => (
        <File key={file.path} path={file.path} theme={theme} />
      ))}
      {text.trim() !== '' && (
        <View style={[styles.bubble, { backgroundColor: theme.userBubble }]}>
          {messageParts(text.trim()).map((part, index) =>
            part.kind === 'quote' ? (
              <View key={index} style={[styles.quote, { borderColor: `${theme.userInk}59` }]}>
                <Text style={{ fontSize: 13, lineHeight: 18, color: `${theme.userInk}b3` }} numberOfLines={2}>
                  {part.text}
                </Text>
              </View>
            ) : (
              <Text key={index} style={[styles.text, { color: theme.userInk }]} selectable accessibilityActions={onReply && replyAction} onAccessibilityAction={onReply}>
                {part.text}
              </Text>
            )
          )}
        </View>
      )}
    </View>
  )
}

const replyAction = [{ name: 'reply', label: 'Reply' }]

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

/** A picture, or a file's name: a tap opens it. */
function File({ path, theme }: { path: string; theme: Theme }) {
  const navigation = useNavigation<NativeStackNavigationProp<Screens>>()
  const files = useContext(ChatFiles)
  if (fileKind(path) === 'image') return <Picture path={path} />
  const canOpen = files !== null && !files.isDemo && /\.\w+$/.test(path)
  return (
    <Pressable
      disabled={!canOpen}
      onPress={() => files && navigation.navigate('File', { path, gatewayId: files.gatewayId, profile: files.profile, sessionId: files.sessionId })}
      accessibilityRole={canOpen ? 'button' : 'text'}
      style={({ pressed }) => [styles.file, { borderColor: theme.border, backgroundColor: theme.floating, opacity: pressed ? 0.7 : 1 }]}
    >
      <Text style={{ color: canOpen ? theme.accent : theme.ink, fontSize: 15 }} numberOfLines={1}>
        {path.split('/').at(-1)}
      </Text>
    </Pressable>
  )
}

/** Every colour, since the view's own are for a light page (`test/markdown.test.ts`). */
export function markdownStyle(theme: Theme): MarkdownStyle {
  const text = { fontSize: 17, lineHeight: 23, color: theme.ink, marginTop: 0, marginBottom: 8 }
  const heading = { ...text, fontWeight: '600' }
  return {
    paragraph: text,
    h1: { ...heading, fontSize: 22, lineHeight: 28 },
    h2: { ...heading, fontSize: 20, lineHeight: 26 },
    h3: heading,
    h4: heading,
    h5: heading,
    h6: { ...heading, color: theme.secondary },
    list: { ...text, bulletColor: theme.secondary, markerColor: theme.secondary },
    blockquote: { ...text, color: theme.secondary, borderColor: theme.border, backgroundColor: 'transparent' },
    link: { color: theme.accent, underline: false },
    code: { fontSize: 15, color: theme.ink, backgroundColor: theme.codeFill, borderColor: theme.border },
    codeBlock: { fontSize: 14, lineHeight: 20, color: theme.ink, backgroundColor: theme.codeFill, borderColor: theme.border, borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 8, syntaxColors: codeColors(theme) },
    table: { fontSize: 15, color: theme.ink, borderColor: theme.border, headerBackgroundColor: theme.codeFill, headerTextColor: theme.ink, rowEvenBackgroundColor: 'transparent', rowOddBackgroundColor: 'transparent', borderRadius: 12, marginBottom: 8 },
    taskList: { checkedColor: theme.accent, borderColor: theme.secondary, checkmarkColor: '#ffffff', checkedTextColor: theme.secondary },
    math: { color: theme.ink, backgroundColor: 'transparent', marginBottom: 8 },
    inlineMath: { color: theme.ink },
    strikethrough: { color: theme.secondary },
    underline: { color: theme.ink },
    highlight: { color: theme.needsYouInk, backgroundColor: theme.needsYouFill },
    spoiler: { color: theme.secondary },
    thematicBreak: { color: theme.border, marginTop: 12, marginBottom: 16 }
  }
}

/** The web's colours for code (`.thread-code` in thread.css). */
function codeColors(theme: Theme): NonNullable<MarkdownStyle['codeBlock']>['syntaxColors'] {
  const { accent, online, secondary, needsYouInk, ink } = theme
  return { keyword: accent, tag: accent, attribute: accent, string: online, number: needsYouInk, constant: needsYouInk, type: needsYouInk, comment: secondary, punctuation: secondary, operator: secondary, function: ink, property: ink, variable: ink, embedded: ink }
}

const styles = StyleSheet.create({
  date: { textAlign: 'center', fontSize: 12, fontWeight: '500', paddingTop: 10, paddingBottom: 12 },
  note: { fontSize: 14, textAlign: 'center', paddingVertical: 4 },
  working: { textAlign: 'left', paddingTop: 12 },
  yours: { alignItems: 'flex-end', gap: 6, paddingLeft: 56 },
  unsent: { paddingTop: 10, gap: 4 },
  bubble: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9, gap: 6 },
  quote: { borderLeftWidth: 2, paddingLeft: 8 },
  text: { fontSize: 17, lineHeight: 23 },
  reply: { alignSelf: 'flex-start', maxWidth: '100%', borderTopRightRadius: 18, borderBottomRightRadius: 18, paddingHorizontal: 14, paddingVertical: 9, gap: 8 },
  file: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, maxWidth: 260 },
  titled: { gap: 6 },
  output: { fontFamily: 'Menlo', fontSize: 12, lineHeight: 17, borderWidth: 1, borderRadius: 12, padding: 12, overflow: 'hidden' }
})
