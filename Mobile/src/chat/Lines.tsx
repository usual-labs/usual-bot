/**
 * What isn't a message to you, one quiet line each: work done, background jobs, Bots writing to each
 * other, a plugin's card. A tap opens the rest under it. The words are the web's.
 */
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useChatPreferences } from '@/features/settings/chatPreferences'
import { activityLine, current, duration, symbol as stepsIcon, verb } from '@/features/thread/activitySummary'
import { answersTitle, answerTitle, askTitle, helpersLine, helperState, helperStep, helperTitle, peekOf, processTitle } from '@/features/thread/lineWords'
import { useReplyElapsed } from '@/features/thread/replyElapsed'
import { isToolActivity, type WorkingWords } from '@/features/thread/transcriptRows'
import { type AnsweredApproval, answeredSummary, answerWords, subjectLabel } from '@/model/chat/answeredApproval'
import { type BotAnswer, type BotAsk, botDisplayName, botNamed, type BotExchange, exchangeSteps, exchangeSummary } from '@/model/chat/botTalk'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Helper, Todo } from '@/model/chat/liveActivity'
import { pluginName } from '@/model/chat/pluginCard'
import { type ReplyTime, replyTimeLine, spokenReplyTimeLine, stepTime } from '@/model/chat/replyTime'
import { type HelperTask, parseHelperReport, parseProcessReport, type ProcessReport } from '@/model/chat/resultReports'
import type { HelperOutput } from '@/model/chat/threadHelpers'
import type { Content, ToolStep, TranscriptItem } from '@/model/chat/transcriptItem'
import type { Contact } from '@/model/contact'
import { useModel } from '@/model/observable'
import { callClock, spokenClock } from '@/model/voice/callClock'
import { BotAvatar } from '../kit/Avatar'
import { type Icon, symbolOf } from '../kit/symbols'
import { openChat } from '../navigation'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { useHold } from './hold'
import { Words } from './Words'

/** The gateway's Bots, to name the ones a message went to or came from. */
export const Bots = createContext<Contact[]>([])
/** The messages to other Bots in this chat still waiting for an answer. */
export const WaitingAsks = createContext<ReadonlySet<string>>(new Set())

/**
 * One line that opens onto what's behind it, hung off a thin rail. `isOpen` is for a line that's
 * open by itself while what it says goes on; it folds after, unless you opened it.
 */
export function Fold({ symbol, danger = false, isOpen = false, label, spoken, children }: { symbol?: string; danger?: boolean; isOpen?: boolean; label: ReactNode; spoken?: string; /** None: there's nothing behind it. */ children?: ReactNode }) {
  const theme = useTheme()
  const hold = useHold()
  const [chosen, setChosen] = useState<boolean | null>(null)
  const opens = children !== undefined && children !== null && children !== false
  const open = opens && (chosen ?? isOpen)
  return (
    <View style={styles.fold}>
      <Pressable {...hold} onPress={() => setChosen(!open)} disabled={!opens} hitSlop={4} accessibilityRole={opens ? 'button' : 'text'} accessibilityLabel={spoken} accessibilityState={opens ? { expanded: open } : undefined} style={styles.line}>
        {symbol !== undefined && <Symbol name={symbol} size={15} color={danger ? theme.danger : theme.secondary} />}
        {typeof label === 'string' ? (
          <Text style={[styles.label, { color: theme.secondary }]} numberOfLines={open ? undefined : 2}>
            {label}
          </Text>
        ) : (
          label
        )}
        {opens && <Symbol name={open ? 'chevron.down' : 'chevron.right'} size={11} color={theme.secondary} />}
      </Pressable>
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
export function Line({ content, working = null }: { content: Exclude<Content, { kind: Bubbles }>; working?: WorkingWords | null }) {
  const theme = useTheme()
  const bots = useContext(Bots)
  const waiting = useContext(WaitingAsks)
  const { advancedView } = useChatPreferences()
  const name = (handle: string) => botDisplayName(bots, handle)
  switch (content.kind) {
    case 'activity':
      return <Activity steps={content.steps} working={working} />
    case 'progress':
      return <Progress todos={content.todos} helpers={content.helpers} thread={null} />
    case 'notice':
      return <Text style={[styles.notice, { color: theme.secondary }]}>{content.text}</Text>
    case 'viewNotice':
      return <Text style={[styles.notice, { color: theme.secondary }]}>{advancedView ? content.advanced : content.simple}</Text>
    case 'voiceCall':
      return (
        <View style={styles.call} accessible accessibilityLabel={`Voice call, ${spokenClock(content.seconds)}`}>
          <Symbol name="phone.fill" size={11} color={theme.secondary} />
          <Text style={{ color: theme.secondary, fontSize: 13, fontVariant: ['tabular-nums'] }}>Voice call · {callClock(content.seconds)}</Text>
        </View>
      )
    case 'result': {
      const process = parseProcessReport(content.detail)
      if (process) return <Process report={process} />
      const helpers = parseHelperReport(content.detail)
      if (helpers) {
        const failed = helpers.tasks.some((task) => !task.succeeded)
        const [only] = helpers.tasks.length === 1 ? helpers.tasks : []
        return (
          <Fold symbol={failed ? 'xmark.circle' : 'arrow.triangle.branch'} danger={failed} label={helperTitle(helpers)}>
            {only ? (
              <>
                {only.goal ? <Caption>{only.goal}</Caption> : null}
                <Report text={only.text} />
              </>
            ) : (
              helpers.tasks.map((task, index) => <Task key={index} task={task} />)
            )}
          </Fold>
        )
      }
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
    case 'approvals':
      return <Approvals answers={content.answers} />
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
  const { advancedView } = useChatPreferences()
  const [first, ...others] = items
  // The exchange's own places are among the whole chat's messages; here they're from its start.
  const steps = exchangeSteps({ ...exchange, start: 0, end: items.length }, items)
  const title = exchangeSummary(exchange, isRunning) + (!isRunning && steps > 0 && advancedView ? ` · ${steps === 1 ? '1 step' : `${steps} steps`}` : '')
  return (
    <Fold key={String(isFound)} isOpen={isFound} symbol={isRunning ? undefined : exchange.isNote ? 'bubble.left' : 'bubble.left.and.bubble.right'} label={isRunning ? <Working words={{ text: title }} contact={contact} /> : title} spoken={title}>
      {first?.content.kind === 'botMessage' && first.content.text !== '' && (
        <>
          <Caption>{`${exchange.from} wrote`}</Caption>
          <Report text={first.content.text} />
        </>
      )}
      {others.filter((item) => advancedView || !isToolActivity(item)).map((item) => (
        <Inside key={item.id} content={item.content} />
      ))}
    </Fold>
  )
}

/** While it runs, only the newest steps. */
const newest = 3

function Activity({ steps, working }: { steps: readonly ToolStep[]; working: WorkingWords | null }) {
  const contact = useContext(TheBot)
  const running = current(steps)
  const now = running ? { text: running, since: working?.since } : working
  const shown = now ? steps.slice(-newest) : steps
  const name = contact?.name ?? 'It'
  return (
    <Fold symbol={now ? undefined : symbolOf(stepsIcon(steps) as unknown as Icon)} danger={steps.some((step) => step.state === 'failed')} isOpen={now !== null} label={now ? <Working words={now} contact={contact} /> : activityLine(steps, name)} spoken={now ? `${name}: ${'spoken' in now && now.spoken ? now.spoken : now.text}` : undefined}>
      {shown.length < steps.length && <Caption>{`${steps.length - shown.length} earlier steps`}</Caption>}
      {shown.map((step) => (
        <Step key={step.id} what={verb(step.name)} subject={step.context || step.name} detail={step.summary ?? (step.duration === undefined ? null : duration(step.duration))} state={step.state} />
      ))}
    </Fold>
  )
}

/** The Bot a chat is with; none in a room. */
export const TheBot = createContext<Contact | null>(null)

function Step({ what, subject, detail, state }: { what: string; subject: string; detail: string | null; state: ToolStep['state'] }) {
  const theme = useTheme()
  return (
    <View style={styles.step}>
      <Text style={[styles.code, styles.what, { color: theme.secondary }]} numberOfLines={1}>
        {what}
      </Text>
      <Text style={[styles.code, styles.subject, { color: theme.ink }]} numberOfLines={2}>
        {subject}
      </Text>
      {state === 'running' ? (
        <ActivityIndicator size="small" />
      ) : state === 'failed' ? (
        <Text style={[styles.code, { color: theme.danger }]}>failed</Text>
      ) : (
        detail && (
          <Text style={[styles.code, styles.after, { color: theme.secondary }]} numberOfLines={1}>
            {detail}
          </Text>
        )
      )}
    </View>
  )
}

/** Advanced: how long a reply took, and each step of it. */
export function Took({ time }: { time: ReplyTime }) {
  return (
    <Fold symbol="clock" label={replyTimeLine(time)} spoken={spokenReplyTimeLine(time)}>
      {time.steps.length > 0 && time.steps.map((step) => <Step key={step.id} what={step.tool ? verb(step.tool.name) : 'think'} subject={step.tool ? step.tool.context || step.tool.name : 'Thinking'} detail={stepTime(step)} state={step.failed ? 'failed' : 'done'} />)}
    </Fold>
  )
}

const processSymbols: Record<ProcessReport['outcome'], string> = { finished: 'checkmark.circle', failed: 'xmark.circle', stopped: 'stop.circle', matched: 'eye', running: 'terminal' }

function Process({ report }: { report: ProcessReport }) {
  return (
    <Fold symbol={processSymbols[report.outcome]} danger={report.outcome === 'failed'} label={processTitle(report)}>
      <Caption>Command</Caption>
      <Report text={report.command} isCode />
      <Caption>{report.output === '' ? 'No output' : report.outcome === 'matched' ? 'Matched' : 'Output'}</Caption>
      {report.output !== '' && <Report text={report.output} isCode />}
    </Fold>
  )
}

function Task({ task }: { task: HelperTask }) {
  const calls = task.calls === null ? null : task.calls === 1 ? '1 call' : `${task.calls} calls`
  const took = task.seconds !== null && task.seconds >= 1 ? duration(task.seconds) : null
  return (
    <Fold symbol={task.succeeded ? 'checkmark.circle' : 'xmark.circle'} danger={!task.succeeded} label={[task.goal || 'Helper', calls, took].filter(Boolean).join(' · ')}>
      <Report text={task.text} />
    </Fold>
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

/** The approvals you answered in a turn: the cards go, this keeps what you decided. */
function Approvals({ answers }: { answers: readonly AnsweredApproval[] }) {
  const theme = useTheme()
  return (
    <Fold symbol={answers.every((answer) => answer.choice === 'deny') ? 'xmark.shield' : 'checkmark.shield'} label={answeredSummary(answers)}>
      {answers.map((answer, index) => (
        <View key={index} style={styles.report}>
          <Text style={{ fontSize: 14, color: answer.choice === 'deny' ? theme.danger : theme.secondary }}>{[answerWords(answer), answer.asker, subjectLabel(answer)].filter(Boolean).join(' · ')}</Text>
          <Text style={[styles.code, { color: theme.ink }]} numberOfLines={3}>
            {answer.command}
          </Text>
        </View>
      ))}
    </Fold>
  )
}

// MARK: To-dos and helpers

/** The running turn's, or those a finished turn kept in its place. `thread`: whose helpers can be told something, or stopped. */
export function Progress({ todos, helpers, thread }: { todos: readonly Todo[]; helpers: readonly Helper[]; thread: ChatThread | null }) {
  const theme = useTheme()
  const active = todos.find((todo) => todo.status === 'active')
  const failed = helpers.some((helper) => helper.status === 'failed')
  return (
    <>
      {todos.length > 0 && (
        <Fold symbol="checklist" label={`${todos.filter((todo) => todo.status === 'done').length} of ${todos.length} done${active ? ` · ${active.text}` : ''}`}>
          {todos.map((todo) => (
            <View key={todo.id} style={styles.line} accessible accessibilityLabel={`${todo.status === 'done' ? 'Done' : todo.status === 'active' ? 'In progress' : 'To do'}: ${todo.text}`}>
              <Symbol name={todo.status === 'done' ? 'checkmark.circle' : todo.status === 'active' ? 'circle.dashed' : 'circle'} size={15} color={todo.status === 'done' ? theme.secondary : theme.ink} />
              <Text style={[styles.label, { color: todo.status === 'done' ? theme.secondary : theme.ink }]}>{todo.text}</Text>
            </View>
          ))}
        </Fold>
      )}
      {helpers.length > 0 && (
        <Fold symbol={failed ? 'xmark.circle' : 'arrow.triangle.branch'} danger={failed} label={helpersLine(helpers)}>
          {helpers.map((helper) => (
            <HelperRow key={helper.id} helper={helper} thread={thread} />
          ))}
        </Fold>
      )}
    </>
  )
}

function useSecondsSince(since: number | undefined): number | null {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (since === undefined) return
    const timer = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(timer)
  }, [since])
  return since === undefined ? null : Math.max(0, (now - since) / 1_000)
}

function HelperRow({ helper, thread }: { helper: Helper; thread: ChatThread | null }) {
  const theme = useTheme()
  const isRunning = helper.status === 'running'
  const seconds = useSecondsSince(isRunning ? helper.startedAt : undefined)
  const took = isRunning ? seconds : (helper.seconds ?? 0) >= 1 ? helper.seconds! : null
  const says = isRunning ? (helperStep(helper) ?? 'Getting started') : helperState[helper.status]
  const label = (
    <View style={styles.words}>
      <Text style={{ color: theme.ink, fontSize: 14, lineHeight: 19 }} numberOfLines={2}>
        {helper.goal}
      </Text>
      <Text style={{ color: theme.secondary, fontSize: 13, fontVariant: ['tabular-nums'] }} numberOfLines={1}>
        {[says, took === null ? null : duration(took), isRunning ? helper.model : null].filter(Boolean).join(' · ')}
      </Text>
    </View>
  )
  const symbol = isRunning ? 'circle.dashed' : helper.status === 'done' ? 'checkmark.circle' : helper.status === 'stopped' ? 'stop.circle' : 'xmark.circle'
  // A gateway that can't stop or show a helper has nothing to open.
  const opens = isRunning && thread !== null && thread.controlsHelpers && helper.subagentId !== undefined
  return (
    <Fold symbol={symbol} danger={helper.status === 'failed'} label={label} spoken={isRunning ? `Helper working: ${helper.goal}` : `${helper.goal}, ${says}`}>
      {opens && <HelperDetails helper={helper} thread={thread} />}
    </Fold>
  )
}

/** What a running helper wrote lately, a message to it, and Stop. */
function HelperDetails({ helper, thread }: { helper: Helper; thread: ChatThread }) {
  const theme = useTheme()
  useModel(thread)
  const [output, setOutput] = useState<HelperOutput | null>(null)
  const [hasRead, setHasRead] = useState(false)
  const [words, setWords] = useState('')
  const readOnce = useRef(false)
  useEffect(() => {
    let left = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async () => {
      const latest = await thread.helperOutput(helper.id)
      if (left) return
      if (latest !== null || !readOnce.current) setOutput(latest)
      readOnce.current = true
      setHasRead(true)
      timer = setTimeout(() => void read(), 4_000)
    }
    void read()
    return () => {
      left = true
      clearTimeout(timer)
    }
  }, [thread, helper.id])
  const isBusy = thread.busyHelpers.has(helper.id)
  const takesWords = helper.acceptsSteer !== false && !isBusy
  const tell = () => {
    if (words.trim() === '') return
    thread.steerHelper(helper.id, words)
    setWords('')
  }
  return (
    <>
      {helper.steer ? <Caption>{`You told it: ${helper.steer}`}</Caption> : null}
      {output ? (
        <>
          {output.isCut && <Caption>Earlier output isn’t shown.</Caption>}
          <Report text={output.text} isCode />
        </>
      ) : hasRead ? (
        <Caption>Nothing written yet</Caption>
      ) : (
        <ActivityIndicator style={styles.start} />
      )}
      {thread.canControl(helper) ? (
        <View style={styles.tell}>
          <TextInput
            value={words}
            onChangeText={setWords}
            onSubmitEditing={tell}
            editable={takesWords}
            returnKeyType="send"
            placeholder={helper.acceptsSteer === false ? 'It can’t take a message right now' : 'Tell this helper something'}
            placeholderTextColor={theme.secondary}
            accessibilityHint="It reads this once its current step is done."
            style={[styles.field, { color: theme.ink, borderColor: theme.border }]}
          />
          {isBusy ? (
            <ActivityIndicator />
          ) : (
            <Pressable onPress={() => thread.stopHelper(helper.id)} accessibilityRole="button" accessibilityLabel={`Stop ${helper.goal}`} accessibilityHint="Stops this helper. The others and the reply go on." hitSlop={10}>
              <Text style={{ color: theme.danger, fontSize: 15, fontWeight: '600' }}>Stop</Text>
            </Pressable>
          )}
        </View>
      ) : (
        <Caption>Reconnect to your gateway to stop or steer it.</Caption>
      )}
    </>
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
  after: { maxWidth: '40%' },
  words: { flexShrink: 1, gap: 1 },
  tell: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  field: { flex: 1, minHeight: 40, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, fontSize: 15 },
  start: { alignSelf: 'flex-start' }
})
