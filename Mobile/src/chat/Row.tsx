/** One line of a chat or a room, whatever it is. */
import { memo, type ReactNode, useContext, useMemo, useSyncExternalStore } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { sendingFilesWords } from '@/features/rooms/roomFileWords'
import { fromRoutine } from '@/model/chat/gatewayTurn'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { QueuedMessage } from '@/model/chat/queuedMessage'
import { canChangeUnsent } from '@/model/chat/threadOutbox'
import { Tally } from '@/model/watch/watch'
import { Files } from '../files/source'
import { BotAvatar } from '../kit/Avatar'
import { Menu, type MenuEntry } from '../kit/Menu'
import { icon } from '../kit/symbols'
import { RoomFiles } from '../rooms/RoomFiles'
import { Symbol } from '../Symbol'
import { darkTheme, useTheme } from '../theme'
import { Body } from './Body'
import { Bubble, Said, Titled, wordsOf, Yours } from './Bubbles'
import { Code, Exchange, Fold, Line, Progress, Report, TheBot, Took, Working } from './Lines'
import { usePlace } from './place'
import { type Author, type ChatRow, type ItemRow, sameRow } from './rows'
import { TrackedLinks } from './TrackedLinks'
import { XPosts } from './XPosts'

/** Rows drawn, by kind: while a reply is written only the live one should be. */
const drawn = new Tally('rows.drawn')

/** `cards` and `failure` are drawn by whose chat it is. */
export const Row = memo(
  function Row({ row, special }: { row: ChatRow; special: (row: Extract<ChatRow, { kind: 'cards' | 'failure' }>) => ReactNode }) {
    drawn.add(row.kind === 'item' ? row.item.content.kind : row.kind)
    switch (row.kind) {
      case 'item':
        return (
          <Dated row={row} joins={row.joinsAbove}>
            <Item row={row} />
            {row.time && <Took time={row.time} />}
          </Dated>
        )
      case 'exchange':
        return (
          <Dated row={row}>
            <TalkRow row={row} />
          </Dated>
        )
      case 'live':
        return <Live row={row} />
      case 'unsent':
        return <Unsent {...row} />
      case 'failure':
        return <Dated row={{ date: row.date, isNew: false }}>{special(row)}</Dated>
      case 'cards':
        return special(row)
      case 'sending': {
        const files = row.message.files ?? []
        return (
          <View style={[styles.row, styles.sending]} accessible accessibilityLabel={files.length > 0 ? `${sendingFilesWords(files)} ${row.message.text}` : `Sending: ${row.message.text}`}>
            {row.message.text !== '' && <Yours text={row.message.text} />}
            {files.length > 0 && <Under>{sendingFilesWords(files)}</Under>}
          </View>
        )
      }
      case 'replying':
        return (
          <View style={styles.row}>
            <Working words={row.words} contact={row.author?.contact ?? null} />
          </View>
        )
    }
  },
  (before, after) => before.special === after.special && sameRow(before.row, after.row)
)

/** The date a stretch of messages starts with, and the line over the first you hadn't read. */
function Dated({ row, joins = false, children }: { row: { date: string | undefined; isNew: boolean }; joins?: boolean; children: ReactNode }) {
  const theme = useTheme()
  return (
    <View style={[styles.row, joins && styles.joined]}>
      {row.date !== undefined && <Text style={[styles.date, { color: theme.secondary }]}>{row.date}</Text>}
      {row.isNew && (
        <View style={styles.new} accessible accessibilityRole="header" accessibilityLabel="New messages">
          <View style={[styles.rule, { backgroundColor: theme.newLine }]} />
          <Text style={{ color: theme.newLine, fontSize: 12, fontWeight: '700' }}>NEW</Text>
          <View style={[styles.rule, { backgroundColor: theme.newLine }]} />
        </View>
      )}
      {children}
    </View>
  )
}

function Item({ row }: { row: ItemRow }) {
  const { actions } = usePlace()
  const { item } = row
  const { content } = item
  switch (content.kind) {
    case 'user':
      return (
        <Said item={item} text={wordsOf(content.text)} author="You" isMine>
          <Yours text={content.text} item={item} files={row.files.length > 0 && <RoomFiles files={row.files} />} />
        </Said>
      )
    case 'assistant':
      return (
        <Said item={item} text={content.text} author={actions.agentName} reads>
          <View style={styles.reply}>
            <Bubble joinsAbove={row.joinsAbove} joinsBelow={row.joinsBelow}>
              <Body text={content.text} item={item.id} said={item.date} spoken={row.spoken} />
            </Bubble>
            <TrackedLinks text={content.text} />
            <XPosts text={content.text} />
          </View>
        </Said>
      )
    case 'member':
      return <Member row={row} text={content.text} id={content.id} />
    case 'routine':
      return <Routine row={row} name={content.name} output={content.output} />
    case 'background':
      return (
        <Said item={item} text={content.result} author={actions.agentName} reads>
          <Titled title={<Heading symbol="arrow.triangle.branch" text={`Background task: ${content.task}`} />}>
            <Bubble>
              <Body text={content.result} item={item.id} />
            </Bubble>
          </Titled>
        </Said>
      )
    case 'output':
      return (
        <Said item={item} text={content.text} author={actions.agentName} isMarkdown={false}>
          <Code text={content.text} />
        </Said>
      )
    default:
      return <Line content={content} working={row.working ?? null} />
  }
}

function Under({ children }: { children: string }) {
  const theme = useTheme()
  return <Text style={[styles.under, { color: theme.secondary }]}>{children}</Text>
}

function Heading({ symbol, text }: { symbol: string; text: string }) {
  const theme = useTheme()
  return (
    <View style={styles.heading}>
      <Symbol name={symbol} size={15} color={theme.secondary} />
      <Text style={{ flexShrink: 1, color: theme.secondary, fontSize: 14, fontWeight: '500' }} numberOfLines={2}>
        {text}
      </Text>
    </View>
  )
}

/** A routine's result: a message of its Bot's with the routine's name over it, or one line if you've folded them (Settings). */
function Routine({ row: { item }, name, output }: { row: ItemRow; name: string; output: string }) {
  const { showsRoutineResults } = useChatPreferences()
  const title = fromRoutine(name)
  if (!showsRoutineResults || output.trim() === '') {
    return (
      <Fold symbol="clock" label={title}>
        {output.trim() !== '' && <Report text={output} />}
      </Fold>
    )
  }
  return (
    <Said item={item} text={output} author={title} reads>
      <Titled title={<Heading symbol="clock" text={title} />}>
        <Bubble>
          <Report text={output} />
        </Bubble>
      </Titled>
    </Said>
  )
}

/** The colour a room gives someone's name: their picture's. */
export function useMemberInk(author: Pick<Author, 'color'> | null): string {
  const theme = useTheme()
  return author ? (theme === darkTheme ? author.color.dark : author.color.light) : theme.secondary
}

/** A room member's message: its picture, its name in its colour, and what it answers when something came between. */
function Member({ row, text, id }: { row: ItemRow; text: string; id: string }) {
  const theme = useTheme()
  const { finder } = usePlace()
  const files = useContext(Files)
  const { item, author, answers } = row
  const ink = useMemberInk(author)
  const answered = useMemberInk(answers?.color ? { color: answers.color } : null)
  const profile = author?.profile ?? null
  // Files it names are in its own workspace.
  const own = useMemo(() => (files ? { ...files, profile } : null), [files, profile])
  const name = author?.name ?? id
  return (
    <Files.Provider value={own}>
      {answers && (
        <Pressable onPress={() => finder.go(answers.itemId)} accessibilityRole="button" accessibilityLabel={`Answering ${answers.author}: ${answers.text}`} accessibilityHint="Shows that message" style={styles.answers} hitSlop={6}>
          <View style={[styles.mark, { backgroundColor: answered }]} />
          <Symbol name="arrowshape.turn.up.left" size={12} color={theme.secondary} />
          <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, color: theme.secondary }}>
            <Text style={{ color: answers.color ? answered : theme.ink, fontWeight: '600' }}>{answers.author}</Text>
            {`  ${answers.text}`}
          </Text>
        </Pressable>
      )}
      <Said item={item} text={text} author={name} reads>
        <View style={styles.member}>
          {author && <BotAvatar contact={author.contact} size={30} showsStatus={false} />}
          <View style={styles.reply}>
            <Text style={{ color: ink, fontSize: 14, fontWeight: '600' }}>{name}</Text>
            {text !== '' && (
              <Bubble>
                <Body text={text} item={item.id} author={id} said={item.date} />
              </Bubble>
            )}
            {row.files.length > 0 && <RoomFiles files={row.files} />}
            <TrackedLinks text={text} />
            <XPosts text={text} />
          </View>
        </View>
      </Said>
    </Files.Provider>
  )
}

function TalkRow({ row }: { row: Extract<ChatRow, { kind: 'exchange' }> }) {
  const { contact, marks } = usePlace()
  const isFound = useSyncExternalStore(marks.subscribe, () => row.items.some((item) => item.id === marks.last))
  return <Exchange exchange={row.exchange} items={row.items} isRunning={row.isRunning} contact={contact} isFound={isFound} />
}

/** What the Bot is writing or doing now. */
function Live({ row: { draft, working, todos, helpers } }: { row: Extract<ChatRow, { kind: 'live' }> }) {
  const { thread } = usePlace()
  const contact = useContext(TheBot)
  return (
    <View style={[styles.row, styles.live]}>
      {(todos.length > 0 || helpers.length > 0) && <Progress todos={todos} helpers={helpers} thread={thread} />}
      {draft !== '' ? (
        <Bubble>
          <Body text={draft} isWriting />
        </Bubble>
      ) : (
        working && <Working words={working} contact={contact} />
      )}
    </View>
  )
}

/** Yours, still on this phone: what holds it up, and what to do about it. */
function Unsent({ message, failed, words }: { message: QueuedMessage; failed: boolean; words: string }) {
  const theme = useTheme()
  const { thread } = usePlace()
  if (!thread) return null
  const entries = unsentMenu(thread, message, failed)
  return (
    <View style={[styles.row, styles.unsent]}>
      <View style={{ opacity: failed ? 1 : 0.6 }}>
        <Yours text={message.text} />
      </View>
      <Menu entries={entries} label={`${words}. ${message.text}`} disabled={entries.length === 0}>
        <View style={styles.state}>
          <Text style={{ flexShrink: 1, fontSize: 13, textAlign: 'right', color: failed ? theme.danger : theme.secondary }}>{words}</Text>
          {entries.length > 0 && <Symbol name="ellipsis.circle" size={16} color={failed ? theme.danger : theme.secondary} />}
        </View>
      </Menu>
    </View>
  )
}

function unsentMenu(thread: ChatThread, message: QueuedMessage, failed: boolean): MenuEntry[] {
  if (!canChangeUnsent(message)) return []
  return [
    ...(failed || thread.canRetryUnsent(message) ? [{ kind: 'item', label: failed ? 'Retry' : 'Send', icon: icon('arrow.up'), onSelect: () => thread.retryUnsent(message) } as const] : []),
    { kind: 'item', label: 'Edit', icon: icon('pencil'), onSelect: () => thread.editUnsent(message) },
    { kind: 'item', label: 'Delete', icon: icon('trash'), destructive: true, onSelect: () => thread.deleteUnsent(message) }
  ]
}

const styles = StyleSheet.create({
  row: { paddingTop: 10, gap: 6 },
  joined: { paddingTop: 2 },
  date: { textAlign: 'center', fontSize: 12, fontWeight: '500', paddingTop: 10, paddingBottom: 6 },
  new: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 4 },
  rule: { flex: 1, height: 1, borderRadius: 1 },
  reply: { flexShrink: 1, gap: 6, alignItems: 'flex-start', maxWidth: '100%' },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  member: { flexDirection: 'row', gap: 8 },
  answers: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 38, marginBottom: 2 },
  mark: { width: 2, height: 16, borderRadius: 1, opacity: 0.7 },
  live: { gap: 8 },
  sending: { opacity: 0.6 },
  under: { alignSelf: 'flex-end', fontSize: 13 },
  unsent: { gap: 4 },
  state: { alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 40, minHeight: 28 }
})
