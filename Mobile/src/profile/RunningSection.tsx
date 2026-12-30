/**
 * First on a Bot's profile while something it started in this chat still runs: that it works in the
 * background, for how long, and Stop. It opens onto each command and helper, and each of those onto
 * what it wrote.
 */
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSecondsSince } from '@/features/shell/NameLine'
import { helperStep } from '@/features/thread/lineWords'
import { type BackgroundProcess, processRunTime, processTail } from '@/model/chat/backgroundProcess'
import type { ChatThread } from '@/model/chat/ChatThread'
import type { Helper } from '@/model/chat/liveActivity'
import { backgroundWords, canStop, isStopping, lastLine, processName, runningWork, type RunningWork, stopAll, stopWork } from '@/model/chat/runningWork'
import type { HelperOutput } from '@/model/chat/threadHelpers'
import { useModel } from '@/model/observable'
import { watch } from '@/model/watch/watch'
import { Caption, Report } from '../chat/Lines'
import { WorkingDot } from '../kit/Avatar'
import { RowButton } from '../kit/more'
import { Group } from '../kit/rows'
import { Symbol } from '../Symbol'
import { useTheme } from '../theme'

export function RunningSection({ thread }: { thread: ChatThread }) {
  const work = runningWork(thread)
  return work && <Running thread={thread} work={work} />
}

function Running({ thread, work }: { thread: ChatThread; work: RunningWork }) {
  const [isOpen, setOpen] = useState(false)
  const time = useRunTime(work.since)
  const items = [...work.processes, ...work.helpers]
  const isAlone = items.length === 1
  const stop = () => {
    watch('processes.stop', { count: items.length })
    stopAll(thread, work)
  }
  return (
    <Group title="Running">
      <RunningRow
        lead={<WorkingDot size={11} />}
        name={backgroundWords}
        detail={thread.isAttached || thread.isDemo ? time : 'Offline'}
        isOpen={isOpen}
        toggle={() => setOpen(!isOpen)}
        stop={<Stop title={isAlone ? 'Stop' : 'Stop All'} label="Stop what’s running in the background" isStopping={items.every((item) => isStopping(thread, item))} disabled={!items.some((item) => canStop(thread, item))} onStop={stop} />}
      />
      {isOpen && work.processes.map((process) => <ProcessRow key={process.id} thread={thread} process={process} isAlone={isAlone} />)}
      {isOpen && work.helpers.map((helper) => <HelperRow key={helper.id} thread={thread} helper={helper} isAlone={isAlone} />)}
    </Group>
  )
}

/** How long it has run, kept current; nothing when Hermes hasn't said when it began. */
export function useRunTime(since: number | null | undefined): string | null {
  const seconds = useSecondsSince(since ?? null)
  return seconds === null ? null : processRunTime(seconds)
}

const joined = (...parts: (string | null)[]) => parts.filter(Boolean).join(' · ')

export function ProcessRow({ thread, process, isAlone }: { thread: ChatThread; process: BackgroundProcess; isAlone: boolean }) {
  const [isOpen, setOpen] = useState(false)
  const time = useRunTime(process.startedAt)
  const name = processName(process)
  const tail = processTail(process.output)
  return (
    <View>
      <RunningRow name={name} detail={joined(time, lastLine(process))} isOpen={isOpen} toggle={() => setOpen(!isOpen)} stop={!isAlone && <StopItem thread={thread} item={process} name={name} />} />
      {isOpen && (
        <View style={styles.inside}>
          <Caption>Command</Caption>
          <Report text={process.command} isCode />
          <Caption>{tail ? 'Latest output' : 'Nothing printed yet'}</Caption>
          {tail && <Report text={tail} isCode />}
        </View>
      )}
    </View>
  )
}

export function HelperRow({ thread, helper, isAlone }: { thread: ChatThread; helper: Helper; isAlone: boolean }) {
  const [isOpen, setOpen] = useState(false)
  const time = useRunTime(helper.startedAt)
  // A gateway that can't stop or show a helper: what it's doing, and nothing to open.
  const opens = thread.controlsHelpers && helper.subagentId !== undefined
  return (
    <View>
      <RunningRow name={helper.goal} detail={joined(time, helperStep(helper) ?? 'Getting started')} isOpen={isOpen} toggle={opens ? () => setOpen(!isOpen) : undefined} stop={!isAlone && opens && <StopItem thread={thread} item={helper} name={helper.goal} />} />
      {isOpen && opens && (
        <View style={styles.inside}>
          <HelperDetails helper={helper} thread={thread} />
        </View>
      )}
    </View>
  )
}

/** What runs, with its Stop beside it, not inside: VoiceOver can't reach a button in a button. */
function RunningRow({ lead, name, detail, isOpen, toggle, stop }: { lead?: ReactNode; name: string; detail: string | null; isOpen: boolean; toggle?: () => void; stop: ReactNode }) {
  const theme = useTheme()
  return (
    <View style={styles.row}>
      <Pressable onPress={toggle} disabled={!toggle} accessibilityRole={toggle ? 'button' : 'text'} accessibilityState={toggle && { expanded: isOpen }} style={({ pressed }) => [styles.head, pressed && styles.pressed]}>
        {lead}
        <View style={styles.words}>
          <Text style={{ color: theme.ink, fontSize: 17, lineHeight: 22 }} numberOfLines={2}>
            {name}
          </Text>
          {detail ? (
            <Text style={[styles.detail, { color: theme.secondary }]} numberOfLines={1}>
              {detail}
            </Text>
          ) : null}
        </View>
        {toggle && <Symbol name={isOpen ? 'chevron.down' : 'chevron.right'} size={13} color={theme.secondary} />}
      </Pressable>
      {stop}
    </View>
  )
}

function StopItem({ thread, item, name }: { thread: ChatThread; item: BackgroundProcess | Helper; name: string }) {
  return <Stop title="Stop" label={`Stop ${name}`} isStopping={isStopping(thread, item)} disabled={!canStop(thread, item)} onStop={() => stopWork(thread, item)} />
}

function Stop({ title, label, isStopping, disabled, onStop }: { title: string; label: string; isStopping: boolean; disabled: boolean; onStop: () => void }) {
  if (isStopping) return <ActivityIndicator accessibilityLabel="Stopping" />
  return <RowButton title={title} label={label} disabled={disabled} onPress={onStop} />
}

/** What a running helper wrote lately, and a message to it. */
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
          {isBusy && <ActivityIndicator />}
        </View>
      ) : (
        <Caption>Reconnect to your gateway to stop or steer it.</Caption>
      )}
    </>
  )
}

const styles = StyleSheet.create({
  row: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 11 },
  head: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  pressed: { opacity: 0.6 },
  words: { flex: 1, gap: 2 },
  detail: { fontSize: 14, lineHeight: 19, fontVariant: ['tabular-nums'] },
  inside: { gap: 8, paddingHorizontal: 16, paddingBottom: 14 },
  tell: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  field: { flex: 1, minHeight: 40, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, fontSize: 15 },
  start: { alignSelf: 'flex-start' }
})
