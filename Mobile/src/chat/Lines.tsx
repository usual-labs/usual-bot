/**
 * What isn't a message to you, one quiet line each: how long a reply took, Bots writing to each
 * other, a plugin's card. A tap opens the rest under it. The words are the web's.
 */
import { createContext, type ReactNode, useContext, useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { stepGroups, verb } from '@/features/thread/activitySummary'
import { answersTitle, answerTitle, askTitle, peekOf } from '@/features/thread/lineWords'
import { useReplyElapsed } from '@/features/thread/replyElapsed'
import { isToolActivity, type WorkingWords } from '@/features/thread/transcriptRows'
import { promptWords } from '@/model/artifacts/words'
import { type BotAnswer, type BotAsk, botDisplayName, botNamed, type BotExchange, exchangeSummary } from '@/model/chat/botTalk'
import { pluginName } from '@/model/chat/pluginCard'
import { type ReplyStep, type ReplyTime, replyTimeLine, spokenReplyTimeLine, stepTime } from '@/model/chat/replyTime'
import { parseProcessReport, plainProcessFailure } from '@/model/chat/resultReports'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'
import type { Contact } from '@/model/contact'
import { callClock, spokenClock } from '@/model/voice/callClock'
import { PlainButton } from '../Controls'
import { BotAvatar } from '../kit/Avatar'
import { openChat } from '../navigation'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { useHold } from './hold'
import { OpeningNotice } from './OpeningNotice'
import { Words } from './Words'

/** The gateway's Bots, to name the ones a message went to or came from. */
export const Bots = createContext<Contact[]>([])
/** The messages to other Bots in this chat still waiting for an answer. */
export const WaitingAsks = createContext<ReadonlySet<string>>(new Set())

/**
 * One line that opens onto what's behind it, hung off a thin rail. `isOpen` is for a line that's
 * open by itself while what it says goes on; it folds after, unless you opened it.
 */
export function Fold({ symbol, danger = false, isOpen = false, label, openLabel = label, spoken, children }: { symbol?: string; danger?: boolean; isOpen?: boolean; label: ReactNode; /** In its place while it's open, for a label that starts what's behind it. */ openLabel?: ReactNode; spoken?: string; /** None: there's nothing behind it. */ children?: ReactNode }) {
  const theme = useTheme()
  const hold = useHold()
  const [chosen, setChosen] = useState<boolean | null>(null)
  const opens = children !== undefined && children !== null && children !== false
  const open = opens && (chosen ?? isOpen)
  const shown = open ? openLabel : label
  return (
    <View style={styles.fold}>
      <PlainButton {...hold} onPress={() => setChosen(!open)} disabled={!opens} hitSlop={4} accessibilityRole={opens ? 'button' : 'text'} accessibilityLabel={spoken} accessibilityState={opens ? { expanded: open } : undefined} style={styles.line}>
        {symbol !== undefined && <Symbol name={symbol} size={15} color={danger ? theme.danger : theme.secondary} />}
        {typeof shown === 'string' ? (
          <Text style={[styles.label, { color: theme.secondary }]} numberOfLines={open ? undefined : 2}>
            {shown}
          </Text>
        ) : (
          shown
        )}
        {opens && <Symbol name={open ? 'chevron.down' : 'chevron.right'} size={11} color={theme.secondary} />}
      </PlainButton>
      {open && <View style={[styles.behind, { borderColor: theme.border }]}>{children}</View>}
    </View>
  )
}

export function Caption({ children }: { children: string }) {
  const theme = useTheme()
  return <Text style={{ color: theme.secondary, fontSize: 14, fontWeight: '500' }}>{children}</Text>
}

/** A report's first lines, with a way to all of them. */
export function Report({ text, isCode = false }: { text: string; isCode?: boolean }) {
  const theme = useTheme()
  const [showsAll, setShowsAll] = useState(false)
  const start = peekOf(text)
  const shown = showsAll ? text : start
  return (
    <View style={styles.report}>
      {isCode ? <Code text={shown} /> : <Words text={shown} />}
      {start !== text && (
        <Text onPress={() => setShowsAll(!showsAll)} accessibilityRole="button" style={{ color: theme.secondary, fontSize: 14, fontWeight: '600', paddingVertical: 4 }}>
          {showsAll ? 'Show Less' : `Show All ${text.split('\n').length} Lines`}
        </Text>
      )}
    </View>
  )
}

/** What a terminal printed: its columns line up, so it scrolls across instead of wrapping. */
export function Code({ text }: { text: string }) {
  const theme = useTheme()
  return (
    <ScrollView horizontal style={[styles.codeBox, { backgroundColor: theme.codeFill, borderColor: theme.border }]} contentContainerStyle={styles.codeInside} showsHorizontalScrollIndicator={false}>
      <Text style={[styles.code, { color: theme.ink }]}>{text}</Text>
    </ScrollView>
  )
}

export function Notice({ text }: { text: string }) {
  const theme = useTheme()
  return <Text style={[styles.notice, { color: theme.secondary }]}>{text}</Text>
}

/** What a Bot is doing, beside its picture with the working dot, and how long it has been at it. */
export function Working({ words, contact }: { words: WorkingWords; contact: Contact | null }) {
  const theme = useTheme()
  const elapsed = useReplyElapsed(words.since ?? null)
  return (
    <View style={styles.working} accessible accessibilityLabel={[words.spoken ?? words.text, elapsed?.spoken].filter(Boolean).join(', ')}>
      {contact && <BotAvatar contact={{ ...contact, activity: 'working' }} size={26} />}
      <Text style={[styles.label, { color: theme.secondary }]} numberOfLines={2}>
        {words.text}
        {elapsed ? ` ${elapsed.text}` : ''}
      </Text>
    </View>
  )
}

// MARK: The kinds of line

/** Everything a transcript holds that isn't a bubble. A kind with no drawing doesn't compile. */
export function Line({ content }: { content: Exclude<Content, { kind: Bubbles }> }) {
  const theme = useTheme()
  const bots = useContext(Bots)
  const waiting = useContext(WaitingAsks)
  const name = (handle: string) => botDisplayName(bots, handle)
  switch (content.kind) {
    // What a Bot did on the way to a reply (`isToolActivity`).
    case 'activity':
    case 'progress':
    case 'approvals':
      return null
    case 'notice':
      return <OpeningNotice content={content} />
    case 'viewNotice':
      return <Notice text={content.simple} />
    case 'voiceCall':
      return (
        <View style={styles.call} accessible accessibilityLabel={`Voice call, ${spokenClock(content.seconds)}`}>
          <Symbol name="phone.fill" size={11} color={theme.secondary} />
          <Text style={{ color: theme.secondary, fontSize: 13, fontVariant: ['tabular-nums'] }}>Voice call · {callClock(content.seconds)}</Text>
        </View>
      )
    case 'result': {
      // Of the notices about a background command, only a failure no reply followed gets here (`unansweredFailures`).
      if (parseProcessReport(content.detail)) return <Notice text={plainProcessFailure} />
      return (
        <Fold symbol="terminal" label={content.title}>
          {content.detail.trim() !== '' && <Report text={content.detail} />}
        </Fold>
      )
    }
    case 'botMessage':
      return (
        <Fold symbol="bubble.left" label={`Message from ${content.from}`}>
          {content.text !== '' && <Report text={content.text} />}
        </Fold>
      )
    case 'pagePrompt':
      return (
        <Fold symbol="hand.tap" label={promptWords.line(content.name, content.text)} openLabel={promptWords.from(content.name)}>
          {/* Plain, not Markdown: a page wrote it, so no link or picture in it shows. */}
          <Text style={{ color: theme.ink, fontSize: 15, lineHeight: 21 }}>{content.text}</Text>
        </Fold>
      )
    case 'botAsk':
      return <Ask ask={content.ask} title={askTitle(content.ask, name, waiting.has(content.ask.id))} />
    case 'botAnswer': {
      if (content.answers.length === 1) return <Answer answer={content.answers[0]!} />
      const failed = content.answers.some((answer) => answer.outcome.kind !== 'answered')
      return (
        <Fold symbol={failed ? 'xmark.circle' : 'arrowshape.turn.up.left'} label={answersTitle(content.answers)}>
          {content.answers.map((answer, index) => (
            <Answer key={index} answer={answer} />
          ))}
        </Fold>
      )
    }
    case 'pluginCard':
      return (
        <View style={[styles.plugin, { backgroundColor: theme.codeFill, borderColor: theme.border }]} accessible accessibilityLabel={`Card from ${pluginName(content.plugin)}: ${content.text}`}>
          <View style={styles.line}>
            <Symbol name="puzzlepiece.extension" size={15} color={theme.secondary} />
            <Text style={[styles.label, { color: theme.secondary }]}>From {pluginName(content.plugin)}</Text>
          </View>
          <Text style={{ color: theme.ink, fontSize: 16, lineHeight: 22 }}>{content.text}</Text>
        </View>
      )
    // Drawn with the message before it.
    case 'artifact':
      return null
    default:
      // A new kind of line has to be drawn here before this compiles.
      return content satisfies never
  }
}
type Bubbles = 'user' | 'assistant' | 'member' | 'routine' | 'background' | 'output'

/** What an exchange holds, without the bubbles: none of it is said to you. */
function Inside({ content }: { content: Content }) {
  switch (content.kind) {
    case 'user':
    case 'assistant':
    case 'member':
      return <Words text={content.text} />
    case 'background':
      return <Words text={content.result} />
    case 'routine':
      return <Report text={content.output} />
    case 'output':
      return <Code text={content.text} />
    default:
      return <Line content={content} />
  }
}

/** Another Bot's message and everything done for it: none of it is to you, so it's one line. */
export function Exchange({ exchange, items, isRunning, contact, isFound }: { exchange: BotExchange; items: readonly TranscriptItem[]; isRunning: boolean; contact: Contact; isFound: boolean }) {
  const [first, ...others] = items
  const title = exchangeSummary(exchange, isRunning)
  return (
    <Fold key={String(isFound)} isOpen={isFound} symbol={isRunning ? undefined : exchange.isNote ? 'bubble.left' : 'bubble.left.and.bubble.right'} label={isRunning ? <Working words={{ text: title }} contact={contact} /> : title} spoken={title}>
      {first?.content.kind === 'botMessage' && first.content.text !== '' && (
        <>
          <Caption>{`${exchange.from} wrote`}</Caption>
          <Report text={first.content.text} />
        </>
      )}
      {others.filter((item) => !isToolActivity(item)).map((item) => (
        <Inside key={item.id} content={item.content} />
      ))}
    </Fold>
  )
}

/** The Bot a chat is with; none in a room. */
export const TheBot = createContext<Contact | null>(null)

/** Under a reply that did some work and took a while: how long, and what started it when no one wrote. Opened, what it did by kind; each kind opens onto its steps. */
export function Took({ time, afterWork }: { time: ReplyTime; afterWork: boolean }) {
  const theme = useTheme()
  return (
    <Fold symbol="clock" label={replyTimeLine(time, afterWork)} spoken={spokenReplyTimeLine(time, afterWork)}>
      {stepGroups(time.steps).map((group) => (
        <Fold
          key={group.id}
          spoken={group.failed > 0 ? `${group.words}, ${group.failed} failed` : group.words}
          label={
            <Text style={[styles.label, { color: theme.secondary }]}>
              {group.words}
              {group.failed > 0 && <Text style={{ color: theme.danger }}> · {group.failed} failed</Text>}
            </Text>
          }
        >
          {group.steps.map((step) => (
            <Step key={step.id} step={step} />
          ))}
        </Fold>
      ))}
    </Fold>
  )
}

function Step({ step }: { step: ReplyStep }) {
  const theme = useTheme()
  const time = stepTime(step)
  if (!step.tool) return null
  return (
    <View style={styles.step}>
      <Text style={[styles.code, styles.what, { color: theme.secondary }]} numberOfLines={1}>
        {verb(step.tool.name)}
      </Text>
      <Text style={[styles.code, styles.subject, { color: theme.ink }]} numberOfLines={2}>
        {step.tool.context || step.tool.name}
      </Text>
      {(step.failed || time) && (
        <Text style={[styles.code, styles.after, { color: step.failed ? theme.danger : theme.secondary }]} numberOfLines={1}>
          {step.failed ? 'failed' : time}
        </Text>
      )}
    </View>
  )
}

function Ask({ ask, title }: { ask: BotAsk; title: string }) {
  return (
    <Fold symbol={ask.state === 'failed' ? 'xmark.circle' : 'paperplane'} danger={ask.state === 'failed'} label={title}>
      {ask.error ? <Caption>{ask.error}</Caption> : null}
      <Report text={ask.message} />
    </Fold>
  )
}

function Answer({ answer }: { answer: BotAnswer }) {
  const theme = useTheme()
  const bots = useContext(Bots)
  const title = answerTitle(answer, botDisplayName(bots, answer.from))
  const { outcome } = answer
  if (outcome.kind === 'answered') {
    return (
      <Fold symbol="arrowshape.turn.up.left" label={title}>
        <Report text={outcome.text} />
      </Fold>
    )
  }
  if (outcome.kind === 'silent') return <Fold symbol="checkmark.circle" label={title} />
  if (outcome.kind === 'lost') {
    const bot = botNamed(bots, answer.from)
    return (
      <View style={styles.report}>
        <Fold symbol="exclamationmark.circle" label={title} />
        {bot && (
          <Text onPress={() => openChat(bot.id, bot.name)} accessibilityRole="button" style={{ color: theme.ink, fontSize: 15, fontWeight: '600', paddingVertical: 6 }}>
            Open {bot.name}’s Chat
          </Text>
        )}
      </View>
    )
  }
  const failed = outcome.kind === 'failed'
  return (
    <Fold symbol={failed ? 'xmark.circle' : 'clock'} danger={failed} label={title}>
      {outcome.reason !== '' && <Caption>{outcome.reason}</Caption>}
    </Fold>
  )
}

const styles = StyleSheet.create({
  call: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 4 },
  fold: { gap: 6 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 26 },
  label: { flexShrink: 1, fontSize: 14, lineHeight: 19 },
  behind: { gap: 8, borderLeftWidth: 1.5, paddingLeft: 14, marginLeft: 7 },
  report: { gap: 4 },
  working: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 32, flexShrink: 1 },
  notice: { fontSize: 14, lineHeight: 19, textAlign: 'center', paddingVertical: 4, paddingHorizontal: 20 },
  plugin: { gap: 6, borderWidth: 1, borderRadius: 14, padding: 12 },
  codeBox: { flexGrow: 0, borderWidth: 1, borderRadius: 12 },
  codeInside: { padding: 12 },
  code: { fontFamily: 'Menlo', fontSize: 12, lineHeight: 17 },
  step: { flexDirection: 'row', gap: 10, alignItems: 'baseline' },
  what: { width: 52 },
  subject: { flex: 1 },
  after: { maxWidth: '40%' }
})
