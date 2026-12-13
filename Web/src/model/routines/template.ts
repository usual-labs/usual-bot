/**
 * Port of HermesKit/Routines/RoutineTemplate.swift.
 *
 * A fill-in routine from the gateway's `/api/cron/blueprints` (Hermes calls them blueprints): a
 * title, a line about it, and the fields to fill. Hermes keeps the prompt and the skills it loads
 * to itself and fills them in when `POST /api/cron/blueprints/instantiate` creates the routine, so
 * the app sees those only once the routine exists.
 */
import { type Routine, type RoutineDelivery, deliveryValue, isObject, nonBlank, str } from '@/model/routines/routine'
import { weekdayName } from '@/model/routines/schedule'
import type { Skill } from '@/model/skills/skill'

export type TemplateFieldKind =
  /** "HH:MM", 24-hour. */
  | 'time'
  /** One of `options`. */
  | 'choice'
  | 'text'
  /** `everyday`, `weekdays` or `weekends`. */
  | 'days'

export interface TemplateField {
  name: string
  kind: TemplateFieldKind
  /** The question as Hermes words it, like "What time?" or "Remind me to…". */
  label: string
  defaultValue: string
  options: string[]
  isOptional: boolean
  /** `false` when `options` are suggestions and any value goes. */
  isStrict: boolean
  help: string
}

export interface RoutineTemplate {
  key: string
  title: string
  /** One line about what it does. */
  summary: string
  /** `daily`, `weekly`, `email`, `general`… Plugins may add their own. */
  category: string
  fields: TemplateField[]
  /** A cron expression with `{field}` placeholders, like `{minute} {hour} * * {dow}`. */
  scheduleTemplate: string
}

export const deliveryField = 'deliver'

/** Hermes's `WEEKDAY_PRESETS`. */
const dayPresets: Record<string, string> = { everyday: '*', weekdays: '1-5', weekends: '0,6' }

/** Hermes's `_DAY_TO_DOW`, Sunday as 0. */
const weekdays: Record<string, number> = { sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6 }

export function makeField(fields: Partial<TemplateField> & Pick<TemplateField, 'name' | 'kind' | 'label'>): TemplateField {
  return { defaultValue: '', options: [], isOptional: false, isStrict: true, help: '', ...fields }
}

/** Where results go. The form shows the app's own Results choice for it. */
export function isDeliveryField(field: TemplateField): boolean {
  return field.name === deliveryField
}

/** A choice in words: "Every day" for `everyday`, "Sunday" for `sunday`, else capitalised. */
export function optionTitle(option: string, locale?: string): string {
  switch (option.toLowerCase()) {
    case 'everyday':
      return 'Every day'
    case 'weekdays':
      return 'Weekdays'
    case 'weekends':
      return 'Weekends'
  }
  const day = weekdays[option.toLowerCase()]
  if (day !== undefined) return weekdayName(day, locale)
  return option.charAt(0).toUpperCase() + option.slice(1)
}

/** Why `value` won't do, or `null` when it's fine. Mirrors Hermes's `fill_blueprint` so the form can say it before anything is sent. */
export function fieldProblem(field: TemplateField, raw: string): string | null {
  const value = raw.trim()
  if (value === '') return field.isOptional ? null : 'Fill this in.'
  if (field.kind === 'time' && hourAndMinute(value) === null) return 'Use a time like 08:00.'
  if ((field.kind === 'choice' || field.kind === 'days') && field.isStrict && field.options.length > 0 && !field.options.includes(value)) {
    return 'Pick one of the choices.'
  }
  return null
}

/** Reads one entry of `/api/cron/blueprints`. `null` without a key, a title or a schedule. */
export function parseTemplate(entry: unknown): RoutineTemplate | null {
  if (!isObject(entry)) return null
  const key = nonBlank(entry.key)
  const title = nonBlank(entry.title)
  const schedule = nonBlank(entry.schedule)
  if (!key || !title || !schedule) return null
  const fields: TemplateField[] = []
  for (const row of Array.isArray(entry.fields) ? entry.fields : []) {
    if (!isObject(row)) continue
    const name = nonBlank(row.name)
    if (!name) continue
    const type = str(row.type)
    const kind: TemplateFieldKind = type === 'time' ? 'time' : type === 'enum' ? 'choice' : type === 'weekdays' ? 'days' : 'text'
    fields.push({
      name,
      kind,
      label: nonBlank(row.label) ?? name,
      defaultValue: text(row.default) ?? '',
      options: Array.isArray(row.options) ? row.options.map(text).filter((option): option is string => option !== null) : [],
      isOptional: typeof row.optional === 'boolean' ? row.optional : false,
      isStrict: typeof row.strict === 'boolean' ? row.strict : true,
      help: str(row.help) ?? ''
    })
  }
  return { key, title, summary: str(entry.description) ?? '', category: str(entry.category) ?? 'general', fields, scheduleTemplate: schedule }
}

/** The catalog in `{"blueprints": [...]}`, skipping entries it can't read. */
export function parseCatalog(page: unknown): RoutineTemplate[] {
  if (!isObject(page) || !Array.isArray(page.blueprints)) throw new Error('The gateway sent a response Usual Bot doesn’t understand.')
  return page.blueprints.map(parseTemplate).filter((template): template is RoutineTemplate => template !== null)
}

/** Plugin templates may give numbers where the built-in ones give text. */
function text(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (typeof value === 'number') return String(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return null
}

/** The fields the form asks: all but where results go, which the Results choice covers. */
export function templateQuestions(template: RoutineTemplate): TemplateField[] {
  return template.fields.filter((field) => !isDeliveryField(field))
}

/** Whether it asks where results go. */
export function templateHasDelivery(template: RoutineTemplate): boolean {
  return template.fields.some(isDeliveryField)
}

/** Each field's starting value. */
export function templateDefaults(template: RoutineTemplate): Record<string, string> {
  return Object.fromEntries(template.fields.map((field) => [field.name, field.defaultValue]))
}

/** Whether every question has a value Hermes takes. */
export function templateIsComplete(template: RoutineTemplate, values: Record<string, string>): boolean {
  return templateQuestions(template).every((field) => fieldProblem(field, values[field.name] ?? '') === null) && templateSchedule(template, values) !== null
}

/**
 * The `values` for instantiate: each field's trimmed value, blank optional ones left out, and where
 * results go as the app's choice. Fields the template doesn't have are never sent: Hermes refuses
 * unknown ones.
 */
export function filledValues(template: RoutineTemplate, values: Record<string, string>, delivery: RoutineDelivery, profile: string): Record<string, string> {
  const filled: Record<string, string> = {}
  for (const field of template.fields) {
    const value = isDeliveryField(field) ? deliveryValue(delivery, profile) : (values[field.name] ?? '').trim()
    if (value !== '') filled[field.name] = value
  }
  return filled
}

/**
 * The cron expression Hermes will store for `values`, worked out the way its `_resolve_schedule`
 * does, or `null` when a value it needs is missing or wrong.
 */
export function templateSchedule(template: RoutineTemplate, raw: Record<string, string>): string | null {
  const values: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) if (value.trim() !== '') values[key] = value.trim()
  if (values.schedule !== undefined) return values.schedule
  const parts = { ...values }
  const pattern = template.scheduleTemplate
  if (pattern.includes('{minute}') || pattern.includes('{hour}')) {
    const time = values.time === undefined ? null : hourAndMinute(values.time)
    if (!time) return null
    parts.hour = String(time[0])
    parts.minute = String(time[1])
  }
  if (pattern.includes('{dow}')) {
    if (values.recurrence !== undefined) {
      const days = dayPresets[values.recurrence.toLowerCase()]
      if (days === undefined) return null
      parts.dow = days
    } else if (values.day !== undefined) {
      const number = weekdays[values.day.toLowerCase()]
      if (number === undefined) return null
      parts.dow = String(number)
    } else {
      parts.dow = '*'
    }
  }
  if (pattern.includes('{interval_min}')) {
    const minutes = values.interval_min === undefined || !/^-?\d+$/.test(values.interval_min) ? null : Number(values.interval_min)
    if (minutes === null || minutes <= 0) return null
  }
  return fillTemplate(pattern, parts)
}

/** `template` with each `{name}` replaced by its value, or `null` if one has none. */
export function fillTemplate(template: string, values: Record<string, string>): string | null {
  let missing = false
  const result = template.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = values[name]
    if (value === undefined) missing = true
    return value ?? ''
  })
  return missing ? null : result
}

/** "08:00" as [8, 0]: Hermes's `^([01]?\d|2[0-3]):([0-5]\d)$`. */
export function hourAndMinute(text: string): [number, number] | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(text)
  return match ? [Number(match[1]), Number(match[2])] : null
}

/** A skill the routine asks for that won't load when it runs. */
export interface MissingSkill {
  name: string
  /** Installed but turned off for this Bot, rather than not there at all. */
  isOff: boolean
}

/** A routine just made from a template, and the skills it uses that the Bot can't load. */
export interface TemplateRoutine {
  routine: Routine
  /** Hermes skips these with a note in the run and carries on without them. */
  missingSkills: MissingSkill[]
}

/** The skills in `job` that aren't among `installed`, or are turned off there. */
export function missingSkills(job: unknown, installed: Skill[]): MissingSkill[] {
  const value = isObject(job) ? job : {}
  let names = Array.isArray(value.skills) ? value.skills.filter((name): name is string => typeof name === 'string') : []
  if (names.length === 0 && typeof value.skill === 'string') names = [value.skill]
  return names.flatMap((raw): MissingSkill[] => {
    const name = raw.trim()
    if (name === '') return []
    const skill = installed.find((item) => item.name.toLowerCase() === name.toLowerCase())
    if (!skill) return [{ name, isOff: false }]
    return skill.enabled ? [] : [{ name, isOff: true }]
  })
}
