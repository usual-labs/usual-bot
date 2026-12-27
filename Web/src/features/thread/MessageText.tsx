/**
 * Port of UsualUI/Thread/MessageText.swift, Markdown.swift's `MarkdownView`, RichText.swift,
 * MarkdownTable.swift and Links.swift: a message's words as they read.
 *
 * A reply's Markdown goes to Streamdown, drawn with the app's own pieces (no copy bars, the page's
 * colours); its files and widgets show between the words where the reply put them, and files named
 * in its words show under them. Your own messages are plain text with their links. In both, the
 * dates, addresses, phone numbers and paths a finished message holds can be clicked (DetectedWords.tsx).
 */
import 'katex/dist/katex.min.css'
import { createMathPlugin } from '@streamdown/math'
import { ExternalLink } from 'lucide-react'
import { type ComponentProps, Fragment, memo, useMemo } from 'react'
import { defaultRehypePlugins, Streamdown } from 'streamdown'
import { CodeBlock } from '@/features/thread/CodeBlock'
import { DetectedItemsContext, rehypeDetected } from '@/features/thread/detectedMarks'
import { DetectedData, DetectedWords } from '@/features/thread/DetectedWords'
import { DiagramBlock } from '@/features/thread/DiagramBlock'
import { InlineWidget } from '@/features/thread/InlineWidget'
import { fileKind } from '@/features/files/fileKind'
import { MediaView } from '@/features/thread/Media'
import { PicturePile } from '@/features/thread/PicturePile'
import { messageBlocks, namedFiles } from '@/features/thread/markdownBlocks'
import { rehypeAppLinks } from '@/features/thread/appLinkMarks'
import { OutLink } from '@/features/thread/OutLink'
import { withMath } from '@/features/thread/mathText'
import { LookedUpLinks } from '@/features/thread/LinkState'
import { ReplyLink } from '@/features/thread/ReplyLink'
import { trackedIn } from '@/features/thread/replyLinks'
import { ReplyTable } from '@/features/thread/ReplyTable'
import { cn } from '@/lib/utils'
import { type DetectedItem, detected, detectedParts } from '@/model/chat/detectedText'
import { gatherPictures } from '@/model/chat/picturePile'
import type { WidgetDirective } from '@/model/chat/widgetDirective'
import { trackedKey } from '@/model/chat/trackedLink'
import { appLinkParts, parseAppLink } from '@/model/links/appLink'

// Single dollars stay money: "$5 to $10" is a price far more often than maths in a chat. The
// Mac's own rules for `$…$`, `\(…\)` and `\[…\]` rewrite those into `$$` first (`withMath`).
const math = createMathPlugin({ singleDollarTextMath: false })

/** Only these open, in a new tab, or here when it's a link to the app itself; anything else stays words. */
export function safeLink(href: string | undefined): string | null {
  if (!href) return null
  if (parseAppLink(href)) return href
  try {
    const url = new URL(href, 'https://invalid.example/')
    if (url.origin === 'https://invalid.example') return null
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

function Link({ href, children }: ComponentProps<'a'>) {
  const safe = safeLink(href)
  if (!safe) return <span>{children}</span>
  return <ReplyLink href={safe}>{children}</ReplyLink>
}

/**
 * A Markdown picture: one on the gateway (an absolute path) shows from it; one from the web shows
 * as a link to open, as the page doesn't load other sites' pictures (its Content-Security-Policy
 * keeps a reply from telling a website you read it).
 */
/** A picture's path as written, decoded where it can be: `50%off.png` isn't an escape, and mustn't throw. */
export function decodedPath(source: string): string {
  try {
    return decodeURI(source)
  } catch {
    return source
  }
}

function Picture({ src, alt }: ComponentProps<'img'>) {
  const source = typeof src === 'string' ? src : ''
  if (source.startsWith('/')) return <MediaView path={decodedPath(source)} />
  const safe = safeLink(source)
  if (!safe) return <span>{alt}</span>
  return (
    <a href={safe} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-ink">
      <ExternalLink className="size-3.5" aria-hidden="true" />
      {alt || 'Image'}
    </a>
  )
}

function Code(props: ComponentProps<'code'> & { 'data-block'?: unknown; node?: unknown }) {
  const { className, children } = props
  if (!('data-block' in props)) return <code>{children}</code>
  const language = /language-([\w+#.-]+)/.exec(className ?? '')?.[1] ?? null
  const code = String(children ?? '').replace(/\n+$/, '')
  if (language?.toLowerCase() === 'mermaid') return <DiagramBlock source={code} />
  return <CodeBlock code={code} language={language} />
}

const components = {
  a: Link,
  img: Picture,
  code: Code,
  inlineCode: ({ children }: ComponentProps<'code'>) => <code>{children}</code>,
  table: ReplyTable,
  data: DetectedData
}

const noItems: readonly DetectedItem[] = []

type Step = (typeof defaultRehypePlugins)[string]

/** Streamdown's own steps, letting links to the app itself through, and making links of those written out. */
const [sanitize, schema] = defaultRehypePlugins.sanitize as [Step, { protocols: Record<string, string[]> }]
const plainPlugins = Object.entries({
  ...defaultRehypePlugins,
  sanitize: [sanitize, { ...schema, protocols: { ...schema.protocols, href: [...schema.protocols.href, 'usualbot', 'usualbotdesktop'] } }] as Step,
  appLinks: rehypeAppLinks as Step
}).map(([, step]) => step)

/** Markdown alone, as a side answer or a reply's text shows it. */
export const MessageMarkdown = memo(function MessageMarkdown({ text, className, items = noItems }: { text: string; className?: string; items?: readonly DetectedItem[] }) {
  const rehypePlugins = useMemo(() => (items.length > 0 ? [...plainPlugins, [rehypeDetected, { items }] as [typeof rehypeDetected, { items: readonly DetectedItem[] }]] : plainPlugins), [items])
  return (
    <DetectedItemsContext.Provider value={items}>
      <Streamdown mode="static" controls={false} plugins={{ math }} rehypePlugins={rehypePlugins} components={components} className={cn('message-markdown message-text text-ink', className)} parseIncompleteMarkdown={false}>
        {withMath(text)}
      </Streamdown>
    </DetectedItemsContext.Provider>
  )
})

const isImage = (path: string) => fileKind(path) === 'image'

/** A reply that's only two or more pictures: a pile, with no words. */
export function isOnlyPictures(text: string): boolean {
  const blocks = messageBlocks(text)
  return blocks.length > 1 && blocks.every((block) => block.kind === 'media' && isImage(block.path))
}

/** Where a message's widgets belong: its item, and the room member who wrote it (`null` for the chat's Bot). */
export interface WidgetPlace {
  item: number
  author: string | null
}

type Drawn = { key: string } & ({ markdown: string } | { path: string; voice?: boolean } | { widget: WidgetDirective })

/**
 * A reply as its blocks: Markdown, then each file and widget where the reply put it, and the
 * images and documents its words name under them, each once.
 */
export const MessageBody = memo(function MessageBody({ text, place, spokenTexts, detects = false, said = null }: { text: string; place: WidgetPlace | null; spokenTexts?: Record<string, string>; detects?: boolean; said?: number | null }) {
  const blocks = messageBlocks(text)
  // Not while it's still being written: the words change on every word that comes in.
  const items = detects ? detected(text, said) : noItems
  const lookups = useMemo(() => new Set(trackedIn(text).map((item) => trackedKey(item.link))), [text])
  const shown = new Set(blocks.flatMap((block) => (block.kind === 'media' ? [block.path] : [])))
  const drawn: Drawn[] = []
  blocks.forEach((block, index) => {
    if (block.kind === 'markdown') {
      drawn.push({ key: `m${index}`, markdown: block.text })
      for (const path of namedFiles(block.text)) {
        if (shown.has(path)) continue
        shown.add(path)
        drawn.push({ key: `n${index}${path}`, path })
      }
    } else if (block.kind === 'media') drawn.push({ key: `f${index}${block.path}`, path: block.path, voice: block.voice })
    else drawn.push({ key: `w${index}${block.directive.file}`, widget: block.directive })
  })
  const parts = gatherPictures(drawn, (part) => 'path' in part && isImage(part.path)).map((run, index) => {
    // By its place and its first picture, so one more only changes the count.
    if (run.kind === 'pile') return <PicturePile key={`p${index}${run.parts[0].key}`} paths={run.parts.flatMap((part) => ('path' in part ? [part.path] : []))} />
    const { part } = run
    if ('markdown' in part) return <MessageMarkdown key={part.key} text={part.markdown} items={items} />
    if ('widget' in part) return <InlineWidget key={part.key} directive={part.widget} place={place} />
    return <MediaView key={part.key} path={part.path} voice={part.voice} transcript={spokenTexts?.[part.path]} />
  })
  return (
    <LookedUpLinks.Provider value={lookups}>
      <div className="flex min-w-0 flex-col gap-2">{parts.length > 0 ? parts : <Fragment />}</div>
    </LookedUpLinks.Provider>
  )
})

/**
 * Port of Links.swift's `detect`: only what reads as an address, `https://…`, `www.…` or
 * `name@host`. A file name such as `README.md` isn't a web site (`.md` is a country's domain).
 */
const linkPattern = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+[^\s<>"'`.,;:!?)\]}]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/gi

export type TextPart = { kind: 'text'; text: string } | { kind: 'link'; text: string; href: string }

/** `text` split into words and the addresses in them, each with where it opens. */
export function linkParts(text: string): TextPart[] {
  return appLinkParts(text).flatMap((part) => (part.isLink ? [{ kind: 'link' as const, text: part.text, href: part.text }] : webLinkParts(part.text)))
}

function webLinkParts(text: string): TextPart[] {
  const parts: TextPart[] = []
  let last = 0
  for (const match of text.matchAll(linkPattern)) {
    const at = match.index ?? 0
    if (at > last) parts.push({ kind: 'text', text: text.slice(last, at) })
    const words = match[0]
    const href = words.includes('@') && !words.includes('/') ? `mailto:${words}` : words.startsWith('www.') ? `https://${words}` : words
    parts.push({ kind: 'link', text: words, href })
    last = at + words.length
  }
  if (last < text.length) parts.push({ kind: 'text', text: text.slice(last) })
  return parts
}

/** Your own words: plain, with the addresses in them as links, and with what `items` finds in them to click. */
export function PlainText({ text, items = noItems }: { text: string; items?: readonly DetectedItem[] }) {
  return (
    <span data-find-text="" className="whitespace-pre-wrap">
      {linkParts(text).map((part, index) =>
        part.kind === 'text' ? (
          items.length === 0 ? (
            part.text
          ) : (
            <Fragment key={index}>{detectedParts(part.text, items).map((piece, at) => (piece.item === null ? piece.text : <DetectedWords key={at} item={items[piece.item]}>{piece.text}</DetectedWords>))}</Fragment>
          )
        ) : (
          <OutLink key={index} href={part.href} className="underline underline-offset-2">
            {part.text}
          </OutLink>
        )
      )}
    </span>
  )
}
