/** One line of a chat or a room, whatever it is. */
import { memo, type ReactNode, useContext, useMemo, useSyncExternalStore } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { sendingFilesWords } from '@/features/rooms/roomFileWords'
import type { ChatStatus } from '@/model/chat/chatStatus'
import { fromRoutine } from '@/model/chat/gatewayTurn'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { QueuedMessage } from '@/model/chat/queuedMessage'
import { splitNoteBeside } from '@/model/chat/voiceNote'
import { canChangeUnsent } from '@/model/chat/threadOutbox'
import type { BotMachine } from '@/model/screen/setUpAsk'
import { useLabs } from '@/model/settings/labs'
import { Tally } from '@/model/watch/watch'
import { ArtifactCards, NamedCards, RunLines } from '../artifacts/ArtifactCard'
import { PlainButton } from '../Controls'
import { Files } from '../files/source'
import { BotAvatar } from '../kit/Avatar'
import { Menu, type MenuEntry } from '../kit/Menu'
import { icon } from '../kit/symbols'
import { RoomFiles } from '../rooms/RoomFiles'
import { Symbol } from '../Symbol'
import { inkOf, useTheme } from '../theme'
import { IsMember, useSideRoom } from './Bubble'
import { Said, Titled, wordsOf, Yours } from './Bubbles'
import { EndNotes } from './EndNotes'
import { GoingRow } from './GoingRow'
import { LiveScreen } from './LiveScreen'
import { Code, Exchange, Fold, Line, Report, Took, Working } from './Lines'
import { usePlace } from './place'
import { NotSaidYet, QueuedBubbles } from './Queued'
import { Reply } from './Reply'
import { type Author, type ChatRow, type ItemRow, sameRow } from './rows'
import { StatusRow } from './Status'
import { XPosts } from './XPosts'

/** Rows drawn, by kind: while a reply is written none should be. */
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
            {row.item.content.kind !== 'assistant' && <ArtifactCards cards={row.cards} date={row.item.date} />}
            {row.time && <Took time={row.time} afterWork={row.afterWork} />}
            <RunLines lines={row.runs} />
          </Dated>
        )
      case 'exchange':
        return (
          <Dated row={row}>
            <TalkRow row={row} />
            <ArtifactCards cards={row.cards} date={row.items[0]?.date ?? null} />
            <RunLines lines={row.runs} />
          </Dated>
        )
      case 'new':
        return (
          <Dated row={row}>
            <NewLine />
          </Dated>
        )
      case 'making':
        return (
          <View style={styles.row}>
            <ArtifactCards cards={row.cards} date={null} />
          </View>
        )
      case 'unsent':
        return <Unsent {...row} />
      case 'failure':
        return <Dated row={row}>{special(row)}</Dated>
      case 'cards':
        return special(row)
      case 'going':
        return <GoingRow going={row.going} />
      case 'status':
        return <TheStatus status={row.status} />
      case 'screen':
        return <TheScreen machine={row.machine} />
      case 'notes':
        return <EndNotes />
      case 'queue':
        return <QueuedBubbles />
      case 'sending': {
        const files = row.message.files ?? []
        const { text } = splitNoteBeside(row.message.text, files)
        return (
          <View style={[styles.row, styles.sending]} accessible accessibilityLabel={files.length > 0 ? `${sendingFilesWords(files)} ${row.message.text}` : `Sending: ${row.message.text}`}>
            {text !== '' && <Yours text={text} />}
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

function TheStatus({ status }: { status: ChatStatus }) {
  const { gateway, contact, thread } = usePlace()
  return thread && <StatusRow gateway={gateway} contact={contact} thread={thread} status={status} />
}

function TheScreen({ machine }: { machine: BotMachine }) {
  const { gateway, contact, thread } = usePlace()
  return thread && <LiveScreen gateway={gateway} contact={contact} thread={thread} machine={machine} />
}

/** The date a stretch of messages starts with. */
function Dated({ row, joins = false, children }: { row: { date: string | undefined }; joins?: boolean; children: ReactNode }) {
  const theme = useTheme()
  return (
    <View style={[styles.row, joins && styles.joined]}>
      {row.date !== undefined && <Text style={[styles.date, { color: theme.secondary }]}>{row.date}</Text>}
      {children}
    </View>
  )
}

/** Over the first message you hadn't read. */
function NewLine() {
  const theme = useTheme()
  return (
    <View style={styles.new} accessible accessibilityRole="header" accessibilityLabel="New messages">
      <View style={[styles.rule, { backgroundColor: theme.newLine }]} />
      <Text style={{ color: theme.newLine, fontSize: 12, fontWeight: '700' }}>NEW</Text>
      <View style={[styles.rule, { backgroundColor: theme.newLine }]} />
    </View>
  )
}

function Item({ row }: { row: ItemRow }) {
  const { actions } = usePlace()
  const { item } = row
  const { content } = item
  switch (content.kind) {
    case 'user': {
      const { text, transcript } = splitNoteBeside(content.text, row.files.map(({ name }) => name))
      return (
        <Said item={item} text={wordsOf(content.text)} author="You" isMine>
          <Yours
            text={text}
            item={item}
            joinsAbove={row.joinsAbove}
            joinsBelow={row.joinsBelow}
            files={row.files.length > 0 && <RoomFiles files={row.files} transcript={transcript} />}
          />
        </Said>
      )
    }
    case 'assistant':
      return (
        <Said item={item} text={content.text} author={actions.agentName} reads>
          <BotSide>
            <Reply text={content.text} item={item.id} said={item.date} spoken={row.spoken} shades joinsAbove={row.joinsAbove} joinsBelow={row.joinsBelow} />
            <XPosts text={content.text} />
            <NamedCards text={content.text} date={item.date} />
            <ArtifactCards cards={row.cards} date={item.date} />
          </BotSide>
        </Said>
      )
    case 'member':
      return <Member row={row} text={content.text} id={content.id} />
    case 'routine':
      return <Routine name={content.name} output={content.output} />
    case 'background':
      return (
        <Said item={item} text={content.result} author={actions.agentName} reads>
          <Titled title={<Heading symbol="arrow.triangle.branch" text={`Background task: ${content.task}`} />}>
            <Reply text={content.result} item={item.id} />
          </Titled>
          <NamedCards text={content.result} date={item.date} />
        </Said>
      )
    case 'output':
      return (
        <Said item={item} text={content.text} author={actions.agentName} isMarkdown={false}>
          <Code text={content.text} />
        </Said>
      )
    default:
      return <Line content={content} />
  }
}

/** A Bot's message and what comes with it. */
function BotSide({ children }: { children: ReactNode }) {
  return <View style={[styles.reply, { paddingRight: useSideRoom() }]}>{children}</View>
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

/** A routine's result: one line with the routine's name, which opens to what it said. */
function Routine({ name, output }: { name: string; output: string }) {
  return (
    <Fold symbol="clock" label={fromRoutine(name)}>
      {output.trim() !== '' && <Report text={output} />}
    </Fold>
  )
}

/** The colour a room gives someone's name: their picture's. */
export function useMemberInk(author: Pick<Author, 'color'> | null): string {
  const theme = useTheme()
  return author ? inkOf(author.color, theme) : theme.secondary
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
        <PlainButton onPress={() => finder.go(answers.itemId)} accessibilityRole="button" accessibilityLabel={`Answering ${answers.author}: ${answers.text}`} accessibilityHint="Shows that message" style={styles.answers} hitSlop={6}>
          <View style={[styles.mark, { backgroundColor: answered }]} />
          <Symbol name="arrowshape.turn.up.left" size={12} color={theme.secondary} />
          <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: 13, color: theme.secondary }}>
            <Text style={{ color: answers.color ? answered : theme.ink, fontWeight: '600' }}>{answers.author}</Text>
            {`  ${answers.text}`}
          </Text>
        </PlainButton>
      )}
      <Said item={item} text={text} author={name} reads>
        <View style={styles.member}>
          {author && <BotAvatar contact={author.contact} size={30} showsStatus={false} />}
          <BotSide>
            <Text style={{ color: ink, fontSize: 14, fontWeight: '600' }}>{name}</Text>
            {text !== '' && (
              <IsMember.Provider value>
                <Reply text={text} item={item.id} author={id} said={item.date} shades />
              </IsMember.Provider>
            )}
            {row.files.length > 0 && <RoomFiles files={row.files} />}
            <XPosts text={text} />
            <NamedCards text={text} date={item.date} author={id} />
          </BotSide>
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

/** Yours, still on this phone: what holds it up, and what to do about it. */
function Unsent({ message, failed, words }: { message: QueuedMessage; failed: boolean; words: string }) {
  const theme = useTheme()
  const { thread } = usePlace()
  const { clearBox } = useLabs()
  if (!thread) return null
  const entries = unsentMenu(thread, message, failed)
  return (
    <View style={[styles.row, styles.unsent]}>
      {clearBox && !failed ? (
        // As the queue is, which is in the chat too then.
        <NotSaidYet>
          <Text style={{ color: theme.ink, fontSize: 16, lineHeight: 22 }}>{message.text}</Text>
        </NotSaidYet>
      ) : (
        <View style={{ opacity: failed ? 1 : 0.6 }}>
          <Yours text={message.text} />
        </View>
      )}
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
  sending: { opacity: 0.6 },
  under: { alignSelf: 'flex-end', fontSize: 13 },
  unsent: { gap: 4 },
  state: { alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 40, minHeight: 28 }
})
