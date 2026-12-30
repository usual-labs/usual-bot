/**
 * At the end of a chat instead of over its message box (Settings › Labs): a goal that isn't going any more, a
 * side question, the Bot asking you to its computer, and a Stop that didn't work.
 */
import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { goalTitle } from '@/features/thread/goalWording'
import { useChatEnd } from '@/features/thread/useChatEnd'
import type { EndedGoal } from '@/model/chat/chatPlaces'
import { useModel } from '@/model/observable'
import { BarAction } from '../composer/bars/Bar'
import { ComputerAsk } from '../composer/bars/ComputerAsk'
import { GoalButton } from '../composer/bars/Goal'
import { SideQuestions } from '../composer/bars/SideQuestions'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'
import { usePlace } from './place'

const goalSymbols: Record<EndedGoal['phase'], string> = { stopped: 'stop.circle', notRunning: 'pause.circle', done: 'checkmark.circle' }

export function EndNotes() {
  const theme = useTheme()
  const { gateway, contact, thread } = usePlace()
  useModel(thread)
  if (!thread) return null
  return <Notes gateway={gateway} contact={contact} thread={thread} done={theme.online} />
}

function Notes({ gateway, contact, thread, done }: Omit<ReturnType<typeof usePlace>, 'thread' | 'room' | 'actions' | 'finder' | 'marks'> & { thread: NonNullable<ReturnType<typeof usePlace>['thread']>; done: string }) {
  const { goal, asks } = useChatEnd(contact.id, thread)
  return (
    <View testID="chat-end" style={styles.all}>
      {goal && (
        <Line symbol={goalSymbols[goal.phase]} color={goal.phase === 'done' ? done : undefined} words={`${goalTitle(goal.phase)}: ${goal.goal.text}`} more={goal.why}>
          {goal.phase !== 'done' && (
            <>
              <GoalButton thread={thread} action="carryOn" />
              <GoalButton thread={thread} action="clear" />
            </>
          )}
        </Line>
      )}
      {thread.sideQuestions.length > 0 && <SideQuestions thread={thread} isInChat />}
      {asks && <ComputerAsk gateway={gateway} contact={contact} thread={thread} />}
      {thread.stopFailure !== null && (
        <Line symbol="exclamationmark.circle" words={`Couldn’t stop the reply: ${thread.stopFailure}`}>
          <BarAction title="Retry" label="Retry Stop" hint="Asks Hermes again to stop the reply" disabled={!thread.canSend} onPress={() => thread.stop()} />
        </Line>
      )}
    </View>
  )
}

function Line({ symbol, color, words, more, children }: { symbol: string; color?: string; words: string; more?: string | null; children?: ReactNode }) {
  const theme = useTheme()
  return (
    <View style={styles.line}>
      <View style={styles.said}>
        <Symbol name={symbol} size={14} color={color ?? theme.secondary} />
        <Text numberOfLines={2} accessibilityLiveRegion="polite" style={[styles.words, { color: theme.secondary }]}>
          {words}
        </Text>
      </View>
      {more && <Text style={[styles.words, { color: theme.secondary }]}>{more}</Text>}
      {children && <View style={styles.actions}>{children}</View>}
    </View>
  )
}

const styles = StyleSheet.create({
  all: { paddingTop: 10, gap: 10 },
  line: { alignItems: 'center', gap: 6, paddingHorizontal: 16 },
  said: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  words: { flexShrink: 1, fontSize: 14, lineHeight: 19, textAlign: 'center' },
  actions: { flexDirection: 'row', gap: 22, minHeight: 28, alignItems: 'center' }
})
