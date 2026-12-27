/**
 * Port of HermesKit/Chat/PluginCard.swift: a card a Hermes plugin posted into a chat
 * (`ctx.post_card`, Hermes 0.23.6), a note nobody typed, with no turn of the Bot's. Hermes stores it
 * as a `user` row of kind `plugin_card` whose text is a line for the model, `[<plugin id> posted a
 * card <reference>]`, with the card's words in `display_text`; attached apps also get the live
 * `plugin.card` event.
 *
 * A card can name a directive: a component the plugin's own half of the official app draws. This
 * app has none, so it shows the card's words, which is what every client without that component
 * shows. A card has no buttons in Hermes's contract, so nothing on it runs anything.
 */
import { field, nonBlank, str } from '@/gateway/json'
import type { Content } from '@/model/chat/transcriptItem'

export const pluginCardKind = 'plugin_card'
const marker = ' posted a card '

/** The plugin as a person reads it: the last part of its id. */
export function pluginName(plugin: string): string {
  return plugin.split('/').filter(Boolean).pop() ?? 'A plugin'
}

/** The live event's `{plugin_id, card_id, text, directive?}`. The directive and anything else are left alone. */
export function pluginCardFromEvent(payload: unknown): Content | null {
  const text = nonBlank(str(field(payload, 'text')))
  if (text === undefined) return null
  return { kind: 'pluginCard', plugin: str(field(payload, 'plugin_id')) ?? '', text }
}

/** The plugin id in Hermes's line for the model. Hermes writes the line itself, and a plugin id has no spaces. The roster's preview may be cut short, so the closing bracket is optional. */
export function pluginInLine(line: string): string | null {
  if (!line.startsWith('[')) return null
  const found = line.indexOf(marker)
  if (found < 0) return null
  const id = line.slice(1, found)
  // Hermes's own characters for an id, so `[Bob] posted a card…` someone wrote isn't one.
  return /^[A-Za-z0-9][A-Za-z0-9._/@:-]{0,127}$/.test(id) ? id : null
}

/** Hermes's whole line for the model, as a compaction leaves it without its kind: nothing you'd type. */
export function isPluginModelLine(text: string): boolean {
  return /^\[[A-Za-z0-9][A-Za-z0-9._/@:-]{0,127} posted a card [0-9a-f]{16}\]$/.test(text)
}

/** How a stored card reads: its words, or a line saying a card came when the row has none. */
export function storedPluginCard(line: string, title: string | null | undefined): Content {
  const plugin = pluginInLine(line) ?? ''
  const text = nonBlank(title ?? undefined)
  if (text !== undefined) return { kind: 'pluginCard', plugin, text }
  return { kind: 'notice', text: pluginCardPreview(plugin) }
}

/** The sidebar's line when a card is a chat's newest message. */
export function pluginCardPreview(plugin: string): string {
  return `${pluginName(plugin)} posted a card`
}
