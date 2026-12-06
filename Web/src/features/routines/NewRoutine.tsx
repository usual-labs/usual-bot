/**
 * Port of UsualUI/Profile/NewRoutineSheet.swift and RoutineTemplateForm.swift: New Routine, from
 * scratch or from one of the gateway's templates. A gateway without templates, or one that can't
 * be reached for them, goes straight to the blank form. A template asks its questions; Hermes
 * writes the instructions from the answers when it creates the routine, and they can be changed
 * straight after.
 */
import { CalendarDays, ChevronRight, LoaderCircle, Mail, type LucideIcon, Sparkles, SquarePen, Sun } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { describeError } from '@/gateway/errors'
import { useModel } from '@/model/observable'
import { pastRunsOnly, type RoutineDelivery, thisChat } from '@/model/routines/routine'
import type { RoutineList } from '@/model/routines/RoutineList'
import { plainWords } from '@/model/routines/schedule'
import {
  fieldProblem,
  optionTitle,
  type RoutineTemplate,
  type TemplateField,
  type TemplateRoutine,
  templateDefaults,
  templateHasDelivery,
  templateIsComplete,
  templateQuestions,
  templateSchedule
} from '@/model/routines/template'
import { SheetForm, SheetSection } from '@/features/profile/SheetForm'
import { RoutineDetail } from '@/features/routines/RoutineDetail'
import { RoutineEditor } from '@/features/routines/RoutineEditor'

type Page = { kind: 'choose' } | { kind: 'blank' } | { kind: 'template'; template: RoutineTemplate } | { kind: 'created'; made: TemplateRoutine }

export function NewRoutine({ list: shared, agentName, done }: { list: RoutineList; agentName: string; done: () => void }) {
  const list = useModel(shared)
  const [page, setPage] = useState<Page>(() => (list.templatePhase === 'unavailable' ? { kind: 'blank' } : { kind: 'choose' }))
  useEffect(() => {
    void list.loadTemplates()
  }, [list])
  // Templates that turn out to be missing leave only the blank form to show.
  const shown: Page = page.kind === 'choose' && list.templatePhase === 'unavailable' ? { kind: 'blank' } : page
  switch (shown.kind) {
    case 'blank':
      return (
        <RoutineEditor
          list={list}
          routine={null}
          agentName={agentName}
          back={list.templatePhase === 'unavailable' ? null : () => setPage({ kind: 'choose' })}
          done={done}
        />
      )
    case 'template':
      return (
        <TemplateForm
          list={list}
          template={shown.template}
          agentName={agentName}
          back={() => setPage({ kind: 'choose' })}
          cancel={done}
          created={(made) => setPage({ kind: 'created', made })}
        />
      )
    case 'created':
      return <RoutineDetail list={list} id={shown.made.routine.id} agentName={agentName} created={shown.made} close={done} />
    case 'choose':
      return (
        <SheetForm title="New Routine" cancel={done}>
          <ChoiceRow icon={SquarePen} title="Start from scratch" summary={`Say what ${agentName} should do and when.`} open={() => setPage({ kind: 'blank' })} />
          <SheetSection title="Templates">
            {list.templatePhase === 'loading' && (
              <p className="flex items-center gap-2 text-[13px] text-secondary-ink" role="status">
                <LoaderCircle className="size-3.5 animate-spin" aria-hidden="true" />
                Loading templates…
              </p>
            )}
            <div className="flex flex-col gap-1">
              {list.templates.map((template) => (
                <ChoiceRow
                  key={template.key}
                  icon={categoryIcon(template.category)}
                  title={template.title}
                  summary={template.summary}
                  open={() => setPage({ kind: 'template', template })}
                />
              ))}
            </div>
          </SheetSection>
        </SheetForm>
      )
  }
}

/** Hermes's categories; plugins may bring others. */
function categoryIcon(category: string): LucideIcon {
  switch (category) {
    case 'daily':
      return Sun
    case 'weekly':
      return CalendarDays
    case 'email':
      return Mail
    default:
      return Sparkles
  }
}

/** A way to start: an icon, a title and one line about it. */
function ChoiceRow({ icon: Icon, title, summary, open }: { icon: LucideIcon; title: string; summary: string; open: () => void }) {
  return (
    <button
      type="button"
      onClick={open}
      aria-label={title}
      aria-description={summary}
      className="flex w-full cursor-pointer items-center gap-3 rounded-lg px-1 py-1.5 text-left outline-none hover:bg-selection focus-visible:bg-selection"
    >
      <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-selection text-ink" aria-hidden="true">
        <Icon className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[14px] font-medium text-ink">{title}</span>
        <span className="line-clamp-2 text-[12.5px] text-secondary-ink sm:line-clamp-1">{summary}</span>
      </span>
      <ChevronRight className="size-3.5 text-secondary-ink" aria-hidden="true" />
    </button>
  )
}

/** Hermes's help is lower case and unpunctuated, like "hours between checks". */
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

function TemplateForm({
  list,
  template,
  agentName,
  back,
  cancel,
  created
}: {
  list: RoutineList
  template: RoutineTemplate
  agentName: string
  back: () => void
  cancel: () => void
  created: (made: TemplateRoutine) => void
}) {
  const [values, setValues] = useState<Record<string, string>>(() => templateDefaults(template))
  const [delivery, setDelivery] = useState<RoutineDelivery>(thisChat)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  /** Fields changed here: a blank one says it's needed only once someone has been at it. */
  const [touched, setTouched] = useState<Set<string>>(new Set())
  const canCreate = templateIsComplete(template, values) && !saving
  const create = async () => {
    if (!canCreate) return
    setSaving(true)
    setProblem(null)
    try {
      created(await list.createFromTemplate(template, values, delivery))
    } catch (error) {
      // The answers stay as typed, to fix and create again.
      setProblem(describeError(error))
      setSaving(false)
    }
  }
  const set = (name: string, value: string) => {
    if (value === (values[name] ?? '')) return
    setValues({ ...values, [name]: value })
    setTouched(new Set(touched).add(name))
  }
  const expression = templateSchedule(template, values)
  const words = expression ? plainWords(expression) : null
  const resultsId = useId()
  return (
    <SheetForm
      title={template.title}
      back={{ label: 'Back to templates', perform: back }}
      cancel={cancel}
      action={{ title: 'Create', enabled: canCreate, perform: () => void create() }}
      busy={saving ? 'Creating…' : null}
    >
      <SheetSection title={template.summary}>
        <div className="flex flex-col gap-3">
          {templateQuestions(template).map((field) => (
            <Question
              key={field.name}
              field={field}
              value={values[field.name] ?? ''}
              blankAtStart={field.defaultValue === '' && !touched.has(field.name)}
              set={(value) => set(field.name, value)}
            />
          ))}
        </div>
      </SheetSection>
      {/* A cron expression the app can't put in words says nothing useful here. */}
      {words && words !== expression && (
        <SheetSection>
          <p className="flex justify-between gap-3 text-[14px]">
            <span className="text-ink">When</span>
            <span className="text-secondary-ink">{words}</span>
          </p>
        </SheetSection>
      )}
      {templateHasDelivery(template) && (
        <SheetSection title={<span id={resultsId}>Results</span>}>
          <RadioGroup aria-labelledby={resultsId} value={delivery.kind} onValueChange={(kind) => setDelivery(kind === 'pastRunsOnly' ? pastRunsOnly : thisChat)}>
            <Radio value="thisChat" label="Post in this chat" />
            <Radio value="pastRunsOnly" label="Keep in past runs only" />
          </RadioGroup>
        </SheetSection>
      )}
      <SheetSection footer={`${agentName} gets instructions written from your answers. You can read and change them once it’s created.`}>
        {problem && (
          <p className="text-[13px] text-danger select-text" role="alert">
            {problem}
          </p>
        )}
      </SheetSection>
    </SheetForm>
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

/** A question: its label and control, with what's wrong or what it's for under it. */
function Question({ field, value, blankAtStart, set }: { field: TemplateField; value: string; blankAtStart: boolean; set: (value: string) => void }) {
  const id = useId()
  const problem = blankAtStart ? null : fieldProblem(field, value)
  // The current value stays a choice even if the list leaves it out.
  const choices = field.options.includes(value) || value === '' ? field.options : [value, ...field.options]
  const help = field.help && field.kind !== 'time' && (field.kind !== 'text' || value !== '') ? sentence(field.help) : null
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id} className="font-normal">
        {field.label}
      </Label>
      {field.kind === 'time' ? (
        <Input id={id} type="time" className="h-8 w-32" value={value} onChange={(event) => set(event.target.value)} aria-invalid={problem !== null} />
      ) : field.kind === 'choice' || field.kind === 'days' ? (
        <Select value={value} onValueChange={set}>
          <SelectTrigger id={id} size="sm" className="w-full" aria-invalid={problem !== null}>
            <SelectValue placeholder="Choose…" />
          </SelectTrigger>
          <SelectContent>
            {choices.map((option) => (
              <SelectItem key={option} value={option}>
                {optionTitle(option)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <Input id={id} value={value} placeholder={sentence(field.help)} onChange={(event) => set(event.target.value)} aria-invalid={problem !== null} />
      )}
      {problem ? <p className="text-[12px] text-danger">{problem}</p> : help && <p className="text-[12px] text-secondary-ink">{help}</p>}
    </div>
  )
}
