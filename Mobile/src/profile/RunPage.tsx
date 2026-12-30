/** One past run, read-only: what was said, or what a script printed, which the gateway sends only the start of. */
import { useCallback, useEffect, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { describeError } from '@/gateway/errors'
import { runOutcome, runWhen } from '@/features/routines/routineWords'
import type { Routine } from '@/model/routines/routine'
import type { RoutineList } from '@/model/routines/RoutineList'
import { type RoutineRun, type RunMessage, runStatusWords, runWentWrong } from '@/model/routines/run'
import { useLabs } from '@/model/settings/labs'
import { unloaded } from '../kit/more'
import { Foot, Group, PageScroll } from '../kit/rows'
import { useLetters } from '../chat/size'
import { Text as Markdown } from '../chat/Words'
import { useTheme } from '../theme'

export function RunPage({ list, routine, run, agentName }: { list: RoutineList; routine: Routine; run: RoutineRun; agentName: string }) {
  const theme = useTheme()
  const letters = useLetters()
  const [messages, setMessages] = useState<RunMessage[] | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const load = useCallback(async () => {
    if (run.isScriptOnly) return
    try {
      setMessages(await list.transcript(run))
      setProblem(null)
    } catch (error) {
      setProblem(`Couldn’t open this run: ${describeError(error)}`)
    }
  }, [list, run])
  useEffect(() => {
    void load()
  }, [load])
  const isBad = runWentWrong(run)
  return (
    <PageScroll>
      <View style={styles.top}>
        <Text style={[styles.title, { color: theme.ink }]} accessibilityRole="header">
          {routine.name}
        </Text>
        <Foot tone={isBad ? 'danger' : 'secondary'}>{`${runWhen(run)} · ${runStatusWords(run.status)}`}</Foot>
        {run.reason && (
          <Text selectable style={{ fontSize: letters.size, lineHeight: letters.line, color: isBad ? theme.danger : theme.ink }}>
            {runOutcome(run)}
          </Text>
        )}
      </View>
      {run.isScriptOnly ? (
        <View style={styles.messages}>
          {run.preview && <Bubble role="assistant" text={run.preview} agentName={agentName} />}
          <Foot>A script ran for this one. The gateway sends only the start of what it printed.</Foot>
        </View>
      ) : messages === null ? (
        <Group>{unloaded({ phase: problem ? 'failed' : 'loading', failure: problem }, 'Loading the run…', load)}</Group>
      ) : (
        <View style={styles.messages}>
          {messages.length === 0 && <Foot>{emptyNote(run)}</Foot>}
          {messages.map((message, index) => (
            <Bubble key={index} role={message.role} text={message.text ?? ''} toolName={message.toolName} agentName={agentName} />
          ))}
        </View>
      )}
    </PageScroll>
  )
}

/** The routine's instructions on the right, the Bot's words on the left, a tool as a line. */
function Bubble({ role, text, toolName, agentName }: { role: string; text: string; toolName?: string; agentName: string }) {
  const theme = useTheme()
  const letters = useLetters()
  const { replyBubbles } = useLabs()
  if (role === 'tool') return <Foot>{`Used ${toolName ?? 'a tool'}`}</Foot>
  if (!text.trim()) return null
  const isYours = role === 'user'
  if (!isYours && !replyBubbles)
    return (
      <View accessibilityLabel={agentName}>
        <Markdown text={text} selects />
      </View>
    )
  return (
    <View accessibilityLabel={isYours ? 'The routine’s instructions' : agentName} style={[styles.bubble, isYours ? { alignSelf: 'flex-end', backgroundColor: theme.userBubble } : { alignSelf: 'flex-start', backgroundColor: theme.bubble }]}>
      {isYours ? (
        <Text selectable style={{ fontSize: letters.size, lineHeight: letters.line, color: theme.userInk }}>
          {text}
        </Text>
      ) : (
        <Markdown text={text} selects />
      )}
    </View>
  )
}

function emptyNote(run: RoutineRun): string {
  if (run.status === 'running') return 'It’s still running. Nothing has been said yet.'
  if (run.status === 'didNotRun') return 'Hermes stopped it before it started, so nothing was said.'
  if (run.status === 'missed') return 'It didn’t run, so nothing was said.'
  return 'Nothing was said in this run.'
}

const styles = StyleSheet.create({
  top: { gap: 6 },
  title: { fontSize: 22, fontWeight: '700' },
  messages: { gap: 10 },
  bubble: { maxWidth: '88%', borderRadius: 18, borderCurve: 'continuous', paddingHorizontal: 14, paddingVertical: 9 }
})
