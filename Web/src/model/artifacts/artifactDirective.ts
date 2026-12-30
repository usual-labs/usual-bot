/**
 * An `::artifact{id="…"}` line: a Bot showing the card of an artifact it made. In its own chat the card shows
 * without one, under the reply that made it (`madeArtifacts.ts`); in a room, and to show one again, it writes
 * this. The plugin's guide tells it so (`Integrations/usual-bot/skills/artifacts`).
 */
import { isArtifactId } from '@/model/artifacts/artifact'
import { directiveAttributes } from '@/model/chat/widgetDirective'

/** Plain text's stand-in for a message that is only an artifact's card. */
export const artifactSentWords = 'Sent an artifact'

export const artifactOpening = '::artifact{'

/** The artifact's ID on `line`, which holds nothing else; `null` for any other line. */
export function parseArtifactDirective(line: string): string | null {
  const trimmed = line.trim()
  if (!trimmed.startsWith(artifactOpening) || !trimmed.endsWith('}')) return null
  const id = directiveAttributes(trimmed.slice(artifactOpening.length, -1)).id
  return id !== undefined && isArtifactId(id) ? id : null
}

/** The artifacts whose cards a message's own lines show. Most messages have none. */
export function shownArtifacts(text: string): string[] {
  if (!text.includes(artifactOpening)) return []
  return text.split(/\r?\n/).flatMap((line) => parseArtifactDirective(line) ?? [])
}
