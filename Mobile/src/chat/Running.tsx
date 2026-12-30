/**
 * In a Bot's chat's top while something runs besides the reply (Settings › Labs): the goal, background tasks,
 * and the commands and helpers it left running. A tap lists them, each with its Stop. A background task has
 * none, as Hermes can't stop one.
 */
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native'
import { goalActionHint, goalActionLabel, goalActionSpoken, goalDetails } from '@/features/thread/goalWording'
import type { ChatThread } from '@/model/chat/ChatThread'
import { type HeaderWork, headerWork } from '@/model/chat/chatPlaces'
import { useModel } from '@/model/observable'
import { headerButton, PillGlass } from '../kit/HeaderButton'
import { RowButton } from '../kit/more'
import { openSheet } from '../kit/pages'
import { Group, Note } from '../kit/rows'
import { HelperRow, ProcessRow } from '../profile/RunningSection'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'

const isGoalAlone = ({ goal, count }: HeaderWork) => goal !== null && count === 1

/** Known ahead, for how much room the name has beside it. */
export const runningWidth = (work: HeaderWork) => (isGoalAlone(work) ? headerButton.size : 66)

export function RunningButton({ thread, work, name }: { thread: ChatThread; work: HeaderWork; name: string }) {
  const theme = useTheme()
  return (
    <Pressable onPress={() => openRunning(thread, name)} accessibilityRole="button" accessibilityLabel={work.spoken} style={[styles.button, { width: runningWidth(work) }]}>
      {({ pressed }) => (
        <>
          <PillGlass />
          <View style={[styles.inside, pressed && styles.pressed]}>
            <Symbol name={isGoalAlone(work) ? 'target' : 'waveform.path.ecg'} size={18} color={theme.online} />
            {!isGoalAlone(work) && (
              <Text maxFontSizeMultiplier={1.12} style={{ color: theme.ink, fontSize: 16, fontWeight: '600', fontVariant: ['tabular-nums'] }}>
                {work.count}
              </Text>
            )}
          </View>
        </>
      )}
    </Pressable>
  )
}

export function openRunning(thread: ChatThread, name: string) {
  openSheet({ title: 'Running', name: 'running', render: () => <Running thread={thread} name={name} /> }, true)
}

function Running({ thread, name }: { thread: ChatThread; name: string }) {
  const theme = useTheme()
  useModel(thread)
  const all = headerWork(thread)
  return (
    <View style={styles.page}>
      <Group title="Running">
        {!all && <Note>Nothing’s running any more.</Note>}
        {all?.goal && (
          <View style={styles.row}>
            <Symbol name={all.goal.phase === 'waiting' ? 'hourglass' : 'target'} size={19} color={all.goal.phase === 'waiting' ? theme.secondary : theme.online} />
            <View style={styles.words}>
              <Text style={[styles.title, { color: theme.ink }]}>{all.goal.goal.text}</Text>
              {goalDetails(all.goal.goal, all.goal.phase, name, !thread.isAttached && !thread.isDemo).map((line) => (
                <Text key={line} style={[styles.detail, { color: theme.secondary }]}>
                  {line}
                </Text>
              ))}
            </View>
            <RowButton title={goalActionLabel.stop} label={`${goalActionSpoken.stop}. ${goalActionHint.stop}`} disabled={!thread.canChangeGoal} onPress={() => thread.stopGoal()} />
          </View>
        )}
        {all?.tasks.map(({ id, task }) => (
          <View key={id} style={styles.row} accessible>
            <ActivityIndicator size="small" />
            <View style={styles.words}>
              <Text numberOfLines={3} style={[styles.title, { color: theme.ink }]}>
                {task}
              </Text>
              <Text style={[styles.detail, { color: theme.secondary }]}>Background task</Text>
            </View>
          </View>
        ))}
        {all?.work?.processes.map((process) => <ProcessRow key={process.id} thread={thread} process={process} isAlone={false} />)}
        {all?.work?.helpers.map((helper) => <HelperRow key={helper.id} thread={thread} helper={helper} isAlone={false} />)}
      </Group>
    </View>
  )
}

const styles = StyleSheet.create({
  button: { height: headerButton.size, alignItems: 'center', justifyContent: 'center' },
  inside: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  pressed: { opacity: 0.5 },
  page: { paddingHorizontal: 16, paddingTop: 24, paddingBottom: 32 },
  row: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 11 },
  words: { flex: 1, gap: 3 },
  title: { fontSize: 17, lineHeight: 22 },
  detail: { fontSize: 14, lineHeight: 19 }
})
