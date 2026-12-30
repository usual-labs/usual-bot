/**
 * The chat's goal: how it stands, and the one thing to do about it. Its Stop is "Stop Goal": the
 * box's own ends one reply, and the goal carries on after it.
 */
import { StyleSheet, Text, View } from 'react-native'
import { type GoalAction, goalActionHint, goalActionLabel, goalActions, goalActionSpoken, goalDetails, goalSideNote, goalSpoken, goalTitle, mainGoalAction } from '@/features/thread/goalWording'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Goal, GoalPhase } from '@/model/chat/goal'
import { useTheme } from '../../theme'
import { BarAction, type Lead, OpeningBar, Quiet } from './Bar'

const leads: Record<GoalPhase, Lead> = {
  working: 'busy',
  waiting: { symbol: 'hourglass' },
  notRunning: { symbol: 'pause.circle' },
  stopped: { symbol: 'stop.circle' },
  done: { symbol: 'checkmark.circle', tone: 'online' }
}

export function GoalBar({ thread, goal, phase, name, startsOpen }: { thread: ChatThread; goal: Goal; phase: GoalPhase; name: string; startsOpen: boolean }) {
  const theme = useTheme()
  const isOffline = !thread.isAttached
  return (
    <OpeningBar
      startsOpen={startsOpen}
      lead={leads[phase]}
      title={goalTitle(phase)}
      words={goal.text}
      aside={goalSideNote(goal, phase, isOffline)}
      spoken={goalSpoken(goal, phase, isOffline)}
      hint="Shows or hides the whole goal and how it’s going"
      button={<GoalButton thread={thread} action={mainGoalAction(phase)} />}
    >
      <Text selectable style={{ color: theme.ink, fontSize: 15, lineHeight: 20 }}>
        {goal.text}
      </Text>
      {goalDetails(goal, phase, name, isOffline).map((line) => (
        <Quiet key={line}>{line}</Quiet>
      ))}
      <View style={styles.actions}>
        {goalActions(phase).map((action) => (
          <GoalButton key={action} thread={thread} action={action} />
        ))}
      </View>
    </OpeningBar>
  )
}

export function GoalButton({ thread, action }: { thread: ChatThread; action: GoalAction }) {
  // Continue starts a reply, so it waits for the one that's running.
  const isReady = thread.canChangeGoal && (action !== 'carryOn' || !thread.state.isRunning)
  const run = () => {
    if (action === 'stop') thread.stopGoal()
    else if (action === 'carryOn') thread.continueGoal()
    else thread.clearGoal()
  }
  return <BarAction title={goalActionLabel[action]} label={goalActionSpoken[action]} hint={thread.isAttached ? goalActionHint[action] : 'Reconnect to your gateway to change the goal'} disabled={!isReady} onPress={run} />
}

const styles = StyleSheet.create({ actions: { flexDirection: 'row', gap: 20 } })
