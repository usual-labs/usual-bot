/**
 * Port of UsualUI/Profile/RoutineEditor.swift: New Routine, or Edit for an existing one: a name,
 * what to do, when, and where results go. The gateway checks the schedule; when it can't read one,
 * its own explanation shows here.
 */
import { useEffect, useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { describeError } from '@/gateway/errors'
import { draftFrom, draftIsComplete, emptyDraft } from '@/model/routines/draft'
import { otherClock } from '@/model/routines/clock'
import { hasOptions } from '@/model/routines/features'
import { deliveryOf, type Routine } from '@/model/routines/routine'
import type { RoutineList } from '@/model/routines/RoutineList'
import {
  choiceExpression,
  choiceFrom,
  makeChoice,
  isOneOffSchedule,
  plainWords,
  presetHasAmount,
  presetHasTime,
  presetTitle,
  type ScheduleChoice,
  type SchedulePreset,
  schedulePresets,
  weekdayName
} from '@/model/routines/schedule'
import { SheetForm, SheetSection } from '@/features/profile/SheetForm'
import { AmountChoice, DeliveryChoices, RoutineOptions, resultsHint } from '@/features/routines/RoutineChoices'

export function RoutineEditor({
  list,
  routine,
  agentName,
  back,
  done
}: {
  list: RoutineList
  /** `null` for a new routine. */
  routine: Routine | null
  agentName: string
  /** Back to New Routine's templates; absent where it didn't come from them. */
  back?: (() => void) | null
  /** Saved (with the routine) or cancelled (`null`). */
  done: (routine: Routine | null) => void
}) {
  const [draft, setDraft] = useState(() => (routine ? draftFrom(routine, list.profile) : emptyDraft()))
  const [choice, setChoice] = useState<ScheduleChoice>(() => (routine ? choiceFrom(routine.scheduleText) : makeChoice('daily')))
  const [custom, setCustom] = useState(() => (routine && choiceFrom(routine.scheduleText).preset === 'custom' ? routine.scheduleText : ''))
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const ids = { name: useId(), prompt: useId(), repeats: useId(), day: useId(), time: useId(), custom: useId(), results: useId() }
  const schedule = choiceExpression(choice) ?? custom
  const canSave = draftIsComplete({ ...draft, schedule }, routine) && !saving
  const original = routine ? deliveryOf(routine.deliver, list.profile) : null
  useEffect(() => {
    void list.loadDeliveryTargets()
  }, [list])
  const save = async () => {
    if (!canSave) return
    const filled = { ...draft, schedule }
    setSaving(true)
    setProblem(null)
    try {
      done(routine ? await list.save(filled, routine) : await list.create(filled))
    } catch (error) {
      // The form stays as typed, to fix and save again.
      setProblem(describeError(error))
      setSaving(false)
    }
  }
  const scriptOnly = routine?.worksWithoutPrompt === true && routine.prompt.trim() === ''
  const time = `${String(choice.hour).padStart(2, '0')}:${String(choice.minute).padStart(2, '0')}`
  return (
    <SheetForm
      title={routine ? 'Edit Routine' : 'New Routine'}
      back={back ? { label: 'Back to templates', perform: back } : null}
      cancel={() => done(null)}
      action={{ title: routine ? 'Save' : 'Create', enabled: canSave, perform: () => void save() }}
      busy={saving ? (routine ? 'Saving…' : 'Creating…') : null}
    >
      <SheetSection title={<label htmlFor={ids.name}>Name</label>}>
        <Input id={ids.name} value={draft.name} placeholder="Optional, like Morning brief" onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
      </SheetSection>
      <SheetSection title={<label htmlFor={ids.prompt}>What to do</label>}>
        {scriptOnly ? (
          <p className="text-[13.5px] text-secondary-ink">This routine runs a script or skills set up in Hermes. Change those in Hermes.</p>
        ) : (
          // Return starts a new line here; the form's Create or Save is a click or ⌘Return away.
          <Textarea
            id={ids.prompt}
            value={draft.prompt}
            rows={5}
            className="min-h-28 text-[14px]"
            placeholder={`Say it as you would to ${agentName}, like “Check our dependencies for updates”.`}
            onChange={(event) => setDraft({ ...draft, prompt: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
                event.preventDefault()
                void save()
              }
            }}
          />
        )}
      </SheetSection>
      <SheetSection title="When">
        <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-2">
          <Label htmlFor={ids.repeats} className="font-normal">
            Repeats
          </Label>
          <Select value={choice.preset} onValueChange={(preset) => setChoice({ ...choice, preset: preset as SchedulePreset })}>
            <SelectTrigger id={ids.repeats} size="sm" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {schedulePresets.map((preset) => (
                <SelectItem key={preset} value={preset}>
                  {presetTitle(preset)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {choice.preset === 'weekly' && (
            <>
              <Label htmlFor={ids.day} className="font-normal">
                Day
              </Label>
              <Select value={String(choice.weekday)} onValueChange={(day) => setChoice({ ...choice, weekday: Number(day) })}>
                <SelectTrigger id={ids.day} size="sm" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {/* Monday first, as most calendars here start the week. */}
                  {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                    <SelectItem key={day} value={String(day)}>
                      {weekdayName(day)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          )}
          {presetHasAmount(choice.preset) && <AmountChoice choice={choice} onChange={setChoice} />}
          {presetHasTime(choice.preset) && (
            <>
              <Label htmlFor={ids.time} className="font-normal">
                Time
              </Label>
              <Input
                id={ids.time}
                type="time"
                className="h-8 w-32"
                value={time}
                onChange={(event) => {
                  const [hour, minute] = event.target.value.split(':').map(Number)
                  if (Number.isInteger(hour) && Number.isInteger(minute)) setChoice({ ...choice, hour: hour!, minute: minute! })
                }}
              />
            </>
          )}
        </div>
        {choice.preset === 'custom' ? (
          <>
            <label htmlFor={ids.custom} className="sr-only">
              Custom schedule
            </label>
            <Input
              id={ids.custom}
              value={custom}
              placeholder="Like every 2h or weekdays at 9am"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              onChange={(event) => setCustom(event.target.value)}
            />
            <p className="text-[12px] text-secondary-ink">
              Examples: “every 30m”, “every monday 9am”, “weekdays at 9am”, a cron expression like “0 9 * * 1-5”, or once with “in 2h”.
            </p>
          </>
        ) : (
          // An existing routine keeps its clock; a new one keeps this browser's.
          <p className="text-[12.5px] text-secondary-ink">{plainWords(schedule, undefined, routine ? otherClock(routine) : null)}</p>
        )}
      </SheetSection>
      <SheetSection title={<span id={ids.results}>Send results to</span>} footer={resultsHint(draft.delivery, agentName, list)}>
        <DeliveryChoices list={list} original={original} value={draft.delivery} onChange={(delivery) => setDraft({ ...draft, delivery })} labelledBy={ids.results} />
      </SheetSection>
      {hasOptions(list.features) && (
        <RoutineOptions draft={draft} onChange={setDraft} features={list.features} isOneOff={isOneOffSchedule(schedule)} routine={routine} agentName={agentName} />
      )}
      {problem && (
        <p className="text-[13px] text-danger select-text" role="alert">
          {problem}
        </p>
      )}
    </SheetForm>
  )
}
