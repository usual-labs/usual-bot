/**
 * Port of UsualUI/Thread/SlashMenu.swift (`SlashCommands.matching`, `Suggestion`), the menu half of
 * UsualUI/Thread/MessageBox.swift (`slashWord`, `commandSuggestions`, `mentionQuery`,
 * `suggestions`, the completions) and `RoomSkills` from UsualUI/Room/RoomInfo.swift.
 *
 * What the message box offers above itself while you type: skills and commands after a `/`, room
 * members after an `@`. Ranking is Hermes's own (`rankSlashItems`), so a query sorts the same as in
 * the official app; the rules for when the menu shows are the Mac's.
 */
import { completionToApplyOnSubmit } from '@vendor/hermes/slash-input'
import { rankSlashItems } from '@vendor/hermes/slash-score'
import type { Contact } from '@/model/contact'
import type { SlashCommand } from '@/model/chat/slashCommand'

/** Someone you can @mention in a room. */
export interface Mention {
  /** The handle the gateway routes by. */
  id: string
  name: string
  /** The member's Bot on this gateway, for its face; `null` for one that isn't here. */
  contact: Contact | null
}

/** Something the message box's menu offers: a skill or command after `/`, or a room member after `@`. */
export type Suggestion = { kind: 'command'; command: SlashCommand } | { kind: 'mention'; mention: Mention }

export function suggestionId(item: Suggestion): string {
  return item.kind === 'command' ? item.command.name : '@' + item.mention.id
}

/**
 * The text the menus read. A Return can add its newline before the box submits; the menu ignores
 * it so that Return still picks the highlighted row.
 */
export function menuText(text: string): string {
  return text.replace(/\n+$/, '')
}

/**
 * The name typed after a `/` that starts the last word: at the start of the message it's a command
 * or skill to run; later on, one named in your text, which goes as you wrote it (as in the official
 * app). `null` once a space ends the word, or for paths (`/usr/bin`).
 */
export function slashWord(text: string): string | null {
  const words = text.split(/\s/)
  const word = words[words.length - 1]
  if (!word.startsWith('/')) return null
  const name = word.slice(1)
  return /^[\p{L}\p{N}_-]*$/u.test(name) ? name : null
}

/** The skills and commands matching what's typed after `/`: names first, then descriptions (Hermes's ranking). */
export function matchingCommands(list: readonly SlashCommand[], query: string): SlashCommand[] {
  return rankSlashItems([...list], query, (command) => ({ id: command.name.slice(1), description: command.description }))
}

/** What the `/` menu offers for `text`; nothing once the one match is typed in full. */
export function commandSuggestions(list: readonly SlashCommand[] | null, text: string): SlashCommand[] {
  if (!list) return []
  const query = slashWord(menuText(text))
  if (query === null) return []
  const matches = matchingCommands(list, query)
  return matches.length === 1 && matches[0].name.toLowerCase() === '/' + query.toLowerCase() ? [] : matches
}

/** Puts the picked name in place of the `/word` being typed, with a space to type on after. */
export function completeCommand(text: string, command: SlashCommand): string {
  const shown = menuText(text)
  const typed = (slashWord(shown)?.length ?? 0) + 1
  return shown.slice(0, shown.length - typed) + command.name + ' '
}

/** The word being typed, when it starts with `@`, lower-cased and without the `@`. */
export function mentionQuery(text: string, mentions: readonly Mention[]): string | null {
  if (mentions.length === 0) return null
  const words = menuText(text).split(' ')
  const last = words[words.length - 1]
  return last.startsWith('@') ? last.slice(1).toLowerCase() : null
}

export function mentionSuggestions(mentions: readonly Mention[], text: string): Mention[] {
  const query = mentionQuery(text, mentions)
  if (query === null) return []
  if (query === '') return [...mentions]
  return mentions.filter((mention) => mention.id.toLowerCase().startsWith(query) || mention.name.toLowerCase().startsWith(query))
}

export function completeMention(text: string, mention: Mention): string {
  const words = menuText(text).split(' ')
  words[words.length - 1] = '@' + mention.id
  return words.join(' ') + ' '
}

/** The `/` menu's matches, else the `@` menu's; nothing while Escape closed it for this text. */
export function menuFor(text: string, options: { commands: readonly SlashCommand[] | null; mentions: readonly Mention[]; dismissedText: string | null }): Suggestion[] {
  if (menuText(text) === options.dismissedText) return []
  const commands = commandSuggestions(options.commands, text)
  if (commands.length > 0) return commands.map((command) => ({ kind: 'command', command }))
  return mentionSuggestions(options.mentions, text).map((mention) => ({ kind: 'mention', mention }))
}

/** The box's text once `item` is picked. */
export function complete(text: string, item: Suggestion): string {
  return item.kind === 'command' ? completeCommand(text, item.command) : completeMention(text, item.mention)
}

/**
 * Whether Return should pick `item` rather than send. A pick that only adds the trailing space to a
 * name already typed in full doesn't swallow the Return (Hermes's `completionToApplyOnSubmit`), so
 * `/status` then Return runs it even while `/statusline` is still offered.
 */
export function returnPicks(text: string, item: Suggestion): boolean {
  if (item.kind === 'mention') return true
  const shown = menuText(text)
  const start = shown.length - ((slashWord(shown)?.length ?? 0) + 1)
  return completionToApplyOnSubmit(shown, item.command.name + ' ', start) !== null
}

/**
 * A room's `/` menu: every member's switched-on skills, named with the members that have them. A
 * room message is text to its members, so a picked skill goes into your words as `/name` for them to
 * use; commands, which run on one Bot's own chat, aren't offered here.
 */
export function roomSkillCommands(lists: ReadonlyArray<{ member: { name: string }; skills: ReadonlyArray<{ name: string; description: string; enabled: boolean }> }>): SlashCommand[] {
  const owners = new Map<string, string[]>()
  const descriptions = new Map<string, string>()
  for (const { member, skills } of lists) {
    for (const skill of skills) {
      if (!skill.enabled) continue
      owners.set(skill.name, [...(owners.get(skill.name) ?? []), member.name])
      if (!descriptions.has(skill.name)) descriptions.set(skill.name, skill.description)
    }
  }
  return [...owners].map(([name, who]) => {
    const names = who.join(', ')
    const description = descriptions.get(name) ?? ''
    return { name: '/' + name, description: description === '' ? names : `${names} · ${description}`, kind: 'skill' as const }
  })
}
