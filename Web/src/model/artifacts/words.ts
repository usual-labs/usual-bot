/** What both apps say about artifacts, and when one was made or changed. */
import type { Artifact, PageFailure } from '@/model/artifacts/artifact'

export const artifactWords = {
  /** What a page is told when it asks for its data and can't have it, in case it shows that. */
  cantChange: 'You’re offline, so this can’t be changed until the gateway is back.',
  notKept: 'You’re offline, and this hasn’t been loaded here before.',
  noAnswer: 'The gateway didn’t answer, so this may or may not be saved. Look before you do it again.',
  all: 'Artifacts',
  showFewer: 'Show Fewer',
  newOne: 'New artifact',
  brokenDetail: 'Stopped working',
  fix: 'Fix',
  tryAgain: 'Try Again',
  open: 'Open',
  openInTab: 'Open in Tab',
  pin: 'Pin',
  unpin: 'Unpin',
  options: 'Options',
  openInWindow: 'Open in New Window',
  showInChat: 'Show in Chat',
  wakeNote: 'Five minutes after your last one. Each time costs a turn.',
  sites: 'Can load from',
  notSites: 'Can’t load from',
  remove: 'Remove',
  allow: 'Allow',
  dontAllow: 'Don’t Allow',
  deleteOne: 'Delete Artifact',
  deleteNote: 'Its data goes too. This can’t be undone.',
  delete: 'Delete',
  cancel: 'Cancel',
  closeTab: 'Close Tab',
  makingNote: 'It shows here as soon as it’s ready.',
  offline: 'This artifact hasn’t been opened here before, so it shows when you’re back online.',
  oldPlugin: 'Update the Usual Bot plugin to see artifacts.',
  noPlugin: 'Install the Usual Bot plugin to see artifacts.',
  newerNote: 'It uses something this version doesn’t have yet.',
  somethingFailed: 'Something on this page didn’t work.'
} as const

const minute = 60_000
const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0)

/** In a sentence: "just now", "5 minutes ago", "8:02", "yesterday", "Monday", "3 Dec". */
export function when(time: number, now = Date.now(), locale?: string): string {
  const ago = now - time
  if (ago < minute) return 'just now'
  if (ago < 60 * minute) return new Intl.RelativeTimeFormat(locale, { numeric: 'always' }).format(-Math.floor(ago / minute), 'minute')
  return onDay(time, now, locale)
}

/** The same without "ago", for what doesn't keep counting, such as a card: "8:02", "yesterday", "Monday", "3 Dec". */
export function onDay(time: number, now = Date.now(), locale?: string): string {
  const date = new Date(time)
  const days = Math.round((startOfDay(now) - startOfDay(time)) / 86_400_000)
  if (days <= 0) return date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  if (days === 1) return 'yesterday'
  if (days < 7) return date.toLocaleDateString(locale, { weekday: 'long' })
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'short', ...(date.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' }) })
}

/** Nobody changed it since the turn that made it, which may take a minute over its data. */
const isAsMade = ({ madeAt, updatedAt }: Artifact) => updatedAt - madeAt < 2 * minute

/** Under its name on a card and in Space: "made 8:02", "updated yesterday". */
export function changedWords(artifact: Artifact, now?: number, locale?: string): string {
  return isAsMade(artifact) ? `made ${onDay(artifact.madeAt, now, locale)}` : `updated ${onDay(artifact.updatedAt, now, locale)}`
}

/** On its tile in Space: "Pinned · updated 8:02", "Updated yesterday". `owner`: in a room, whose it is. */
export function tileWords(artifact: Artifact, owner: string | null = null, now?: number, locale?: string): string {
  const words = changedWords(artifact, now, locale)
  if (owner !== null) return `${owner}’s · ${words}`
  return artifact.isPinned ? `Pinned · ${words}` : words[0].toUpperCase() + words.slice(1)
}

/** The bar above its page: "Made just now", "Updated 8:02 by Morning check". `owner`: in a room, whose it is. */
export function barWords(artifact: Artifact, owner: string | null = null, now?: number, locale?: string): string {
  const by = !isAsMade(artifact) && artifact.by?.who === 'routine' ? ` by ${artifact.by.name}` : ''
  const words = `${isAsMade(artifact) ? 'made' : 'updated'} ${when(isAsMade(artifact) ? artifact.madeAt : artifact.updatedAt, now, locale)}${by}`
  return owner === null ? words[0].toUpperCase() + words.slice(1) : `${owner}’s · ${words}`
}

export const cardWords = {
  /** Until the gateway says when. */
  plain: 'Artifact',
  /** Where there's no card, only words. */
  named: (name: string) => `Artifact: ${name}`,
  detail: (artifact: Artifact, now?: number, locale?: string) => `Artifact · ${changedWords(artifact, now, locale)}`,
  /** In a room, whose card it is says more than when. */
  inRoom: (bot: string) => `${bot}’s artifact`,
  making: (bot: string) => `${bot} is making it`,
  changing: (bot: string) => `${bot} is changing it`,
  /** You asked, and the Bot hasn't written the page again yet. */
  asked: (bot: string) => `You asked ${bot} to fix it`,
  deleted: (name: string) => `${name} was deleted`
}

export const pageWords = {
  making: (bot: string) => `${bot} is making it`,
  gone: (name: string) => `${name} was deleted`,
  broken: (name: string) => `${name} stopped working`,
  brokenNote: (bot: string) => `Its data is safe. ${bot} can see what went wrong and fix the page.`,
  failed: (name: string) => `Couldn’t open ${name}`,
  newer: (name: string) => `Update Usual Bot to open ${name}`,
  askToFix: (bot: string) => `Ask ${bot} to Fix It`,
  askedToFix: (bot: string) => `Asked ${bot}`,
  askToChange: (bot: string) => `Ask ${bot} to Change It`,
  offline: (time: number, now?: number, locale?: string) => `Offline. This is from ${onDay(time, now, locale)}, and can’t be changed until you’re back.`,
  wake: (bot: string) => `Wake ${bot} after my changes`,
  askSite: (name: string, host: string) => `Let ${name} load from ${host}?`,
  siteNote: (bot: string, why: string) => `${why === '' ? '' : `${bot} wants it for ${why.replace(/[.\s]+$/, '')}. `}The site could see what this page sends it.`,
  askDelete: (name: string) => `Delete ${name}?`
}

/** A routine's update between two messages: "Morning check updated Launch board". */
export const runWords = (routine: string, name: string) => ({ before: `${routine} updated `, name, all: `${routine} updated ${name}` })

/** What a page sent its Bot when you pressed something in it: "From Launch board: What’s next?". */
export const promptWords = {
  from: (name: string) => `From ${name}`,
  /** Its name was cut off. */
  unnamed: 'From an artifact',
  /** On one line. */
  line: (name: string, text: string) => `From ${name}: ${text.replace(/\s+/g, ' ')}`
}

/** What the Bot is asked when you press Ask to Fix, sent as it is. */
export function fixRequest(artifact: Pick<Artifact, 'id' | 'name'>, failure: Pick<PageFailure, 'message' | 'line'> | null): string {
  const words = failure?.message.replace(/\s+/g, ' ').trim().slice(0, 300) ?? ''
  const where = failure && failure.line > 0 ? ` (line ${failure.line})` : ''
  return `Your artifact “${artifact.name}” (${artifact.id}) stopped working${words === '' ? '' : `: ${words}${where}`}. Fix its page and keep its data.`
}

/** What starts your message when you ask for a change, for you to finish. */
export const changeRequest = ({ name }: Pick<Artifact, 'name'>) => `Change “${name}”: `
