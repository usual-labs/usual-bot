/**
 * The dates, street addresses, phone numbers and file paths a message's words hold, which a click acts on
 * (DetectedWords.tsx).
 *
 * Found by rules of our own, as JavaScript has nothing like Apple's NSDataDetector. Dates and times are English
 * ("next Thursday at 10:00 AM", "Dec 14", "2026-12-14", "tomorrow at 3pm", "14:30"), addresses
 * are a street with a number written the American or British way ("1200 Harbor Road, Oakland, CA
 * 94607"), the Dutch or German way ("Keizersgracht 123, 1015 CJ Amsterdam") or the French way,
 * and phone numbers need a "+", brackets or grouping that reads as one.
 */

export type DetectedKind =
  /** `date` in ms; `allDay`: the words name a day without a time. */
  | { type: 'date'; date: number; duration: number; allDay: boolean }
  | { type: 'address' }
  | { type: 'phone'; number: string }
  | { type: 'path'; path: string }

export interface DetectedItem {
  /** The words as they're written, which mark it in the message. */
  text: string
  kind: DetectedKind
  /** The line it's on, a calendar event's title. */
  line: string
}

// MARK: Masking

/** Inline code, Markdown links and images, and web and mail addresses. */
const maskedPatterns = [/`[^`\n]*`/g, /!?\[[^\]\n]*\]\([^)\n]*\)/g, /\b(?:https?|mailto|ftp):\S+/gi, /\bwww\.\S+/gi]

/**
 * `text` with what isn't prose blanked out, every character to a space, so what's found in it
 * sits where it does in `text`: code blocks, file and widget lines, inline code, links, addresses.
 */
export function masking(text: string): string {
  const units = text.split('')
  const blank = (from: number, to: number) => {
    for (let index = from; index < to; index++) if (units[index] !== '\n') units[index] = ' '
  }
  let start = 0
  let inFence = false
  while (start < text.length) {
    const newline = text.indexOf('\n', start)
    const end = newline === -1 ? text.length : newline + 1
    const trimmed = text.slice(start, end).trim()
    const fence = trimmed.startsWith('```') || trimmed.startsWith('~~~')
    if (fence || inFence || trimmed.startsWith('MEDIA:') || trimmed.startsWith('::')) blank(start, end)
    if (fence) inFence = !inFence
    start = end
  }
  for (const pattern of maskedPatterns) {
    for (const match of units.join('').matchAll(pattern)) blank(match.index, match.index + match[0].length)
  }
  return units.join('')
}

// MARK: Dates and times

/** A word as written at the start of a sentence or inside one: `[Tt]hursday`. */
const word = (spelling: string) => `[${spelling[0].toUpperCase()}${spelling[0]}]${spelling.slice(1)}`
const any = (spellings: string[]) => `(?:${spellings.join('|')})`

const weekdayNames = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
const monthNames = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']
// Short forms only as written with a capital: "sat" and "wed" are words too.
const weekday = `(?:${any(weekdayNames.map(word))}|(?:Sun|Mon|Tues?|Wed|Thu(?:rs?)?|Fri|Sat)\\.?)`
// "may" is a word: only "May" is the month.
const month = `(?:${any(monthNames.map((name) => (name === 'may' ? 'May' : word(name))))}|(?:Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\\.?)`
const day = '(?:[12]\\d|3[01]|0?[1-9])(?:st|nd|rd|th)?'
const year = '(?:19|20)\\d{2}'
// "a.m." with both its dots, or "am": a sentence's full stop after "AM" isn't part of it.
const meridiem = '(?:[AaPp]\\.[Mm]\\.|[AaPp][Mm])(?![A-Za-z])'
const clock = `(?:(?:[01]?\\d|2[0-3]):[0-5]\\d(?:\\s?${meridiem})?|(?:1[0-2]|0?[1-9])\\s?(?:${meridiem}|o'clock)|${word('noon')}|${word('midnight')})`
const times = `${clock}(?:\\s?(?:-|–|—|to|until)\\s?${clock})?`
const monthDay = `${month}\\s+${day}(?:,?\\s+${year})?(?!\\d)`
const dayMonth = `${day}(?:\\s+of)?\\s+${month}(?:,?\\s+${year})?`
const numeric = `${year}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])|\\d{1,2}/\\d{1,2}/${year}`
const relative = any(['today', 'tonight', 'tomorrow', 'yesterday'].map(word))
const weekdayDate = `(?:${any(['next', 'this', 'last', 'coming'].map(word))}\\s+)?${weekday}(?:,?\\s+(?:${monthDay}|${dayMonth}))?`
const dayPart = `(?:${weekdayDate}|${monthDay}|${dayMonth}|${numeric}|${relative})`
const datePattern = new RegExp(
  `(?<![\\w/:.-])(?:${dayPart}(?:(?:,?\\s+(?:at\\s+|from\\s+)?|\\s+@\\s*)${times})?|${times}(?:,?\\s+(?:on\\s+)?${dayPart})?)(?![\\w/:-])`,
  'g'
)

/** The detector takes "now" and a year on its own for dates, which nobody means to schedule. */
function isDate(written: string): boolean {
  const words = written.trim().toLowerCase()
  if (['now', 'right now', 'currently', 'today', 'tonight', 'later'].includes(words) || /^\d+$/.test(words)) return false
  // "Sat" or "Wed" alone is a word as often as a day.
  return !/^(?:sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\.?$/.test(words)
}

/** Whether the words name a time, not only a day. */
export function hasTime(written: string): boolean {
  return /\d:\d\d|\d\s?(?:am|pm|a\.m\.|p\.m\.)\b|\bnoon\b|\bmidnight\b|\d\s?h\b|\bo'clock\b/i.test(written)
}

const clockParts = new RegExp(`(\\d{1,2})(?::(\\d\\d))?\\s?(?:([AaPp])(?:\\.[Mm]\\.|[Mm])(?![A-Za-z])|o'clock)?|(noon|midnight)`, 'gi')

interface Clock {
  hours: number
  minutes: number
  /** Said "am" or "pm". */
  half: 'a' | 'p' | null
}

function clocksIn(written: string): Clock[] {
  const found = new RegExp(times, 'g').exec(written)
  if (!found) return []
  const result: Clock[] = []
  for (const match of found[0].matchAll(clockParts)) {
    if (match[4]) result.push({ hours: match[4].toLowerCase() === 'noon' ? 12 : 0, minutes: 0, half: null })
    else if (match[2] !== undefined || match[3] || /o'clock/i.test(match[0])) {
      result.push({ hours: Number(match[1]), minutes: Number(match[2] ?? 0), half: match[3] ? (match[3].toLowerCase() as 'a' | 'p') : null })
    }
  }
  return result
}

function hours24(clock: Clock, evening: boolean): number {
  if (clock.half === 'a') return clock.hours % 12
  if (clock.half === 'p' || (evening && clock.hours < 12)) return (clock.hours % 12) + 12
  return clock.hours
}

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate())
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)

/** The day `written` names, from `reference` for words such as "tomorrow" and "next Thursday". */
function dayIn(written: string, reference: Date): Date {
  const today = startOfDay(reference)
  const iso = /(\d{4})-(\d{2})-(\d{2})/.exec(written)
  if (iso) return new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
  const slashed = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(written)
  if (slashed) {
    // Month first, as in the US, unless the first can't be a month.
    const [first, second] = [Number(slashed[1]), Number(slashed[2])]
    return first > 12 ? new Date(Number(slashed[3]), second - 1, first) : new Date(Number(slashed[3]), first - 1, second)
  }
  const lower = written.toLowerCase()
  const monthAt = new RegExp(`\\b${month}`, 'i').exec(written)
  if (monthAt) {
    const name = monthAt[0].toLowerCase().replace('.', '')
    const index = monthNames.findIndex((candidate) => candidate.startsWith(name.slice(0, 3)))
    const rest = written.replace(new RegExp(times, 'g'), ' ')
    const dayNumber = /(?<![\d:])(\d{1,2})(?:st|nd|rd|th)?(?![\d:])/.exec(rest)
    const yearNumber = /\b((?:19|20)\d{2})\b/.exec(rest)
    if (index >= 0 && dayNumber) {
      const date = new Date(yearNumber ? Number(yearNumber[1]) : today.getFullYear(), index, Number(dayNumber[1]))
      // Without a year, the next time that day comes round.
      return !yearNumber && date < today ? new Date(date.getFullYear() + 1, index, date.getDate()) : date
    }
  }
  if (/\btomorrow\b/.test(lower)) return addDays(today, 1)
  if (/\byesterday\b/.test(lower)) return addDays(today, -1)
  const named = new RegExp(`\\b${weekday}`, 'i').exec(written)
  if (named) {
    const target = weekdayNames.findIndex((candidate) => candidate.startsWith(named[0].toLowerCase().slice(0, 3)))
    const ahead = (target - today.getDay() + 7) % 7
    if (/\blast\s/.test(lower)) return addDays(today, ahead === 0 ? -7 : ahead - 7)
    if (/\bnext\s/.test(lower)) return addDays(today, ahead === 0 ? 7 : ahead)
    return addDays(today, ahead)
  }
  return today
}

/** When `written` says, and how long for, from `reference`. */
export function resolveDate(written: string, reference: Date): { date: number; duration: number; allDay: boolean } {
  const allDay = !hasTime(written)
  const start = dayIn(written, reference)
  if (allDay) return { date: start.getTime(), duration: 0, allDay }
  const evening = /\btonight\b/i.test(written)
  const [first, second] = clocksIn(written)
  if (!first) return { date: start.getTime(), duration: 0, allDay: true }
  // "10:00–11:30 AM": the first time takes the second's half of the day.
  const opening = second && !first.half ? { ...first, half: second.half } : first
  const at = new Date(start.getFullYear(), start.getMonth(), start.getDate(), hours24(opening, evening), opening.minutes)
  let duration = 0
  if (second) {
    const until = new Date(start.getFullYear(), start.getMonth(), start.getDate(), hours24(second, evening), second.minutes)
    if (until > at) duration = until.getTime() - at.getTime()
  }
  return { date: at.getTime(), duration, allDay }
}

// MARK: Addresses

const name = "[A-Z][A-Za-z'’.-]*"
const streetType =
  '(?:Street|St|Avenue|Ave|Road|Rd|Boulevard|Blvd|Lane|Ln|Drive|Dr|Court|Ct|Place|Pl|Way|Terrace|Parkway|Pkwy|Highway|Hwy|Square|Sq|Circle|Cir|Trail|Close|Crescent|Row|Plaza)\\.?'
const numberedStreet = `\\d{1,6}[A-Za-z]?(?:-\\d{1,6})?\\s+(?:(?:[NSEW]|North|South|East|West)\\.?\\s+)?(?:(?:${name}|\\d{1,3}(?:st|nd|rd|th))\\s+){1,4}${streetType}(?:\\s+(?:NW|NE|SW|SE)\\b)?`
const unit = '(?:,?\\s+(?:Suite|Ste\\.?|Apt\\.?|Unit|Floor|#)\\s*[\\w-]+)?'
const region = '(?:,?\\s*[A-Z]{2}(?:\\s+\\d{5}(?:-\\d{4})?)?(?![A-Za-z])|\\s+[A-Z]{1,2}\\d[A-Z\\d]?\\s+\\d[A-Z]{2})'
const american = `${numberedStreet}${unit}(?:,\\s*${name}(?:\\s+${name}){0,3}${region}?)?`
const letter = "[\\p{Lu}][\\p{L}'’-]*"
// Not "ring" or "gade": "Spring 2026" and "Brigade 3" aren't streets.
const europeanSuffix = '(?:straat|gracht|weg|laan|plein|kade|singel|dijk|straße|strasse|gasse|platz|allee|damm|ufer|vej|gatan|vägen)'
const european = `[\\p{Lu}][\\p{L}'’-]*${europeanSuffix}\\s+\\d{1,4}[a-zA-Z]?(?![\\p{L}\\p{N}])(?:[-/]\\d{1,4})?(?:,\\s*(?:\\d{4}\\s?[A-Z]{2}|\\d{4,5})\\s+${letter}(?:\\s+${letter})?)?`
const french = `\\d{1,4}(?:\\s?(?:bis|ter))?,?\\s+(?:rue|avenue|boulevard|place|quai|chemin|allée|impasse|cours)(?:\\s+(?:de|du|des|la|le|d'|l')?\\s*${letter}){1,4},\\s*\\d{5}\\s+${letter}`
const addressPattern = new RegExp(`(?<![\\p{L}\\p{N}])(?:${american}|${european}|${french})`, 'gu')

// MARK: Phone numbers

const phonePattern = /(?<![\w+/.:-])(?:\+\d{1,3}[ \u00a0.-]?)?(?:\(\d{1,4}\)[ \u00a0]?)?\d{1,4}(?:[ \u00a0.-]\d{1,4}){1,5}(?![\w/]|[.-]\d)/g

/** Grouped the way a phone number is, not a date, a version, an address on a network or a big number. */
function isPhone(written: string): boolean {
  const digits = written.replace(/\D/g, '')
  if (digits.length < 7 || digits.length > 15) return false
  if (written.startsWith('+') || written.includes('(')) return true
  const groups = written.split(/[ \u00a0.-]/)
  if (groups.some((group) => group.length < 2) || groups[groups.length - 1].length < 3) return false
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(written)) return false
  if (/^\d{4}-\d{2}-\d{2}$/.test(written) || /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(written)) return false
  // "40 000 000": thousands, not a number to call.
  return !(/^[\d \u00a0]+$/.test(written) && groups.slice(1).every((group) => group.length === 3))
}

// MARK: Paths

const roots = 'Users|home|tmp|var|etc|opt|private|Volumes|Applications|Library|System|usr|srv|mnt|root|workspace'
/** Absolute paths under a folder that holds files (`/Users/…`, `/home/…`, `/tmp/…`), `~/…` and `file://` addresses. Not any word with a slash: an API route or a command isn't a file. */
const pathPattern = new RegExp(`(?<![\\w.~/:\\\\-])(?:file://)?(?:~|/(?:${roots}))(?:/[^\\s\`'"<>()\\[\\]{}|*,;]+)+`, 'g')

/** What Copy Path copies and the viewer opens: the path as written, a `file://` address read. Not `~` expanded: the path names a file on the gateway's machine. */
export function copiedPath(written: string): string {
  if (!written.toLowerCase().startsWith('file://')) return written
  try {
    return decodeURIComponent(new URL(written).pathname)
  } catch {
    return written.slice(7)
  }
}

/** A whole code span that's a path with a file at its end, maybe with a line number after it. */
const codePath = /^(?:~|\.{1,2})?\/?(?:[^\s`'"<>()[\]{}|*?$,;:@=\\/]+\/)*[^\s`'"<>()[\]{}|*?$,;:@=\\/]+\.[A-Za-z][A-Za-z0-9]{0,8}(?::\d+){0,2}$/

/**
 * The file a code span names, if that's what it is: Bots write paths in code more often than in words. It has
 * a folder, as `notes.md` alone could be anywhere, and doesn't start with a site. `isRelative`: it's in the Bot's
 * workspace, which only its own chat knows.
 */
export function pathInCode(code: string): { path: string; isRelative: boolean } | null {
  if (!code.includes('/') || !codePath.test(code)) return null
  const path = code.replace(/(?::\d+){1,2}$/, '')
  const isRelative = !/^[~/]/.test(path)
  if (isRelative && /^[\w-]+(?:\.[\w-]+)+\//.test(path)) return null
  return { path, isRelative }
}

// MARK: Finding

/** The line at `index`, without Markdown's marks, short enough for an event's title. */
function lineAround(index: number, text: string): string {
  const start = text.lastIndexOf('\n', index - 1) + 1
  const newline = text.indexOf('\n', index)
  let line = text.slice(start, newline === -1 ? text.length : newline).trim()
  line = line.replace(/^(?:#+|[-*+>]|\d+\.)\s+/, '').replace(/[*_`]/g, '')
  return [...line].length > 80 ? [...line].slice(0, 79).join('') + '…' : line
}

/**
 * What `text` holds, in the order it's written; each spelling once. Code, links, file lines
 * (`MEDIA:`) and widgets aren't looked in. Words such as "tomorrow" count from `reference`, when
 * the message was said.
 */
export function findDetected(text: string, reference: Date = new Date()): DetectedItem[] {
  const masked = masking(text)
  const candidates: { start: number; end: number; kind: DetectedKind }[] = []
  for (const match of masked.matchAll(addressPattern)) candidates.push({ start: match.index, end: match.index + match[0].length, kind: { type: 'address' } })
  for (const match of masked.matchAll(datePattern)) {
    if (!isDate(match[0])) continue
    candidates.push({ start: match.index, end: match.index + match[0].length, kind: { type: 'date', ...resolveDate(match[0], reference) } })
  }
  for (const match of masked.matchAll(phonePattern)) {
    if (isPhone(match[0])) candidates.push({ start: match.index, end: match.index + match[0].length, kind: { type: 'phone', number: match[0] } })
  }
  for (const match of masked.matchAll(pathPattern)) {
    // A sentence's full stop or a closing bracket after a path isn't part of it.
    let end = match.index + match[0].length
    while (end > match.index && '.,:;!?)]}\'"'.includes(masked[end - 1])) end--
    if (end - match.index > 2) candidates.push({ start: match.index, end, kind: { type: 'path', path: text.slice(match.index, end) } })
  }
  // Earliest first and, where two start together, the longer; one never inside another.
  candidates.sort((a, b) => a.start - b.start || b.end - a.end)
  const found: DetectedItem[] = []
  const seen = new Set<string>()
  let reached = 0
  for (const candidate of candidates) {
    if (candidate.start < reached) continue
    const written = text.slice(candidate.start, candidate.end).trim()
    if ([...written].length < 3 || seen.has(written)) continue
    seen.add(written)
    reached = candidate.end
    found.push({ text: written, kind: candidate.kind, line: lineAround(candidate.start, text) })
  }
  return found
}

const kept = new Map<string, DetectedItem[]>()

/** `findDetected`, remembered by the words and when they were said: a chat's rows draw again on every change. */
export function detected(text: string, said: number | null): DetectedItem[] {
  const key = `${said ?? ''}\n${text}`
  const cached = kept.get(key)
  if (cached) return cached
  const items = findDetected(text, said === null ? new Date() : new Date(said))
  kept.set(key, items)
  if (kept.size > 500) kept.delete(kept.keys().next().value as string)
  return items
}

// MARK: Marking

/** Not part of a longer word or path: `/var/log/hermes` inside `/var/log/hermes/gateway.log`, or `555` inside `5550`. A full stop or dash after it counts only when more follows. */
function isWhole(text: string, start: number, end: number): boolean {
  const joins = (character: string | undefined) => character !== undefined && /[\p{L}\p{N}_/~\\]/u.test(character)
  if (joins(text[start - 1])) return false
  const next = text[end]
  if (next === undefined) return true
  if (joins(next)) return false
  if (next === '.' || next === '-') return !joins(text[end + 1])
  return true
}

export interface DetectedPart {
  text: string
  /** The item's index in the message's list, for the words that say one. */
  item: number | null
}

/** `text` split where it says one of `items`. Longest first, so a folder or a day doesn't take the start of a path or a date with a time that names it. */
export function detectedParts(text: string, items: readonly DetectedItem[]): DetectedPart[] {
  if (items.length === 0 || text.trim() === '') return [{ text, item: null }]
  const spellings = items.flatMap((item, index) => [...new Set([item.text, item.text.replaceAll('\n', ' ')])].map((spelling) => ({ spelling, index })))
  spellings.sort((a, b) => b.spelling.length - a.spelling.length)
  const taken: { start: number; end: number; item: number }[] = []
  for (const { spelling, index } of spellings) {
    let from = 0
    for (;;) {
      const start = text.indexOf(spelling, from)
      if (start === -1) break
      const end = start + spelling.length
      from = end
      if (taken.some((range) => start < range.end && end > range.start) || !isWhole(text, start, end)) continue
      taken.push({ start, end, item: index })
    }
  }
  if (taken.length === 0) return [{ text, item: null }]
  taken.sort((a, b) => a.start - b.start)
  const parts: DetectedPart[] = []
  let last = 0
  for (const range of taken) {
    if (range.start > last) parts.push({ text: text.slice(last, range.start), item: null })
    parts.push({ text: text.slice(range.start, range.end), item: range.item })
    last = range.end
  }
  if (last < text.length) parts.push({ text: text.slice(last), item: null })
  return parts
}

// MARK: Calendar

/** The event a date in a message makes: the line it's on for a title, an hour long unless the words gave a length, or the whole day when they named no time. */
export interface DetectedEvent {
  title: string
  start: Date
  end: Date
  allDay: boolean
}

export function detectedEvent(item: DetectedItem): DetectedEvent | null {
  if (item.kind.type !== 'date') return null
  const title = item.line === '' ? item.text : item.line
  const { date, duration, allDay } = item.kind
  if (allDay) {
    const start = startOfDay(new Date(date))
    return { title, start, end: addDays(start, Math.max(1, Math.ceil(duration / 86_400_000))), allDay }
  }
  return { title, start: new Date(date), end: new Date(date + (duration > 0 ? duration : 3_600_000)), allDay }
}

const two = (value: number) => String(value).padStart(2, '0')
/** In UTC, which a calendar shows in your own time zone. */
const stamp = (date: Date) => `${date.getUTCFullYear()}${two(date.getUTCMonth() + 1)}${two(date.getUTCDate())}T${two(date.getUTCHours())}${two(date.getUTCMinutes())}${two(date.getUTCSeconds())}Z`
const dayStamp = (date: Date) => `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}`
const escaped = (text: string) => text.replaceAll('\\', '\\\\').replaceAll(';', '\\;').replaceAll(',', '\\,').replaceAll('\n', '\\n')

/** An iCalendar file of the event, which a calendar app opens to add it. */
export function calendarFile(event: DetectedEvent, now: Date, uid: string = crypto.randomUUID()): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Usual Bot//EN', 'BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${stamp(now)}`]
  if (event.allDay) lines.push(`DTSTART;VALUE=DATE:${dayStamp(event.start)}`, `DTEND;VALUE=DATE:${dayStamp(event.end)}`)
  else lines.push(`DTSTART:${stamp(event.start)}`, `DTEND:${stamp(event.end)}`)
  lines.push(`SUMMARY:${escaped(event.title)}`, 'END:VEVENT', 'END:VCALENDAR')
  return lines.join('\r\n') + '\r\n'
}

/** Where Open in Maps goes: Apple Maps, which opens the Maps app on Apple devices and its web map elsewhere. */
export function mapsURL(address: string): string {
  return `https://maps.apple.com/?q=${encodeURIComponent(address.replaceAll('\n', ', '))}`
}

/** A number as a `tel:` address takes it. */
export function dialled(number: string): string {
  return number.replace(/[^\d+]/g, '')
}
