/**
 * Port of HermesKit/Chat/WidgetDirective.swift.
 *
 * A `::preview{file="…"}` line: Hermes's inline widget, an HTML file the agent wrote that runs live
 * in its message. Hermes's desktop app (`inline-preview-directive.tsx`) is the reference; the
 * "desktop" platform hint in Hermes's `prompt_builder.py` is what agents are told to write.
 */

export interface WidgetDirective {
  /** As written: absolute, or relative to the profile's workspace. */
  file: string
  /** The `height` attribute: only where the frame starts, before the page measures itself. */
  height?: number
}

/** Plain text's stand-in for a message that is only a widget. */
export const widgetSentWords = 'Sent a widget'

export const widgetOpening = '::preview{'

/** Whether the file is a page to run, not something to show as a file. */
export function isWidgetPage(directive: WidgetDirective): boolean {
  const extension = /\.([^./]+)$/.exec(directive.file)?.[1]?.toLowerCase() ?? ''
  return ['html', 'htm', 'xhtml'].includes(extension)
}

/** The directive on `line`, which holds nothing else; `null` for any other line. */
export function parseWidgetDirective(line: string): WidgetDirective | null {
  const trimmed = line.trim()
  if (!trimmed.startsWith(widgetOpening) || !trimmed.endsWith('}')) return null
  const values = attributes(trimmed.slice(widgetOpening.length, -1))
  const file = values.file
  if (!file) return null
  const height = values.height === undefined ? undefined : Number.parseInt(values.height, 10)
  return { file, ...(height !== undefined && Number.isFinite(height) ? { height } : {}) }
}

/** Whether `line` is a directive, or the start of one a gateway preview cut short. */
export function startsWidget(line: string): boolean {
  return line.trim().startsWith(widgetOpening)
}

/**
 * `key="value"`, `key='value'` or `key=value`, separated by spaces, as remark-directive reads them.
 * `#id` and `.class` shorthands mean nothing here and are skipped.
 */
function attributes(text: string): Record<string, string> {
  const result: Record<string, string> = {}
  let rest = text
  for (;;) {
    rest = rest.replace(/^\s+/, '')
    if (rest === '') return result
    const key = /^[^=\s]*/.exec(rest)?.[0] ?? ''
    rest = rest.slice(key.length)
    if (!rest.startsWith('=')) {
      if (key === '') rest = rest.slice(1)
      continue
    }
    rest = rest.slice(1)
    let value: string
    const quote = rest[0]
    if (quote === '"' || quote === "'") {
      rest = rest.slice(1)
      const end = rest.indexOf(quote)
      value = end < 0 ? rest : rest.slice(0, end)
      rest = end < 0 ? '' : rest.slice(end + 1)
    } else {
      value = /^\S*/.exec(rest)?.[0] ?? ''
      rest = rest.slice(value.length)
    }
    result[key] = value
  }
}
