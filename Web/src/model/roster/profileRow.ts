/**
 * Port of HermesKit/Roster/ProfileRow.swift.
 *
 * One row of `profiles.list`: a Hermes profile plus its "Bot Chat" summary. Reading is lenient
 * field by field, so one odd value never empties the whole roster.
 */
import { type Contact, makeContact } from '@/model/contact'
import { gatewayTurnPreview } from '@/model/chat/gatewayTurn'
import { isSilenceMarker } from '@/model/chat/silence'
import { widgetSentWords } from '@/model/chat/widgetDirective'
import { type PauseCopy, parsePauseCopy } from '@/model/bots/pauseCopy'

/** The desktop's per-Bot presentation settings, stored in `profile.yaml` under `ui_meta['hermes-bots']`. */
export interface BotMeta {
  title?: string
  color?: string
  hidden?: boolean
  pinned?: boolean
  /** `photo` for an uploaded or generated picture, `shape` for one of the app's drawn faces. */
  imageKind?: string
  /** The sidebar section this Bot is filed under. The name rides along so another client that has never seen the section can rebuild it. */
  sectionId?: string
  sectionName?: string
}

/** The profile's one long-lived conversation, titled exactly "Bot Chat". */
export interface SessionSummary {
  id: string
  resolvedId?: string
  preview?: string
  /** Unix seconds. */
  lastActive?: number
  messageCount?: number
}

export interface ProfileRow {
  name: string
  displayName?: string
  description?: string
  model?: string
  provider?: string
  skillCount?: number
  bot?: BotMeta
  /** The revision of each `ui_meta` namespace; `hermes-bots` is the Bot Mode settings. */
  uiMetaRevisions?: Record<string, number>
  /** Whether the profile has an `avatar` asset (read with `profiles.get_asset`). */
  hasAvatar?: boolean
  canonicalSession?: SessionSummary
  /** The names this profile had before `hermes profile rename` (or the dashboard) renamed it. */
  previousNames: string[]
  /** Usual Bot's copy of the Bot's pause, in `ui_meta['usual-bot']` (`pauseCopy.ts`). */
  pause?: PauseCopy
}

type JSONObject = Record<string, unknown>

const isObject = (value: unknown): value is JSONObject => typeof value === 'object' && value !== null && !Array.isArray(value)
const str = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined)
const bool = (value: unknown): boolean | undefined => (typeof value === 'boolean' ? value : undefined)
const num = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)
const int = (value: unknown): number | undefined => {
  const n = num(value)
  return n !== undefined && Number.isInteger(n) ? n : undefined
}

/** Hidden from the sidebar, here or in the official app. Hermes keeps it in `profile.yaml`, where the push plugin reads it too. */
export function isHiddenRow(row: ProfileRow): boolean {
  return row.bot?.hidden === true
}

/** Reads one `profiles.list` row; `null` without a name, the only field a row can't do without. */
export function parseProfileRow(value: unknown): ProfileRow | null {
  if (!isObject(value)) return null
  const name = str(value.name)
  if (name === undefined) return null
  const meta = isObject(value.ui_meta) ? value.ui_meta['hermes-bots'] : undefined
  const revisions = isObject(value.ui_meta_revisions)
    ? Object.fromEntries(Object.entries(value.ui_meta_revisions).flatMap(([key, revision]) => (int(revision) === undefined ? [] : [[key, int(revision)!]])))
    : undefined
  return {
    name,
    displayName: str(value.display_name),
    description: str(value.description),
    model: str(value.model),
    provider: str(value.provider),
    skillCount: int(value.skill_count),
    bot: isObject(meta) ? parseBotMeta(meta) : undefined,
    uiMetaRevisions: revisions,
    hasAvatar: bool(value.has_avatar),
    canonicalSession: parseSession(value.canonical_session),
    previousNames: Array.isArray(value.previous_names) ? value.previous_names.filter((item): item is string => typeof item === 'string') : [],
    pause: parsePauseCopy(value.ui_meta)
  }
}

function parseBotMeta(meta: JSONObject): BotMeta {
  return {
    title: str(meta.title),
    color: str(meta.color),
    hidden: bool(meta.hidden),
    pinned: bool(meta.pinned),
    imageKind: str(meta.imageKind),
    sectionId: str(meta.sectionId),
    sectionName: str(meta.sectionName)
  }
}

function parseSession(value: unknown): SessionSummary | undefined {
  if (!isObject(value)) return undefined
  const id = str(value.id)
  if (id === undefined) return undefined
  return { id, resolvedId: str(value.resolved_id), preview: str(value.preview), lastActive: num(value.last_active), messageCount: int(value.message_count) }
}

/** `profiles.list`'s rows; an answer without a list is no roster at all. */
export function parseProfileList(result: unknown): ProfileRow[] | null {
  if (!isObject(result) || !Array.isArray(result.profiles)) return null
  return result.profiles.map(parseProfileRow).filter((row): row is ProfileRow => row !== null)
}

const nonBlank = (text: string | undefined) => {
  const trimmed = text?.trim()
  return trimmed ? trimmed : undefined
}

/** A Bot for a profile, hidden or not (`isHiddenRow`). */
export function contactFromProfile(row: ProfileRow): Contact {
  const name = nonBlank(row.bot?.title) ?? nonBlank(row.displayName)
  const chat = row.canonicalSession
  const preview = nonBlank(chat?.preview === undefined ? undefined : plainPreview(chat.preview)) ?? nonBlank(row.description)
  return makeContact({
    id: row.name,
    name: name ?? friendlyName(row.name),
    tint: row.bot?.color,
    preview,
    lastActive: chat?.lastActive !== undefined && chat.lastActive > 0 ? chat.lastActive * 1000 : undefined,
    isPinned: row.bot?.pinned ?? false,
    chatId: chat ? (chat.resolvedId ?? chat.id) : undefined,
    details: {
      profile: row.name,
      description: nonBlank(row.description),
      model: nonBlank(row.model),
      provider: nonBlank(row.provider),
      skillCount: row.skillCount
    },
    picture: row.hasAvatar === true ? { revision: row.uiMetaRevisions?.['hermes-bots'] ?? 0, isPhoto: row.bot?.imageKind === 'photo' } : undefined,
    sectionId: nonBlank(row.bot?.sectionId),
    sectionName: nonBlank(row.bot?.sectionName)
  })
}

/**
 * Previews are the start of the last message, usually Markdown, cut at 80 characters by the
 * gateway (so bold or code can be left unclosed). The list shows them as plain text.
 */
export function plainPreview(text: string): string {
  const note = gatewayTurnPreview(text)
  if (note !== null) return note
  // The Bot chose not to reply: no words, so the row falls back to the Bot's description.
  if (isSilenceMarker(text)) return ''
  // A widget line, whole or cut short by the gateway, isn't words to read.
  const words = text.replace(/::preview\{[^}]*\}?/g, '')
  if (words !== text && words.trim() === '') return widgetSentWords
  // Hermes's `tts_<date>…` or Fish Audio's `fish-<hex>` (`isSpeechFile`).
  const speech = /(MEDIA:)?[`"']?(\/|~\/)\S*(tts_\d|fish-[0-9a-f])/.exec(words)
  if (speech) {
    // A Bot naming the voice file it made; often cut short, so the name can't be checked.
    const label = words.slice(0, speech.index).trim()
    if (label === '' || label.endsWith(':')) return 'Voice memo'
  }
  let plain = inlineMarkdownToText(closingCutLink(words))
  for (const marker of ['**', '__', '~~', '`']) plain = plain.split(marker).join('')
  const trimmed = plain.trim().replace(/^[#>]+/, '')
  return trimmed.split(/\s+/).filter(Boolean).join(' ')
}

/**
 * A link the gateway's cut left open in its address, as just its words: Markdown can't read it, so
 * the row would show the brackets and the address. A cut in its words is left alone: a lone `[` may
 * be the message's own.
 */
function closingCutLink(text: string): string {
  const cut = text.endsWith('...') ? '...' : ''
  const match = /\[([^[\]\n]*)\]\([^()\s]*$/.exec(text)
  return match ? text.slice(0, match.index) + match[1] + cut : text
}

/**
 * Inline Markdown as the words it shows, the part of `AttributedString(markdown:)` with
 * `inlineOnlyPreservingWhitespace` the previews rely on: links and images keep their words,
 * emphasis and code lose their marks, escapes their backslash.
 */
function inlineMarkdownToText(text: string): string {
  return text
    .replace(/!\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, '$1')
    .replace(/<((?:https?|mailto):[^>\s]+)>/g, '$1')
    .replace(/(\*{1,3}|_{1,3})(?=\S)([^*_\n]*?\S)\1/g, '$2')
    .replace(/\\([\\`*_{}[\]()#+\-.!>~|])/g, '$1')
}

/**
 * The name an untitled profile shows, matching the official app: the primary profile, literally
 * called `default`, is "Hermes"; others read as words, so `job-scout` becomes "Job Scout".
 */
export function friendlyName(profile: string): string {
  if (profile.toLowerCase() === 'default') return 'Hermes'
  const words = profile.split(/[-_]/).filter(Boolean)
  if (words.length === 0) return profile
  return words.map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
}
