/**
 * Lines a Bot writes for the app to draw something in their place: a widget (`::preview{…}`) or an
 * artifact's card (`::artifact{…}`). Where only words can show, such as a notification, they're left out.
 */
import { artifactSentWords, parseArtifactDirective } from '@/model/artifacts/artifactDirective'
import { parseWidgetDirective, widgetSentWords } from '@/model/chat/widgetDirective'

/** What a message that's only this line reads as, in words; `null` for a line that is words itself. */
export function drawnLineWords(line: string): string | null {
  if (parseWidgetDirective(line) !== null) return widgetSentWords
  return parseArtifactDirective(line) === null ? null : artifactSentWords
}
