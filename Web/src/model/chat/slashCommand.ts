/**
 * Port of HermesKit/Chat/ChatThread+Commands.swift's catalog: `SlashCommand`, what's left out of the
 * menu, and reading `commands.catalog`. Running one is `ChatThread`'s (`threadCommands.ts`).
 */
import { field, isObject, str } from '@/gateway/json'

/** A skill or command the `/` menu offers. */
export interface SlashCommand {
  /** With its slash, e.g. `/web-research`. */
  name: string
  description: string
  /** `skill` loads one of the Bot's skills for the message after it; `command` is a quick, plugin or built-in command. */
  kind: 'skill' | 'command'
}

/**
 * Hermes built-ins left out of the menu although the official app offers them: they would switch,
 * rename or split the Bot's one chat (which the app finds by its title), or style a terminal.
 */
export const notInMessenger = new Set([
  '/new',
  '/resume',
  '/sessions',
  '/branch',
  '/title',
  '/handoff',
  '/import',
  '/profile',
  '/skin',
  '/pet',
  '/hatch',
  '/palette',
  '/timestamps',
  '/suggestions'
])

/** `notInMessenger` and their Hermes aliases, which the catalog doesn't list. */
export const typedNotInMessenger = new Set([...notInMessenger, '/reset', '/fork', '/set-home', '/generate-pet', '/ts', '/suggest'])

/**
 * What to say instead of sending one of `typedNotInMessenger`. Sent as a message, the gateway's
 * messaging pipeline would run it on the Bot Chat; `/new` and `/reset` even ask to confirm with an
 * `/approve` that never reaches the prompt from the Webapp.
 */
export function leftOutNotice(text: string): string | null {
  if (!text.startsWith('/')) return null
  const name = text.split(/\s/)[0].toLowerCase()
  if (!typedNotInMessenger.has(name)) return null
  return `${name} doesn’t work here: it’s one chat per Bot. Nothing was sent.`
}

/** The menu: the Bot's skills, its quick and plugin commands, and Hermes's built-ins that make sense here. */
export function parseCommands(catalog: unknown): SlashCommand[] {
  const pairs = field(catalog, 'pairs')
  if (!Array.isArray(pairs)) return []
  const skillTable = field(catalog, 'skills')
  const skills = new Set(isObject(skillTable) ? Object.keys(skillTable) : [])
  // `commands` describes the registry's built-ins: those with a `desktop` reason are terminal-only,
  // settings or advanced in the official app, so they stay out here too.
  const registryTable = field(catalog, 'commands')
  const registry = isObject(registryTable) ? registryTable : {}
  const seen = new Set<string>()
  const listed = pairs.flatMap((pair): SlashCommand[] => {
    if (!Array.isArray(pair)) return []
    const name = str(pair[0])
    if (name === undefined || !name.startsWith('/') || seen.has(name)) return []
    seen.add(name)
    const description = str(pair[1]) ?? ''
    if (skills.has(name)) return [{ name, description, kind: 'skill' }]
    if (name in registry && (str(field(registry[name], 'desktop')) !== undefined || notInMessenger.has(name))) return []
    return [{ name, description, kind: 'command' }]
  })
  // Hermes lists `/restart` only for messaging apps' chats; Usual Bot runs it itself (`threadRestart.ts`).
  if (!('/restart' in registry) || listed.some((command) => command.name === '/restart')) return listed
  return [...listed, { name: '/restart', description: 'Restart Hermes', kind: 'command' }]
}

/** The menu command a message starts with, if any. */
export function commandIn(text: string, commands: SlashCommand[]): SlashCommand | null {
  if (!text.startsWith('/')) return null
  const name = text.split(/\s/)[0].toLowerCase()
  return commands.find((command) => command.name.toLowerCase() === name) ?? null
}
