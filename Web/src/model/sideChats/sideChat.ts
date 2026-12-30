/**
 * A side chat: a copy of a Bot's main chat that goes its own way, so it knows what the main one knows. Hermes
 * keeps it as a hidden session, and its title is how every device finds it again. Hermes refuses two sessions
 * with one title, so each has a tag of its own.
 */
import type { HistoryMessage } from '@/model/chat/transcriptItem'

export interface SideChat {
  /** `sideChatId` of its stored session: what drafts, tabs and chats know it by. */
  id: string
  /** The Bot, by contact ID. */
  bot: string
  /** Empty until something was said in it. */
  name: string
  tag: string
  /** By the gateway's clock (ms): what the main chat said comes before it. */
  startedAt: number
  /** When something was last said in it (ms); absent when nothing was. */
  lastActive?: number
  /** Its newest reply. */
  line?: string
  /** When its summary went to the main chat, from this device (ms). */
  addedAt?: number
}

const prefix = 'side:'

export const sideChatId = (session: string) => prefix + session
export const isSideChatId = (id: string) => id.startsWith(prefix)
export const sessionOfSideChat = (id: string) => id.slice(prefix.length)

/** What every side chat's title starts with, and so what a search for them asks for. */
export const sideTitlePrefix = 'Side chat '

export const sideTitle = (tag: string, name: string) => `${sideTitlePrefix}${tag}${name ? `: ${name}` : ''}`

export function parseSideTitle(title: string): { tag: string; name: string } | null {
  const found = /^Side chat ([0-9a-f]{8})(?:: (.+))?$/.exec(title)
  return found ? { tag: found[1], name: found[2] ?? '' } : null
}

const nameLimit = 40

/** A name from the first words of a message, without what it quotes. */
export function sideChatName(text: string): string {
  const own = text.split('\n').filter((line) => !line.startsWith('>'))
  const flat = own.join(' ').replace(/[*_`#]+/g, '').replace(/\s+/g, ' ').trim()
  const characters = [...flat]
  if (characters.length <= nameLimit) return flat
  const cut = characters.slice(0, nameLimit).join('')
  const space = cut.lastIndexOf(' ')
  return `${cut.slice(0, space > nameLimit / 2 ? space : undefined).trimEnd()}…`
}

export const shownName = (chat: Pick<SideChat, 'name'> | null | undefined) => chat?.name || 'Side Chat'

/** What was said in a side chat, without the main chat's messages it started from: those keep their own times. */
export function saidSince(history: HistoryMessage[], startedAt: number): HistoryMessage[] {
  const first = history.findIndex((message) => message.timestamp !== undefined && message.timestamp * 1000 >= startedAt)
  return first < 0 ? [] : history.slice(first)
}

/** Asks for the summary Add to Main Chat sends. */
export const summaryPrompt =
  'Sum up this side chat for our main chat, in a few short sentences: what we looked at, what we decided and what’s left to do. Only what was said in this side chat, not what came before it. Write just the summary, as I’ll send it to the main chat.'

export const addedMessage = (chat: Pick<SideChat, 'name'>, summary: string) => `From our side chat “${shownName(chat)}”, so you know:\n\n${summary}`
