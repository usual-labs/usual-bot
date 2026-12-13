/**
 * Port of HermesKit/BringOver/GrokBotExport.swift: a Grok Bot export read in the browser, for the
 * preview before anything is sent. It follows the importer's reader (`parse_export` in
 * `agent-importers/grok_bot.py`) closely enough to count what will come over and to refuse what the
 * importer refuses; the importer itself does the import.
 */
import { listed } from '@/model/bringOver/bringOverSource'

/** One exported Bot, as the preview counts it. */
export interface GrokBot {
  name: string
  /** The file it came from. */
  file: string
  /** What it remembers about the work and the facts it knows about you. */
  notes: number
  skills: number
  /** Routines on a schedule: these become paused routines. */
  routines: number
  /** Routines on an event (Slack, GitHub, email…), by trigger: the importer saves them as notes. */
  eventTriggers: string[]
  /** Apps without a remote MCP address: their sign-ins stay in Grok Bot. */
  signIns: string[]
}

/** Why a file can't come over. */
export type GrokBotProblem =
  | { kind: 'notAnExport' }
  | { kind: 'cutOff' }
  /** The importer refuses an export with credential-looking keys (`_secret_keys`). */
  | { kind: 'credentials'; keys: string[] }
  | { kind: 'unsupportedVersion' }

export type GrokBotReading = { ok: true; bots: GrokBot[] } | { ok: false; problem: GrokBotProblem }

export function problemText(problem: GrokBotProblem): string {
  switch (problem.kind) {
    case 'notAnExport':
      return 'This isn’t a Grok Bot export. Add the file the Bot wrote.'
    case 'cutOff':
      return 'This looks cut off. Ask the Bot to send the rest.'
    case 'credentials':
      return `Hermes won’t take this: it has keys or passwords in it (${problem.keys.slice(0, 3).join(', ')}). Ask the Bot to export again without them.`
    case 'unsupportedVersion':
      return 'This export is a newer kind Hermes can’t read yet.'
  }
}

type Row = Record<string, unknown>

const listKeys = ['routines', 'skills', 'apps', 'memories', 'user_facts']
/** Triggers the importer treats as a schedule (`_SCHEDULE_TRIGGERS`). */
const scheduleTriggers = new Set(['schedule', 'scheduled', 'time', 'cron', 'interval'])

function isRow(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The Bots in one file, or why it can't come over. */
export function readGrokBotExport(text: string, file: string): GrokBotReading {
  const blocks = fencedBlocks(text)
  const candidates = blocks.length === 0 ? [text.trim()] : blocks
  if (blocks.length === 0) {
    const open = text.indexOf('{')
    const close = text.lastIndexOf('}')
    if (open !== -1 && open < close) candidates.push(text.slice(open, close + 1))
  }
  const documents: Row[] = []
  for (const candidate of candidates) {
    const found = documentOf(candidate, blocks.length === 0)
    if (found) documents.push(found)
  }
  if (blocks.length > 0 && documents.length === 0) {
    const whole = documentOf(text.trim(), false)
    if (whole) documents.push(whole)
  }
  if (documents.length === 0) {
    const opens = [...text].filter((character) => character === '{').length
    const closes = [...text].filter((character) => character === '}').length
    return { ok: false, problem: { kind: opens > closes ? 'cutOff' : 'notAnExport' } }
  }
  const bots: Row[] = []
  for (const document of documents) {
    const version = document.version
    if ((typeof version === 'number' && Number.isInteger(version) ? version : 1) !== 1) return { ok: false, problem: { kind: 'unsupportedVersion' } }
    const keys = secretKeys(document)
    if (keys.length > 0) return { ok: false, problem: { kind: 'credentials', keys } }
    const rows = document.bots
    if (!Array.isArray(rows) || rows.length === 0 || !rows.every((row) => isRow(row) && nameOf(row) !== '')) return { ok: false, problem: { kind: 'notAnExport' } }
    bots.push(...(rows as Row[]))
  }
  return { ok: true, bots: merged(bots).map((bot) => summary(bot, file)) }
}

/** Every ```json block's text, as a pasted reply holds them. */
function fencedBlocks(text: string): string[] {
  return [...text.matchAll(/```(?:json)?[ \t]*\n([\s\S]*?)\n```/g)].map((match) => match[1])
}

/**
 * `candidate` as an export: the export's own shape, or, for a file that is only JSON, a bare list
 * of Bots or one Bot. Curly quotes and trailing commas, which chat apps and phones add, are repaired
 * only once a strict read fails.
 */
function documentOf(candidate: string, bareOK: boolean): Row | null {
  const straightened = candidate.replaceAll('“', '"').replaceAll('”', '"').replaceAll('‘', "'").replaceAll('’', "'")
  for (const attempt of [candidate, withoutTrailingCommas(candidate), withoutTrailingCommas(straightened)]) {
    let parsed: unknown
    try {
      parsed = JSON.parse(attempt)
    } catch {
      continue
    }
    if (isRow(parsed) && (parsed.format === 'grok-bot-export' || 'bots' in parsed)) return parsed
    if (!bareOK) continue
    if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((row) => isRow(row) && row.name !== undefined && row.name !== null)) {
      return { format: 'grok-bot-export', version: 1, bots: parsed }
    }
    if (isRow(parsed) && parsed.name !== undefined && parsed.name !== null && ['instructions', ...listKeys].some((key) => key in parsed)) {
      return { format: 'grok-bot-export', version: 1, bots: [parsed] }
    }
  }
  return null
}

/** `text` without commas just before a `}` or `]`, outside strings. */
export function withoutTrailingCommas(text: string): string {
  let out = ''
  let inString = false
  let escaped = false
  for (let index = 0; index < text.length; index++) {
    const character = text[index]
    if (inString) {
      if (escaped) escaped = false
      else if (character === '\\') escaped = true
      else if (character === '"') inString = false
    } else if (character === '"') {
      inString = true
    } else if (character === ',') {
      const next = text.slice(index + 1).match(/\S/)?.[0]
      if (next === '}' || next === ']') continue
    }
    out += character
  }
  return out
}

/** Whether `key` is a credential-looking name: the importer's `_SECRET_KEY_RE` (`importer.py`), or any "password". */
export function isSecret(key: string): boolean {
  const upper = key.toUpperCase()
  return (
    /(?:^|_)(?:API[_-]?KEY|APIKEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?|AUTH)(?:_|$)/.test(upper) ||
    /(?:^|_)(?:PRIVATE[_-]?KEY|ACCESS[_-]?KEY)(?:_|$)|KEY$/.test(upper) ||
    upper.includes('PASSWORD')
  )
}

/** Dotted paths of credential-looking keys anywhere in `value`. */
export function secretKeys(value: unknown, path = ''): string[] {
  const found: string[] = []
  if (isRow(value)) {
    for (const key of Object.keys(value).sort()) {
      const here = path ? `${path}.${key}` : key
      if (isSecret(key)) found.push(here)
      found.push(...secretKeys(value[key], here))
    }
  } else if (Array.isArray(value)) {
    value.forEach((child, index) => found.push(...secretKeys(child, `${path}[${index}]`)))
  }
  return found
}

function nameOf(bot: Row): string {
  const name = bot.name
  return (name === undefined || name === null ? '' : String(name)).trim()
}

/** One Bot per name, any case, lists joined without exact repeats: a split export, or one exported twice, counts each thing once (`merge_bots`). */
function merged(bots: Row[]): Row[] {
  const byName = new Map<string, Row>()
  for (const bot of bots) {
    const key = nameOf(bot).toLowerCase()
    const into: Row = byName.get(key) ?? {}
    for (const [field, value] of Object.entries(bot)) {
      if (listKeys.includes(field) && Array.isArray(value)) into[field] = union(Array.isArray(into[field]) ? (into[field] as unknown[]) : [], value)
      else if (!isEmpty(value) || into[field] === undefined) into[field] = value
    }
    byName.set(key, into)
  }
  return [...byName.values()]
}

function union(current: unknown[], incoming: unknown[]): unknown[] {
  const seen = new Set(current.map(identity))
  const out = [...current]
  for (const item of incoming) {
    const id = identity(item)
    if (!seen.has(id)) {
      seen.add(id)
      out.push(item)
    }
  }
  return out
}

/** An item as compared across files: a string trimmed, anything else as JSON with its keys sorted. */
function identity(item: unknown): string {
  if (typeof item === 'string') return item.trim()
  return JSON.stringify(item, (_key, value: unknown) => (isRow(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : value))
}

function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true
  if (typeof value === 'string' || Array.isArray(value)) return value.length === 0
  if (isRow(value)) return Object.keys(value).length === 0
  return false
}

function summary(bot: Row, file: string): GrokBot {
  const strings = (key: string) => {
    const list = bot[key]
    return Array.isArray(list) ? list.filter((item) => item !== null && item !== undefined && String(item).trim() !== '').length : 0
  }
  const objects = (key: string): Row[] => {
    const list = bot[key]
    return Array.isArray(list) && list.every(isRow) ? list : []
  }
  const text = (value: unknown) => (value === undefined || value === null ? '' : String(value)).trim()
  let routines = 0
  const eventTriggers: string[] = []
  for (const routine of objects('routines')) {
    const trigger = text(routine.trigger).toLowerCase()
    if (trigger === '' || scheduleTriggers.has(trigger)) routines += 1
    else eventTriggers.push(triggerName(trigger))
  }
  const signIns = objects('apps')
    .filter((app) => text(app.mcp_url) === '')
    .map((app) => text(app.name))
    .filter((name) => name !== '')
  return { name: nameOf(bot), file, notes: strings('memories') + strings('user_facts'), skills: objects('skills').length, routines, eventTriggers, signIns }
}

/** A trigger as people write it: `github` → GitHub. */
export function triggerName(trigger: string): string {
  switch (trigger) {
    case 'github':
      return 'GitHub'
    case 'pagerduty':
      return 'PagerDuty'
    case 'email':
    case 'webhook':
    case 'other':
      return trigger
    default:
      return trigger.charAt(0).toUpperCase() + trigger.slice(1)
  }
}

/** What a set of export files would bring over, added up for the preview. */
export class GrokBotPreview {
  readonly bots: GrokBot[]

  constructor(bots: GrokBot[]) {
    // The same Bot in two files comes over once, as the importer merges it.
    const seen = new Set<string>()
    this.bots = bots.filter((bot) => {
      const key = bot.name.toLowerCase()
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }

  get names(): string[] {
    return this.bots.map((bot) => bot.name)
  }
  get notes(): number {
    return this.bots.reduce((sum, bot) => sum + bot.notes, 0)
  }
  get skills(): number {
    return this.bots.reduce((sum, bot) => sum + bot.skills, 0)
  }
  get routines(): number {
    return this.bots.reduce((sum, bot) => sum + bot.routines, 0)
  }

  /** Each kind of event trigger once, in the order met. */
  get eventTriggers(): string[] {
    return [...new Set(this.bots.flatMap((bot) => bot.eventTriggers))]
  }

  get signIns(): string[] {
    return [...new Set(this.bots.flatMap((bot) => bot.signIns))]
  }

  /** What won't come over, one line each, for Ask Hermes: event routines and app sign-ins. */
  get leftBehind(): string[] {
    return this.bots.flatMap((bot) => [...bot.eventTriggers.map((trigger) => `${bot.name}’s ${trigger} trigger`), ...bot.signIns.map((app) => `${bot.name}’s sign-in to ${app}`)])
  }

  /** Under "Event routines and sign-ins": "Slack and GitHub triggers, keys". */
  get leftBehindSummary(): string {
    const line = this.missingLine
    return line === '' ? 'Keys' : `${line}, keys`
  }

  /** What couldn't come over, short: "Slack and GitHub triggers, Gmail". Empty when nothing. */
  get missingLine(): string {
    const parts: string[] = []
    const triggers = this.eventTriggers
    if (triggers.length === 1) parts.push(`${triggers[0]} trigger`)
    else if (triggers.length > 1) parts.push(`${listed(triggers)} triggers`)
    if (this.signIns.length > 0) parts.push(listed(this.signIns))
    const text = parts.join(', ')
    return text.charAt(0).toUpperCase() + text.slice(1)
  }
}
