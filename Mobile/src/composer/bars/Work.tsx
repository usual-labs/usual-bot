/** What the Bot left running, commands and helpers, with Stop. Its profile lists each. */
import { ActivityIndicator } from 'react-native'
import type { ChatThread } from '@/model/chat/ChatThread'
import { backgroundWords, canStop, isStopping, type RunningWork, stopAll } from '@/model/chat/runningWork'
import { useRunTime } from '../../profile/RunningSection'
import { Bar, BarAction } from './Bar'

export function WorkBar({ thread, work }: { thread: ChatThread; work: RunningWork }) {
  const time = useRunTime(work.since)
  const items = [...work.processes, ...work.helpers]
  const isOffline = !thread.isAttached && !thread.isDemo
  return (
    <Bar lead="working" words={[backgroundWords, time, isOffline ? 'Offline' : null].filter(Boolean).join(' · ')}>
      {items.every((item) => isStopping(thread, item)) ? <ActivityIndicator size="small" accessibilityLabel="Stopping" /> : <BarAction title="Stop" label="Stop what’s running in the background" hint="The Bot is told it was stopped" disabled={!items.some((item) => canStop(thread, item))} onPress={() => stopAll(thread, work)} />}
    </Bar>
  )
}
