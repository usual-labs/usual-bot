/**
 * What a notice in a chat shows: one short line, and what its Show More opens. Hermes writes its notices
 * for a terminal, whole paragraphs with raw errors and commands in them, and only as text: the ones people
 * meet are told by their wording. One whose wording is new, or changed, folds as it is, so none fills the chat.
 *
 * Worked out as a notice is drawn, not as it comes, so what the offline copy holds reads the same.
 */
import { profileOf, type Contact } from '@/model/contact'
import { parseHelperReport, parseProcessReport } from '@/model/chat/resultReports'
import type { Content, TranscriptItem } from '@/model/chat/transcriptItem'

export type NoticeContent = Extract<Content, { kind: 'notice' }>

export interface NoticeMore {
  /** A name and what goes with it, such as a plugin and its versions. `isCode`: the value is a version. */
  rows: { name: string; value: string; isCode: boolean }[]
  /** Under the rows. */
  paragraphs: string[]
  /** What the main Bot can do about it: the button, and what it asks. */
  ask: { label: string; request: string } | null
}

export interface NoticeWords {
  line: string
  /** Absent when the line says it all. */
  more: NoticeMore | null
}

/** About a line on the Mac and three on the iPhone: what's longer goes behind Show More. */
const longest = 120

const more = (parts: Partial<NoticeMore>): NoticeMore => ({ rows: [], paragraphs: [], ask: null, ...parts })

export function noticeWords({ text, detail }: Pick<NoticeContent, 'text' | 'detail'>): NoticeWords {
  const known = updatesWords(text) ?? pluginWords(text) ?? fallbackWords(text) ?? memoryWords(text)
  if (known) return known
  if (detail !== undefined) {
    // The prune question (`hermes_cli/prune_advisor.py`): its commands are in the detail too.
    const disk = /^⚠\uFE0F? Low disk \((.+?) free\)/.exec(text)
    return { line: disk ? `Low disk space on the gateway: ${disk[1]} free` : text, more: more({ paragraphs: paragraphsOf(detail) }) }
  }
  if (text.length <= longest && !text.includes('\n')) return { line: text, more: null }
  // Ours, with the error after it: "Couldn’t react: …", "Forge couldn’t answer: …".
  const failed = /^((?:Couldn’t|Didn’t|The gateway couldn’t|The reply wasn’t) [^:\n]{1,100}|[^:\n]{1,100} (?:couldn’t answer|stopped|was put off|didn’t run)): ([\s\S]+)$/.exec(text)
  if (failed) return { line: failed[1], more: more({ paragraphs: paragraphsOf(failed[2]) }) }
  // Credit and limit lines: what happened, then what to do, between dots (`agent/credits_tracker.py`).
  const credit = /^[✕•⚠]\uFE0F? ([^·\n]{1,100}) · /.exec(text)
  if (credit) return { line: credit[1], more: more({ paragraphs: [text.replace(marks, '')] }) }
  if (/^(You (connected|chose) |The room picked )|( joined| left) the room$| handed off to /.test(text)) return { line: text, more: null }
  return { line: 'Message from Hermes', more: more({ paragraphs: paragraphsOf(text) }) }
}

/** `request` as it goes to the main Bot, which has to know whose plugin or memory it is. */
export function noticeRequest(request: string, bot: Contact | null): string {
  return bot ? `${request}\n\nThis is about ${bot.name} (Hermes profile \`${profileOf(bot)}\`).` : request
}

/** The mark a notice starts with. */
const marks = /^[✓✕•⚠✅]\uFE0F?\s*/u

const paragraphsOf = (text: string) =>
  text
    .split(/\n{2,}/)
    .map((part) => part.trim())
    .filter(Boolean)

// MARK: - Plugin updates (`hermes_cli/plugins_cadence.py`)

interface PluginUpdate {
  name: string
  from?: string
  to?: string
}

const updatesStart = '✓ Plugins updated automatically: '
const updatesEnd = '. Turn this off with `hermes plugins auto-update off`.'

function pluginUpdates(text: string): PluginUpdate[] | null {
  if (!text.startsWith(updatesStart) || !text.endsWith(updatesEnd)) return null
  const found = text
    .slice(updatesStart.length, -updatesEnd.length)
    .split(', ')
    .map((part): PluginUpdate => {
      const versions = /^(.+) \((\S+) → (\S+)\)$/.exec(part)
      return versions ? { name: versions[1], from: versions[2], to: versions[3] } : { name: part }
    })
  return found.every(({ name }) => name !== '') ? found : null
}

function updatesWords(text: string): NoticeWords | null {
  const updates = pluginUpdates(text)
  if (!updates) return null
  return {
    line: updates.length === 1 ? `✓ ${updates[0].name} updated` : `✓ ${updates.length} plugins updated`,
    more: more({
      rows: updates.map(({ name, from, to }) => ({ name, value: from && to ? `${from} → ${to}` : 'Updated', isCode: Boolean(from && to) })),
      paragraphs: ['Hermes updates plugins by itself.'],
      ask: { label: 'Ask Main Bot to Turn This Off', request: 'Turn off automatic plugin updates (`hermes plugins auto-update off`).' }
    })
  }
}

/** Hidden in the chat, so two updates with only these between them look like two in a row. */
function isPassedOver({ content }: TranscriptItem): boolean {
  if (content.kind === 'result') return parseProcessReport(content.detail) !== null || parseHelperReport(content.detail) !== null
  return content.kind === 'activity' || content.kind === 'progress' || content.kind === 'approvals'
}

/**
 * `items` with updates in a row as one notice, where the first was: each plugin once, from its oldest
 * version to its newest, in Hermes's own wording. The same list when there are none to join.
 */
export function joinPluginUpdates(items: readonly TranscriptItem[]): readonly TranscriptItem[] {
  let joined: TranscriptItem[] | null = null
  /** The place of the notice the next one joins, in what's returned. */
  let open: number | null = null
  items.forEach((item, index) => {
    const updates = item.content.kind === 'notice' ? pluginUpdates(item.content.text) : null
    const into = open === null ? null : (joined ?? items)[open]
    if (updates && into?.content.kind === 'notice' && open !== null) {
      joined ??= items.slice(0, index)
      joined[open] = { ...into, content: { kind: 'notice', text: updatesText([...(pluginUpdates(into.content.text) ?? []), ...updates]) } }
      return
    }
    if (updates) open = joined?.length ?? index
    else if (!isPassedOver(item)) open = null
    joined?.push(item)
  })
  return joined ?? items
}

function updatesText(updates: PluginUpdate[]): string {
  const byName = new Map<string, PluginUpdate>()
  for (const update of updates) {
    const before = byName.get(update.name)
    byName.set(update.name, before ? { name: update.name, from: before.from ?? update.from, to: update.to ?? before.to } : update)
  }
  return updatesStart + [...byName.values()].map(({ name, from, to }) => (from && to ? `${name} (${from} → ${to})` : name)).join(', ') + updatesEnd
}

// MARK: - Hermes's other notices

function pluginWords(text: string): NoticeWords | null {
  const update = /^Plugin update for (\S+) (needs your review|needs a newer Hermes|could not be applied automatically)[;.] [\s\S]*?\(([\s\S]*)\)$/.exec(text)
  if (update) {
    const [, name, outcome, detail] = update
    const said = paragraphsOf(detail)
    const saying = detail.trim() ? ` Hermes says: ${detail.trim()}` : ''
    if (outcome === 'needs a newer Hermes') return { line: `The ${name} plugin’s update needs a newer Hermes`, more: more({ paragraphs: ['Update Hermes, and it updates by itself.', ...said] }) }
    if (outcome === 'needs your review') {
      return {
        line: `The ${name} plugin’s update needs your review`,
        more: more({ paragraphs: ['Nothing was changed.', ...said], ask: { label: 'Ask Main Bot to Review It', request: `The ${name} plugin has an update that needs my review.${saying} Tell me what it changes and whether it’s safe, and ask me before you update it.` } })
      }
    }
    return { line: `The ${name} plugin couldn’t update`, more: more({ paragraphs: said, ask: { label: 'Ask Main Bot to Fix It', request: `The ${name} plugin couldn’t update by itself.${saying} Find out why and fix it.` } }) }
  }
  // `agent/agent_init_plugin_deps.py`
  const broken = /^⚠\uFE0F? Plugin '(.+?)' (?:is enabled but failed to load|is loaded but will fail when used): .*?\(([^()]+)\)\. Run/s.exec(text)
  if (!broken) return null
  const [, name, missing] = broken
  return {
    line: `The ${name} plugin isn’t working`,
    more: more({
      paragraphs: [`It’s missing parts it needs: ${missing}.`],
      ask: { label: 'Ask Main Bot to Fix It', request: `The ${name} plugin isn’t working: its Python dependencies are missing (${missing}). Hermes says to run \`hermes pm repair\`, then restart. Fix it, and restart last: this chat drops for a moment.` }
    })
  }
}

/** `agent/chat_completion_helpers.py`: which model answers instead, and the provider's words for why. */
function fallbackWords(text: string): NoticeWords | null {
  const found = /^⚠\uFE0F? Model fallback: (.+?) via \S+ could not respond \(([\s\S]*)\); using (.+?) via \S+?\.(?: Primary retry [\s\S]*)?$/.exec(text)
  if (!found) return null
  const [, usual, reason, now] = found
  const colon = reason.indexOf(': ')
  const label = colon < 0 ? reason : reason.slice(0, colon)
  return {
    line: `${now} is answering instead`,
    more: more({
      rows: [
        { name: 'Usual model', value: usual, isCode: false },
        { name: 'Why', value: label.charAt(0).toUpperCase() + label.slice(1), isCode: false }
      ],
      paragraphs: colon < 0 ? [] : [reason.slice(colon + 2)]
    })
  }
}

/** `hermes_cli/memory_provider_migration.py`. Its warnings all leave the provider off, each for its own reason. */
function memoryWords(text: string): NoticeWords | null {
  const found = /^\s*([✓⚠])\uFE0F? Memory provider '(.+?)' ([\s\S]+)$/.exec(text)
  if (!found) return null
  const [, mark, name, rest] = found
  if (mark === '✓') return { line: `✓ ${name} memory is a plugin now`, more: more({ paragraphs: paragraphsOf(text.trim().replace(marks, '')) }) }
  const notAllowed = rest.startsWith('is not installed') && rest.includes('allow_lazy_installs is off')
  return {
    line: `${name} memory is off`,
    more: more({
      paragraphs: notAllowed ? ['Its plugin isn’t installed, and Hermes isn’t allowed to install it by itself.'] : paragraphsOf(text.trim().replace(marks, '')),
      ask: { label: notAllowed ? 'Ask Main Bot to Install It' : 'Ask Main Bot to Fix It', request: `Memory is off. Hermes says: ${text.trim().replace(marks, '')}\n\nGet it working again.` }
    })
  }
}
