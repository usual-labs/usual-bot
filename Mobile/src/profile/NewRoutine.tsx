/** New Routine: from scratch, or from one of the gateway's templates, which asks its questions and leaves Hermes to write the instructions. A gateway without templates goes straight to the blank form. */
import { useEffect, useState } from 'react'
import { describeError } from '@/gateway/errors'
import { useModel } from '@/model/observable'
import { type RoutineDelivery, thisChat } from '@/model/routines/routine'
import type { RoutineList } from '@/model/routines/RoutineList'
import { plainWords } from '@/model/routines/schedule'
import { fieldProblem, hourAndMinute, optionTitle, type RoutineTemplate, type TemplateField, type TemplateRoutine, templateDefaults, templateHasDelivery, templateIsComplete, templateQuestions, templateSchedule } from '@/model/routines/template'
import { watch } from '@/model/watch/watch'
import { Form } from '../kit/Form'
import { usePages } from '../kit/pages'
import { Busy, Foot, Group, PageScroll, Picker, Row, TextRow } from '../kit/rows'
import { TimeRow } from '../kit/typed'
import { deliveryRows, RoutineEditor } from './RoutineEditor'

/** Hermes's categories; plugins may bring others. */
const symbols: Record<string, string> = { daily: 'sun.max', weekly: 'calendar', email: 'envelope' }

/** `done` closes the sheet, with what a template made. */
export function NewRoutine({ list: shared, agentName, done }: { list: RoutineList; agentName: string; done: (made?: TemplateRoutine) => void }) {
  const list = useModel(shared)
  const pages = usePages()
  useEffect(() => {
    void shared.loadTemplates()
  }, [shared])
  if (list.templatePhase === 'unavailable') return <RoutineEditor list={list} routine={null} agentName={agentName} done={() => done()} />
  return (
    <PageScroll>
      <Group>
        <Row label="Start from Scratch" detail={`Say what ${agentName} should do and when.`} symbol="square.and.pencil" opens onPress={() => pages.push({ title: 'New Routine', name: 'blank_routine', render: () => <RoutineEditor list={list} routine={null} agentName={agentName} done={() => done()} /> })} />
      </Group>
      <Group title="Templates">
        {list.templatePhase === 'loading' && <Busy label="Loading templates…" />}
        {list.templates.map((template) => (
          <Row key={template.key} label={template.title} detail={template.summary} detailLines={2} symbol={symbols[template.category] ?? 'sparkles'} opens onPress={() => pages.push({ title: template.title, name: 'routine_template', render: () => <TemplateForm list={list} template={template} agentName={agentName} created={done} /> })} />
        ))}
      </Group>
    </PageScroll>
  )
}

/** Hermes's help is lower case and unpunctuated, like "hours between checks". */
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

function TemplateForm({ list: shared, template, agentName, created }: { list: RoutineList; template: RoutineTemplate; agentName: string; created: (made: TemplateRoutine) => void }) {
  const list = useModel(shared)
  const [values, setValues] = useState<Record<string, string>>(() => {
    // Its row always shows a time, so there always is one.
    const times = templateQuestions(template).filter((field) => field.kind === 'time' && field.defaultValue === '')
    return { ...templateDefaults(template), ...Object.fromEntries(times.map((field) => [field.name, '09:00'])) }
  })
  const [delivery, setDelivery] = useState<RoutineDelivery>(thisChat)
  const [isSaving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  /** A blank one says it's needed only once someone has been at it. */
  const [touched, setTouched] = useState<Set<string>>(new Set())
  const hasDelivery = templateHasDelivery(template)
  useEffect(() => {
    if (hasDelivery) void shared.loadDeliveryTargets()
  }, [shared, hasDelivery])
  const create = async () => {
    setSaving(true)
    setProblem(null)
    try {
      const made = await list.createFromTemplate(template, values, delivery)
      watch('routine.created', { when: 'template' })
      created(made)
    } catch (error) {
      setProblem(describeError(error))
      setSaving(false)
    }
  }
  const set = (name: string, value: string) => {
    setValues({ ...values, [name]: value })
    setTouched(new Set(touched).add(name))
  }
  const expression = templateSchedule(template, values)
  const words = expression ? plainWords(expression) : null
  return (
    <Form action={{ title: 'Create', isEnabled: templateIsComplete(template, values), run: () => void create() }} isBusy={isSaving} problem={problem}>
      <Foot>{template.summary}</Foot>
      {templateQuestions(template).map((field) => (
        <Question key={field.name} field={field} value={values[field.name] ?? ''} isBlankAtStart={field.defaultValue === '' && !touched.has(field.name)} set={(value) => set(field.name, value)} />
      ))}
      {/* A cron expression that has no words says nothing useful here. */}
      {words && words !== expression && (
        <Group>
          <Row label="When" value={words} />
        </Group>
      )}
      {hasDelivery && <Group title="Send results to">{deliveryRows(list, null, delivery, setDelivery)}</Group>}
      <Foot>{`${agentName} gets instructions written from your answers. You can read and change them once it’s created.`}</Foot>
    </Form>
  )
}

function Question({ field, value, isBlankAtStart, set }: { field: TemplateField; value: string; isBlankAtStart: boolean; set: (value: string) => void }) {
  const problem = isBlankAtStart ? null : fieldProblem(field, value)
  // The current value stays a choice even if the list leaves it out.
  const choices = field.options.includes(value) || value === '' ? field.options : [value, ...field.options]
  const help = field.help && field.kind !== 'time' && (field.kind !== 'text' || value !== '') ? sentence(field.help) : null
  const [hour, minute] = hourAndMinute(value) ?? [9, 0]
  return (
    <Group title={field.kind === 'text' ? field.label : undefined} footer={problem ? <Foot tone="danger">{problem}</Foot> : help}>
      {field.kind === 'time' ? (
        <TimeRow label={field.label} hour={hour} minute={minute} onChange={(newHour, newMinute) => set(`${String(newHour).padStart(2, '0')}:${String(newMinute).padStart(2, '0')}`)} />
      ) : field.kind === 'text' ? (
        <TextRow label={field.label} isHidden value={value} placeholder={sentence(field.help)} autoCapitalize="sentences" autoCorrect onChangeText={set} />
      ) : (
        <Picker label={field.label} value={value} options={choices.map((option) => ({ value: option, label: optionTitle(option) }))} onChange={set} />
      )}
    </Group>
  )
}
