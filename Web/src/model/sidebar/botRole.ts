/**
 * Port of HermesKit/Domain/BotRole.swift.
 *
 * A Bot's role in a few words, for the sidebar: "Keeps the books" from "Keeps the books: invoices,
 * receipts and the monthly close." Hermes has no short role field, only the description the
 * official app saves, so the role is the description when it's short already, or else its first
 * phrase when that's short. A description that's one long sentence gives none, and the row shows
 * the name alone rather than a phrase cut off mid-way.
 */
import type { Contact } from '@/model/contact'

/** The longest description shown whole. */
const wholeLimit = 32
/** The longest first phrase shown. */
const phraseLimit = 24

/** Counts characters as Swift does closely enough for these limits: by code point. */
const length = (text: string) => [...text].length

export function shortRole(description: string | undefined): string | null {
  const line = description?.split(/\r?\n/).find((part) => part !== '') ?? null
  if (line === null) return null
  const text = trimmed(line)
  if (!text) return null
  if (length(text) <= wholeLimit) return text
  const phrase = trimmed(firstPhrase(text))
  if (length(phrase) < 3 || length(phrase) > phraseLimit || phrase === text) return null
  return phrase
}

/** Up to the first comma, semicolon, colon, full stop, dash between spaces or bracket. */
function firstPhrase(text: string): string {
  let end = text.length
  for (const mark of [',', ';', ':', '. ', ' — ', ' – ', ' - ', ' (']) {
    const at = text.indexOf(mark)
    if (at >= 0 && at < end) end = at
  }
  return text.slice(0, end)
}

/** Without spaces at the ends or a closing full stop. */
function trimmed(text: string): string {
  let result = text.trim()
  while (result.endsWith('.') || result.endsWith('…')) result = result.slice(0, -1)
  return result.trim()
}

/**
 * What the Bot is for, in a few words; `null` for rooms and Bots without a short one. Also `null`
 * while the preview is the description itself, as for a Bot with no chat yet, so the row and a
 * screen reader don't say it twice.
 */
export function contactRole(contact: Pick<Contact, 'kind' | 'details' | 'preview'>): string | null {
  const description = contact.details?.description
  if (contact.kind !== 'agent' || description === undefined) return null
  if (contact.preview?.trim() === description.trim()) return null
  return shortRole(description)
}
