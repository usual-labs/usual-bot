/**
 * Port of UsualUI/Profile/RoutineDeliveryChoices.swift, RoutineOptions.swift and the amount
 * stepper in RoutineEditor.swift: the editor's and a template's "Send results to", the Options past
 * the basics, and an interval's or a delay's number and unit.
 */
import { useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import type { RoutineDraft } from '@/model/routines/draft'
import type { RoutineFeatures } from '@/model/routines/features'
import { deliveryPlaces, inbox, pastRunsOnly, type Routine, type RoutineDelivery, thisChat } from '@/model/routines/routine'
import type { RoutineList } from '@/model/routines/RoutineList'
import { type ScheduleChoice, type ScheduleUnit, scheduleUnits, unitTitle } from '@/model/routines/schedule'
import { SheetSection } from '@/features/profile/SheetForm'

const deliveryKey = (delivery: RoutineDelivery) => (delivery.kind === 'elsewhere' ? `elsewhere:${delivery.raw}` : delivery.kind)

/**
 * "Send results to": the Inbox where the Bot has one, its chat, past runs only, and the messaging
 * apps Hermes lists with a home channel to post in. A place set up in Hermes that isn't among them
 * stays offered as it is, so saving doesn't move it.
 */
export function DeliveryChoices({
  list,
  original,
  value,
  onChange,
  labelledBy
}: {
  list: RoutineList
  /** Where the routine sends results now; `null` for a new one. */
  original: RoutineDelivery | null
  value: RoutineDelivery
  onChange: (delivery: RoutineDelivery) => void
  labelledBy: string
}) {
  const apps = list.deliveryTargets.filter((target) => target.hasHome)
  const choices: Array<{ delivery: RoutineDelivery; label: string }> = [
    ...(list.offersInbox || original?.kind === 'inbox' ? [{ delivery: inbox, label: 'Inbox' }] : []),
    { delivery: thisChat, label: 'This chat' },
    { delivery: pastRunsOnly, label: 'Past runs only' },
    ...apps.map((app) => ({ delivery: { kind: 'elsewhere', raw: app.id } as RoutineDelivery, label: app.name })),
    ...(original?.kind === 'elsewhere' && !apps.some((app) => app.id === original.raw)
      ? [{ delivery: original, label: `Keep sending to ${deliveryPlaces(original.raw, list.profile)}` }]
      : [])
  ]
  return (
    <RadioGroup
      aria-labelledby={labelledBy}
      value={deliveryKey(value)}
      onValueChange={(key) => {
        const chosen = choices.find((choice) => deliveryKey(choice.delivery) === key)
        if (chosen) onChange(chosen.delivery)
      }}
    >
      {choices.map((choice) => (
        <Radio key={deliveryKey(choice.delivery)} value={deliveryKey(choice.delivery)} label={choice.label} />
      ))}
    </RadioGroup>
  )
}

function Radio({ value, label }: { value: string; label: string }) {
  const id = useId()
  return (
    <div className="flex items-center gap-2">
      <RadioGroupItem id={id} value={value} />
      <Label htmlFor={id} className="font-normal">
        {label}
      </Label>
    </div>
  )
}

/** Under "Send results to": what the choice means. */
export function resultsHint(delivery: RoutineDelivery, agentName: string, list: RoutineList): string {
  switch (delivery.kind) {
    case 'thisChat':
      return `${agentName} reads it here and replies, which uses a turn.`
    case 'pastRunsOnly':
      return 'Nothing is posted. Open the routine to read each run.'
    case 'inbox':
      return 'Filed unread in the Inbox, under Routines. Reply there to carry it on.'
    case 'elsewhere':
      return list.deliveryTargets.some((target) => target.id === delivery.raw) ? 'Posted in its home channel there.' : 'Set up in Hermes. Usual Bot leaves it as it is.'
  }
}

/** An interval's or a delay's number and unit: "Every 2 hours", "In 30 minutes". */
export function AmountChoice({ choice, onChange }: { choice: ScheduleChoice; onChange: (choice: ScheduleChoice) => void }) {
  const amountId = useId()
  const unitId = useId()
  return (
    <>
      <Label htmlFor={amountId} className="font-normal">
        {choice.preset === 'once' ? 'In' : 'Every'}
      </Label>
      <div className="flex items-center gap-2">
        <CountInput id={amountId} value={choice.amount} onChange={(amount) => onChange({ ...choice, amount })} />
        <label htmlFor={unitId} className="sr-only">
          Unit
        </label>
        <Select value={choice.unit} onValueChange={(unit) => onChange({ ...choice, unit: unit as ScheduleUnit })}>
          <SelectTrigger id={unitId} size="sm" className="w-28">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {scheduleUnits.map((unit) => (
              <SelectItem key={unit} value={unit}>
                {unitTitle(unit, 2)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </>
  )
}

/** A whole number from 1 to 999, as the Mac's stepper allows. Typing may pass through blanks; leaving puts back the last good one. */
function CountInput({ id, value, onChange }: { id: string; value: number; onChange: (value: number) => void }) {
  const [text, setText] = useState<string | null>(null)
  return (
    <Input
      id={id}
      type="number"
      min={1}
      max={999}
      step={1}
      inputMode="numeric"
      className="h-8 w-20 tabular-nums"
      value={text ?? String(value)}
      onChange={(event) => {
        setText(event.target.value)
        const count = Number(event.target.value)
        if (Number.isInteger(count) && count >= 1 && count <= 999) onChange(count)
      }}
      onBlur={() => setText(null)}
    />
  )
}

type CatchUp = 'default' | 'run' | 'skip'

/**
 * The choices past the basics: stop after a number of runs, hand each run the last one's output,
 * and what to do about runs missed while the gateway was off. Each shows only where the gateway
 * takes it (`RoutineFeatures`).
 */
export function RoutineOptions({
  draft,
  onChange,
  features,
  isOneOff,
  routine,
  agentName
}: {
  draft: RoutineDraft
  onChange: (draft: RoutineDraft) => void
  features: RoutineFeatures
  /** A one-off runs once whatever a count says, so Stop After isn't offered for it. */
  isOneOff: boolean
  routine: Routine | null
  agentName: string
}) {
  const ids = { stops: useId(), times: useId(), continuity: useId(), missed: useId() }
  const times = draft.repeatTimes
  const done = routine?.repeatCompleted ?? 0
  const catchUp: CatchUp = draft.catchUp === null ? 'default' : draft.catchUp ? 'run' : 'skip'
  return (
    <SheetSection title="Options">
      <div className="flex flex-col gap-3">
        {features.stopAfter && !isOneOff && (
          <div className="flex flex-col gap-2">
            <label htmlFor={ids.stops} className="flex items-center justify-between gap-3 text-[14px] text-ink">
              Stop after a number of runs
              {/* On, it starts at the count it had, or 5. */}
              <Switch id={ids.stops} checked={times !== null} onCheckedChange={(on) => onChange({ ...draft, repeatTimes: on ? (routine?.repeatTimes ?? 5) : null })} />
            </label>
            {times !== null && (
              <div className="flex items-center gap-2 text-[14px]">
                <Label htmlFor={ids.times} className="font-normal">
                  After
                </Label>
                <CountInput id={ids.times} value={times} onChange={(count) => onChange({ ...draft, repeatTimes: count })} />
                <span className="text-ink">{times === 1 ? 'run' : 'runs'}</span>
              </div>
            )}
            {times !== null && done > 0 && <p className="text-[12px] text-secondary-ink">{done === 1 ? 'It has run 1 time so far.' : `It has run ${done} times so far.`}</p>}
          </div>
        )}
        {features.continuity && (
          <div className="flex flex-col gap-1">
            <label htmlFor={ids.continuity} className="flex items-center justify-between gap-3 text-[14px] text-ink">
              Each run sees the last one’s output
              <Switch id={ids.continuity} checked={draft.continuity} onCheckedChange={(on) => onChange({ ...draft, continuity: on })} />
            </label>
            <p className="text-[12px] text-secondary-ink">Good for watching something: {agentName} can skip what it already told you.</p>
          </div>
        )}
        {features.missedRuns && (
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor={ids.missed} className="font-normal">
                Missed runs
              </Label>
              <Select value={catchUp} onValueChange={(value) => onChange({ ...draft, catchUp: value === 'default' ? null : value === 'run' })}>
                <SelectTrigger id={ids.missed} size="sm" className="w-48">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">Hermes’s default</SelectItem>
                  <SelectItem value="run">Run once when back</SelectItem>
                  <SelectItem value="skip">Skip them</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <p className="text-[12px] text-secondary-ink">What happens to a run whose time passed while the gateway was off.</p>
          </div>
        )}
      </div>
    </SheetSection>
  )
}
