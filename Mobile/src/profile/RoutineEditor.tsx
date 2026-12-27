/** New Routine, or Edit for one that's there: a name, what to do, when, and where results go. The gateway checks the schedule; its own words show when it can't read one. */
import { useEffect, useState } from 'react'
import { describeError } from '@/gateway/errors'
import { resultsHint } from '@/features/routines/RoutineChoices'
import { otherClock } from '@/model/routines/clock'
import { draftFrom, draftIsComplete, emptyDraft, type RoutineDraft } from '@/model/routines/draft'
import { hasOptions } from '@/model/routines/features'
import { deliveryOf, deliveryPlaces, inbox, pastRunsOnly, type Routine, type RoutineDelivery, thisChat } from '@/model/routines/routine'
import type { RoutineList } from '@/model/routines/RoutineList'
import { choiceExpression, choiceFrom, isOneOffSchedule, makeChoice, plainWords, presetHasAmount, presetHasTime, presetTitle, type ScheduleChoice, schedulePresets, scheduleUnits, unitTitle, weekdayName } from '@/model/routines/schedule'
import { watch } from '@/model/watch/watch'
import { useModel } from '@/model/observable'
import { Form } from '../kit/Form'
import { Group, Note, Picker, Row, TextRow, Toggle } from '../kit/rows'
import { CountRow, TimeRow } from '../kit/typed'

const examples = 'Examples: “every 30m”, “every monday 9am”, “weekdays at 9am”, a cron expression like “0 9 * * 1-5”, or once with “in 2h”.'

/** `routine` is `null` for a new one. */
export function RoutineEditor({ list: shared, routine, agentName, done }: { list: RoutineList; routine: Routine | null; agentName: string; done: () => void }) {
  const list = useModel(shared)
  const [draft, setDraft] = useState<RoutineDraft>(() => (routine ? draftFrom(routine, list.profile) : emptyDraft()))
  const [choice, setChoice] = useState<ScheduleChoice>(() => (routine ? choiceFrom(routine.scheduleText) : makeChoice('daily')))
  const [custom, setCustom] = useState(() => (routine && choiceFrom(routine.scheduleText).preset === 'custom' ? routine.scheduleText : ''))
  const [isSaving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const schedule = choiceExpression(choice) ?? custom
  const filled = { ...draft, schedule }
  useEffect(() => {
    void shared.loadDeliveryTargets()
  }, [shared])
  const save = async () => {
    setSaving(true)
    setProblem(null)
    try {
      if (routine) await list.save(filled, routine)
      else await list.create(filled)
      watch(routine ? 'routine.saved' : 'routine.created', { when: choice.preset })
      done()
    } catch (error) {
      setProblem(describeError(error))
      setSaving(false)
    }
  }
  const isScriptOnly = routine?.worksWithoutPrompt === true && routine.prompt.trim() === ''
  const words = choice.preset === 'custom' ? examples : plainWords(schedule, undefined, routine ? otherClock(routine) : null)
  return (
    <Form action={{ title: routine ? 'Save' : 'Create', isEnabled: draftIsComplete(filled, routine), run: () => void save() }} isBusy={isSaving} problem={problem}>
      <Group title="Name">
        <TextRow label="Name" isHidden value={draft.name} placeholder="Optional, like Morning brief" autoCapitalize="sentences" autoCorrect onChangeText={(name) => setDraft({ ...draft, name })} />
      </Group>
      <Group title="What to do">
        {isScriptOnly ? (
          <Note>This routine runs a script or skills set up in Hermes. Change those in Hermes.</Note>
        ) : (
          <TextRow label="What to do" isHidden multiline value={draft.prompt} placeholder={`Say it as you would to ${agentName}, like “Check our dependencies for updates”.`} autoCapitalize="sentences" autoCorrect onChangeText={(prompt) => setDraft({ ...draft, prompt })} />
        )}
      </Group>
      <Group title="When" footer={words}>
        <Picker label="Repeats" value={choice.preset} options={schedulePresets.map((value) => ({ value, label: presetTitle(value) }))} onChange={(preset) => setChoice({ ...choice, preset })} />
        {choice.preset === 'weekly' && <Picker label="Day" value={String(choice.weekday)} options={[1, 2, 3, 4, 5, 6, 0].map((day) => ({ value: String(day), label: weekdayName(day) }))} onChange={(day) => setChoice({ ...choice, weekday: Number(day) })} />}
        {presetHasAmount(choice.preset) && <CountRow label={choice.preset === 'once' ? 'In' : 'Every'} value={choice.amount} onChange={(amount) => setChoice({ ...choice, amount })} />}
        {presetHasAmount(choice.preset) && <Picker label="Unit" value={choice.unit} options={scheduleUnits.map((value) => ({ value, label: unitTitle(value, choice.amount) }))} onChange={(unit) => setChoice({ ...choice, unit })} />}
        {presetHasTime(choice.preset) && <TimeRow label="Time" hour={choice.hour} minute={choice.minute} onChange={(hour, minute) => setChoice({ ...choice, hour, minute })} />}
        {choice.preset === 'custom' && <TextRow label="Custom schedule" isHidden value={custom} placeholder="Like every 2h or weekdays at 9am" spellCheck={false} onChangeText={setCustom} />}
      </Group>
      <Group title="Send results to" footer={resultsHint(draft.delivery, agentName, list)}>
        {deliveryRows(list, routine ? deliveryOf(routine.deliver, list.profile) : null, draft.delivery, (delivery) => setDraft({ ...draft, delivery }))}
      </Group>
      {hasOptions(list.features) && <Options list={list} draft={draft} onChange={setDraft} isOneOff={isOneOffSchedule(schedule)} routine={routine} agentName={agentName} />}
    </Form>
  )
}

const deliveryKey = (delivery: RoutineDelivery) => (delivery.kind === 'elsewhere' ? `elsewhere:${delivery.raw}` : delivery.kind)

/** The Inbox where the Bot has one, its chat, past runs only, and the messaging apps with a place to post. One set up in Hermes stays offered as it is. */
export function deliveryRows(list: RoutineList, original: RoutineDelivery | null, value: RoutineDelivery, onChange: (delivery: RoutineDelivery) => void) {
  const apps = list.deliveryTargets.filter((target) => target.hasHome)
  const isKept = original?.kind === 'elsewhere' && !apps.some((app) => app.id === original.raw)
  const choices: Array<{ delivery: RoutineDelivery; label: string }> = [
    ...(list.offersInbox || original?.kind === 'inbox' ? [{ delivery: inbox, label: 'Inbox' }] : []),
    { delivery: thisChat, label: 'This Chat' },
    { delivery: pastRunsOnly, label: 'Past Runs Only' },
    ...apps.map((app) => ({ delivery: { kind: 'elsewhere', raw: app.id } as RoutineDelivery, label: app.name })),
    ...(isKept ? [{ delivery: original, label: `Keep sending to ${deliveryPlaces(original.raw, list.profile)}` }] : [])
  ]
  return choices.map(({ delivery, label }) => <Row key={deliveryKey(delivery)} label={label} isOn={deliveryKey(delivery) === deliveryKey(value)} onPress={() => onChange(delivery)} />)
}

/** Each shows only where the gateway takes it. A one-off runs once whatever a count says. */
function Options({ list, draft, onChange, isOneOff, routine, agentName }: { list: RoutineList; draft: RoutineDraft; onChange: (draft: RoutineDraft) => void; isOneOff: boolean; routine: Routine | null; agentName: string }) {
  const { stopAfter, continuity, missedRuns } = list.features
  const times = draft.repeatTimes
  const done = routine?.repeatCompleted ?? 0
  const catchUp = draft.catchUp === null ? 'default' : draft.catchUp ? 'run' : 'skip'
  return (
    <Group title="Options" footer={missedRuns ? 'Missed runs are those whose time passed while the gateway was off.' : undefined}>
      {stopAfter && !isOneOff && <Toggle label="Stop after a number of runs" isOn={times !== null} detail={times !== null && done > 0 ? `It has run ${done} ${done === 1 ? 'time' : 'times'} so far.` : undefined} onChange={(isOn) => onChange({ ...draft, repeatTimes: isOn ? (routine?.repeatTimes ?? 5) : null })} />}
      {stopAfter && !isOneOff && times !== null && <CountRow label="Runs" value={times} onChange={(repeatTimes) => onChange({ ...draft, repeatTimes })} />}
      {continuity && <Toggle label="Each run sees the last one’s output" detail={`Good for watching something: ${agentName} can skip what it already told you.`} isOn={draft.continuity} onChange={(isOn) => onChange({ ...draft, continuity: isOn })} />}
      {missedRuns && (
        <Picker
          label="Missed Runs"
          value={catchUp}
          options={[
            { value: 'default', label: 'Hermes’s default' },
            { value: 'run', label: 'Run once when back' },
            { value: 'skip', label: 'Skip them' }
          ]}
          onChange={(value) => onChange({ ...draft, catchUp: value === 'default' ? null : value === 'run' })}
        />
      )}
    </Group>
  )
}
