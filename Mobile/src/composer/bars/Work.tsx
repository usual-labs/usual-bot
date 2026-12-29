/**
 * What the Bot does beside the chat: commands it left running, and the branches it and its helpers
 * work in. The Simple view says only that it works in the background: a command reads as code, and
 * Hermes doesn't say what one is for.
 */
import * as Clipboard from 'expo-clipboard'
import { useEffect, useState } from 'react'
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native'
import { announce } from '@/components/announce'
import { type BackgroundProcess, processesPlainSummary, processesSummary, processRunTime, processTail, processTitle } from '@/model/chat/backgroundProcess'
import type { ChatThread } from '@/model/chat/ChatThread'
import { branchesSummary, branchWorkers, type ChatBranch, repoName } from '@/model/chat/threadBranches'
import { useTheme } from '../../theme'
import { Bar, BarAction, OpeningBar, Quiet } from './Bar'

/** How long it has run, kept current between the gateway's reads. */
function useRunTime(since: number) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return processRunTime(Math.max(0, now - since) / 1000)
}

export function ProcessesBar({ thread, processes, isPlain }: { thread: ChatThread; processes: readonly BackgroundProcess[]; isPlain: boolean }) {
  const time = useRunTime(Math.min(...processes.map((process) => process.startedAt)))
  const isStopping = processes.every((process) => thread.stoppingProcesses.has(process.id))
  const offline = thread.isAttached ? '' : ' · Offline'
  if (isPlain) {
    return (
      <Bar lead="working" words={`${processesPlainSummary} · ${time}${offline}`}>
        {isStopping ? <ActivityIndicator size="small" accessibilityLabel="Stopping" /> : <BarAction title="Stop" label="Stop what’s running in the background" hint="The Bot is told it was stopped" disabled={!thread.isAttached} onPress={() => processes.forEach((process) => thread.stopProcess(process.id))} />}
      </Bar>
    )
  }
  const summary = processesSummary(processes) ?? ''
  const [lone] = processes.length === 1 ? processes : []
  return (
    <OpeningBar lead="working" words={lone ? processTitle(lone) : summary} aside={`${time}${offline}`} spoken={summary} hint="Shows or hides each command and what it printed last">
      {processes.map((process) => (
        <Process key={process.id} thread={thread} process={process} />
      ))}
    </OpeningBar>
  )
}

function Process({ thread, process }: { thread: ChatThread; process: BackgroundProcess }) {
  const theme = useTheme()
  const time = useRunTime(process.startedAt)
  const tail = processTail(process.output)
  return (
    <View style={[styles.item, { borderColor: theme.border }]}>
      <View style={styles.row}>
        <Text selectable numberOfLines={3} style={[styles.code, styles.fills, { color: theme.ink }]}>
          {process.command}
        </Text>
        <Quiet>{time}</Quiet>
        {thread.stoppingProcesses.has(process.id) ? <ActivityIndicator size="small" accessibilityLabel="Stopping" /> : <BarAction title="Stop" label={`Stop ${processTitle(process)}`} hint={thread.isAttached ? 'The Bot is told it was stopped' : 'Reconnect to your gateway to stop it'} disabled={!thread.isAttached} onPress={() => thread.stopProcess(process.id)} />}
      </View>
      {tail ? (
        <Text selectable accessibilityLabel={`Last output: ${tail}`} style={[styles.code, styles.output, { color: theme.secondary, backgroundColor: theme.codeFill }]}>
          {tail}
        </Text>
      ) : (
        <Quiet>Nothing printed yet</Quiet>
      )}
    </View>
  )
}

export function BranchesBar({ branches }: { branches: readonly ChatBranch[] }) {
  const summary = branchesSummary(branches.length)
  return (
    <OpeningBar lead={{ symbol: 'arrow.triangle.branch' }} words={summary} spoken={summary} hint="Shows each branch and who works on it">
      {branches.map((branch) => (
        <Branch key={branch.path} branch={branch} />
      ))}
    </OpeningBar>
  )
}

/** Its folder is on the Hermes computer, so only its name is of use here. */
function Branch({ branch }: { branch: ChatBranch }) {
  const theme = useTheme()
  const { branch: name } = branch
  return (
    <View style={[styles.item, styles.row, { borderColor: theme.border }]}>
      <View style={styles.fills}>
        <Text numberOfLines={1} style={name === undefined ? { color: theme.secondary, fontSize: 14 } : [styles.code, { color: theme.ink }]}>
          {name ?? 'Detached'}
        </Text>
        <Quiet>
          {repoName(branch)} · {branchWorkers(branch)}
        </Quiet>
      </View>
      {name !== undefined && (
        <BarAction
          title="Copy Name"
          label={`Copy ${name}`}
          onPress={() => {
            void Clipboard.setStringAsync(name)
            announce('Copied')
          }}
        />
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  item: { gap: 7, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 9 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  fills: { flex: 1 },
  code: { fontFamily: 'Menlo', fontSize: 13, lineHeight: 18 },
  output: { fontSize: 12, lineHeight: 16, borderRadius: 10, padding: 9, overflow: 'hidden' }
})
