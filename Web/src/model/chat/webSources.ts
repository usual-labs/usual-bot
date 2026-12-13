/**
 * Port of HermesKit/Chat/WebSources.swift: the pages a Bot found or read on the web during a turn,
 * shown under its reply as Sources.
 */
import { field, rows, str } from '@/gateway/json'
import type { ToolStep, TranscriptItem } from '@/model/chat/transcriptItem'

export interface WebSource {
  url: string
  /** The page's title; empty when the tool didn't say (a reloaded chat keeps only addresses). */
  title: string
  /** What the Bot read of the page: a search result's snippet, or the start of the text it extracted. */
  excerpt?: string
}

/** The site, as people say it: "swift.org" for "https://www.swift.org/blog". */
export function sourceSite(url: string): string {
  try {
    const host = new URL(url).hostname
    return host === '' ? url : host.replace(/^www\./, '')
  } catch {
    return url
  }
}

/** The title, or the site when there's none. */
export function shownTitle(source: WebSource): string {
  return source.title === '' ? sourceSite(source.url) : source.title
}

/**
 * How much of a page's text is kept. An extracted page runs to 15,000 characters, and every step is
 * kept in the offline copy; the card shows a passage, not the page.
 */
export const excerptLimit = 1200

/** A passage of `text` short enough to keep, cut at a word. */
export function keptExcerpt(text: string | undefined): string | undefined {
  const trimmed = text?.trim() ?? ''
  if (trimmed === '') return undefined
  const characters = Array.from(trimmed)
  if (characters.length <= excerptLimit) return trimmed
  let cut = characters.slice(0, excerptLimit).join('')
  const space = cut.search(/\s\S*$/)
  if (space > 0) cut = cut.slice(0, space)
  return `${cut}…`
}

function source(url: string | undefined, title: string | undefined, excerpt: string | undefined): WebSource | null {
  const address = url?.trim()
  if (!address) return null
  try {
    if (!['http:', 'https:'].includes(new URL(address).protocol)) return null
  } catch {
    return null
  }
  const page: WebSource = { url: address, title: title?.trim() ?? '' }
  const kept = keptExcerpt(excerpt)
  if (kept !== undefined) page.excerpt = kept
  return page
}

/**
 * The pages a tool call found or read, from its arguments (all a reloaded chat has) and, once it
 * ends live, its result. Hermes's `web_search` returns `{data: {web: [{title, url, description}]}}`,
 * `web_extract` `{results: [{url, title, content, error}]}`, and `browser_navigate` takes a `url`.
 */
export function readWebSources(tool: string, args: unknown, result: unknown): WebSource[] | null {
  const answer = result === null ? undefined : result
  let found: WebSource[] = []
  switch (tool) {
    case 'web_search': {
      const web = field(field(answer, 'data'), 'web')
      if (!Array.isArray(web)) return null
      found = rows(web).flatMap((row) => source(str(field(row, 'url')), str(field(row, 'title')), str(field(row, 'description'))) ?? [])
      break
    }
    case 'web_extract': {
      const results = field(answer, 'results')
      if (Array.isArray(results)) {
        found = rows(results).flatMap((row) => {
          // A page it couldn't read wasn't read.
          if ((str(field(row, 'error')) ?? '') !== '') return []
          return source(str(field(row, 'url')), str(field(row, 'title')), str(field(row, 'content'))) ?? []
        })
      } else if (answer === undefined) {
        // Only before it ends, or in history: a result says which pages it really read.
        const urls = field(args, 'urls')
        if (Array.isArray(urls)) found = rows(urls).flatMap((url) => source(str(url) ?? str(field(url, 'url')), undefined, undefined) ?? [])
      }
      break
    }
    case 'browser_navigate': {
      const page = source(str(field(answer, 'url')) ?? str(field(args, 'url')), str(field(answer, 'title')), undefined)
      if (page) found = [page]
      break
    }
    default:
      return null
  }
  return found.length === 0 ? null : found
}

/**
 * Keeps the pages a call found or read on its step. A result replaces what the arguments alone said,
 * even when it read none: a page that answered 404 isn't a source.
 */
export function readSources(step: ToolStep, args: unknown, result?: unknown): void {
  const found = readWebSources(step.name, args, result)
  if (found !== null) step.sources = found
  else if (result !== undefined && result !== null) delete step.sources
}

/**
 * The sources of a turn's steps, each page once, in the order the Bot met them. A page it read keeps
 * what it read over the search result that led to it.
 */
export function mergedSources(steps: readonly ToolStep[]): WebSource[] {
  const byURL = new Map<string, WebSource>()
  for (const page of steps.flatMap((step) => step.sources ?? [])) {
    const known = byURL.get(page.url)
    if (!known) {
      byURL.set(page.url, { ...page })
      continue
    }
    if (page.title !== '') known.title = page.title
    if (page.excerpt !== undefined && page.excerpt.length > (known.excerpt?.length ?? 0)) known.excerpt = page.excerpt
  }
  return [...byURL.values()]
}

/** Something that starts a turn of the Bot's: your message, another Bot's, or their answers. */
function startsTurn(item: TranscriptItem): boolean {
  return ['user', 'botMessage', 'botAnswer', 'routine'].includes(item.content.kind)
}

/**
 * The web pages behind the reply at `index`, when it's the last reply of its turn: what the turn's
 * searches found and the pages it read. Empty for the rest. Looks only through the reply's own turn,
 * so asking for every row stays as cheap as the chat is long.
 */
export function replySources(items: readonly TranscriptItem[], index: number): WebSource[] {
  if (items[index]?.content.kind !== 'assistant') return []
  const steps: ToolStep[] = []
  for (let after = index + 1; after < items.length && !startsTurn(items[after]); after++) {
    const content = items[after].content
    // A later reply in the same turn shows them.
    if (content.kind === 'assistant') return []
    if (content.kind === 'activity') steps.push(...content.steps)
  }
  for (let before = index - 1; before >= 0 && !startsTurn(items[before]); before--) {
    const content = items[before].content
    if (content.kind === 'activity') steps.unshift(...content.steps)
  }
  if (!steps.some((step) => step.sources !== undefined)) return []
  return mergedSources(steps)
}
