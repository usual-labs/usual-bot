/**
 * A reply's Markdown as groups of sentences. Each paragraph, list item or heading is a block, and a title (a
 * heading, a line that's all bold, or one that ends in a colon) knows the blocks it leads into. Code and
 * tables aren't in it.
 */
export interface Sentence {
  /** Its words as they read, without Markdown. */
  text: string
  /** The block it's in. */
  block: number
}

export interface Block {
  kind: 'heading' | 'item' | 'words'
  sentences: number[]
  isTitle: boolean
  /** A list item set in under another. */
  isDeep: boolean
  /** A title's: the blocks it leads into. */
  under: number[]
  /** The title it's under. */
  title: number | null
}

export interface ReplyOutline {
  blocks: Block[]
  sentences: Sentence[]
  /** How many of the sentences are in each piece of Markdown given, in order. */
  counts: number[]
}

const heading = /^\s*#{1,6}\s+/
const marker = /^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/
const quote = /^(?:\s*>)+\s?/

/** The outline of a message's Markdown, in the pieces files and widgets split it into. */
export function replyOutline(pieces: readonly string[]): ReplyOutline {
  const blocks: Block[] = []
  const sentences: Sentence[] = []
  const counts = pieces.map((piece) => {
    const before = sentences.length
    read(piece, blocks, sentences)
    return sentences.length - before
  })
  linkTitles(blocks)
  return { blocks, sentences, counts }
}

function read(markdown: string, blocks: Block[], sentences: Sentence[]) {
  let fence: string | null = null
  for (const written of markdown.split('\n')) {
    const line = written.replace(quote, '')
    const mark = /^\s*(```|~~~)/.exec(line)?.[1]
    if (mark && (fence === null || fence === mark)) {
      fence = fence === null ? mark : null
      continue
    }
    if (fence !== null || /^\s*\|/.test(line)) continue
    const isHeading = heading.test(line)
    const lead = (heading.exec(line) ?? marker.exec(line))?.[0]
    const words = line.slice(lead?.length ?? 0).trim()
    const text = visible(words)
    if (!/\p{L}/u.test(text)) continue
    const isBold = /^\*\*[^*]+\*\*:?$/.test(words) && !/[.!?]\*\*$/.test(words)
    const above = blocks.at(-1)
    // A line under a list item, set in from it, goes on with that item.
    const goesOn = lead === undefined && /^\s{2,}/.test(line) && above?.kind === 'item'
    const block = goesOn ? above : { kind: isHeading ? 'heading' : lead ? 'item' : 'words', sentences: [], isTitle: isHeading || isBold || text.endsWith(':'), isDeep: !isHeading && lead !== undefined && /^\s{2,}/.test(line), under: [], title: null } satisfies Block
    if (!goesOn) blocks.push(block)
    for (const said of sentencesIn(text)) {
      block.sentences.push(sentences.length)
      sentences.push({ text: said, block: blocks.length - 1 })
    }
  }
}

/** A line's words without its Markdown. Marks that aren't letters may stay: nothing reads them (`shadeMarks.ts`). */
function visible(line: string): string {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<\/?[a-z][a-z0-9]*(?:\s[^<>]*)?\/?>/gi, '')
    .replace(/\*\*|__|`/g, '')
    .trim()
}

const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' })
const abbreviation = /(?:\b(?:e\.g|i\.e|vs|etc|approx|no|dr|mr|ms|st)|\b\p{L})\.\s*$/iu
/** The segmenter wants a capital after the full stop; some Bots write without them. */
const beforeLowercase = /(?<=[\p{L}\p{N})%][.!?]["”)]?\s+)(?=\p{Ll})/u

function sentencesIn(text: string): string[] {
  const joined: string[] = []
  for (const part of [...segmenter.segment(text)].flatMap(({ segment }) => segment.split(beforeLowercase))) {
    const last = joined.at(-1)
    if (last !== undefined && (abbreviation.test(last) || part.replace(/[^\p{L}\p{N}]/gu, '').length < 4)) joined[joined.length - 1] += part
    else joined.push(part)
  }
  return joined.map((part) => part.trim()).filter((part) => part !== '')
}

/** A title leads into the items right after it, or the paragraph when no list follows. */
function linkTitles(blocks: Block[]) {
  blocks.forEach((block, index) => {
    if (!block.isTitle || block.kind === 'item') return
    for (let at = index + 1; at < blocks.length; at++) {
      const next = blocks[at]
      if (next.kind === 'heading' || (next.isTitle && next.kind === 'words')) break
      if (next.kind === 'item' || block.under.length === 0 || block.kind === 'heading') block.under.push(at)
      if (next.kind === 'words' && block.kind !== 'heading') break
    }
    for (const at of block.under) blocks[at].title = index
  })
}
